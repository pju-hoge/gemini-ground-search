import { type Plugin, tool } from "@opencode-ai/plugin";

import type { GetAuth } from "./src/types";

import { callGemini, extractAnswer } from "./src/google";
import { analyzeGrounding, formatAnalysis } from "./src/grounding";

const DEFAULT_MODEL = "gemini-2.5-flash";

type ProviderConfig = Record<string, {
  options?: Record<string, {
    model?: string;
    [key: string]: unknown;
  }>;
}>;

function resolveModel(config: Record<string, unknown>): string {
  const providers = config.provider as ProviderConfig | undefined;
  if (!providers || typeof providers !== "object") {
    return DEFAULT_MODEL;
  }

  const googleProvider = providers.google;
  if (!googleProvider || typeof googleProvider !== "object") {
    return DEFAULT_MODEL;
  }

  const options = (googleProvider as { options?: Record<string, unknown> }).options;
  if (!options || typeof options !== "object") {
    return DEFAULT_MODEL;
  }

  const toolConfig = options.opencode_gemini_search;
  if (!toolConfig || typeof toolConfig !== "object") {
    return DEFAULT_MODEL;
  }

  const model = (toolConfig as { model?: string }).model;
  if (typeof model === "string" && model.trim().length > 0) {
    return model.trim();
  }

  return DEFAULT_MODEL;
}

const authRegistry = new Map<string, GetAuth>();

function registerGetAuth(providerID: string, getAuth: GetAuth): void {
  authRegistry.set(providerID, getAuth);
}

function resolveGetAuth(providerID: string): GetAuth | undefined {
  return authRegistry.get(providerID);
}

const GeminiGroundSearchPlugin: Plugin = () => {
  let cachedModel: string | undefined;

  return Promise.resolve({
    auth: {
      provider: "google",
      loader(getAuth) {
        registerGetAuth("google", getAuth);
        return Promise.resolve({});
      },
      methods: [
        {
          type: "api",
          label: "Google API key",
        },
      ],
    },
    config: (config) => {
      cachedModel = resolveModel(config);
      return Promise.resolve();
    },
    tool: {
      opencode_gemini_search: tool({
        description:
          "Verify factual claims with grounded web search. Returns inline citations, source coverage %, and ungrounded claims. Use for verification tasks — NOT for general discovery (use websearch instead). Falls back to this tool when websearch is unavailable. Requires Google API auth.",
        args: {
          query: tool.schema.string().describe("The natural language search query."),
        },
        async execute(args, context) {
          const query = args.query?.trim();
          if (!query) {
            throw new Error("The 'query' parameter cannot be empty.");
          }

          const model = cachedModel || DEFAULT_MODEL;

          const getAuth = resolveGetAuth("google");
          if (!getAuth) {
            throw new Error('Missing auth for provider "google". Authenticate via `opencode auth login`.');
          }

          const auth = await getAuth();
          if (!auth || auth.type !== "api" || !auth.key) {
            throw new Error('Missing Google API key. Authenticate via `opencode auth login`.');
          }

          const response = await callGemini(
            { model, apiKey: auth.key },
            query,
            context.abort
          );

          const rawAnswer = extractAnswer(response);
          const analysis = analyzeGrounding(response, rawAnswer);

          return formatAnalysis(analysis);
        },
      }),
    },
  });
};

export default GeminiGroundSearchPlugin;
