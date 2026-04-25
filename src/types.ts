import type { Auth as ProviderAuth } from "@opencode-ai/sdk";

export type GetAuth = () => Promise<ProviderAuth | undefined>;

export interface GeminiWebSearchQuery {
  query?: string;
  [key: string]: unknown;
}

export interface GeminiSupportSegment {
  startIndex: number;
  endIndex: number;
}

export interface GeminiGroundingSupport {
  segment: GeminiSupportSegment;
  groundingChunkIndices: number[];
  confidenceScores?: number[];
}

export interface GeminiGroundingChunk {
  web?: {
    title?: string;
    uri?: string;
  };
  internalGroundingId?: string;
}

export interface GeminiGroundingSupportWithIndex {
  support: GeminiGroundingSupport;
  chunkIndex: number;
}

export interface GeminiGroundingMetadata {
  groundingChunks?: GeminiGroundingChunk[];
  groundingSupports?: GeminiGroundingSupport[];
  webSearchQueries?: GeminiWebSearchQuery[];
  searchEntryPoint?: {
    renderedContent?: string;
  };
  groundingSupportsPerCandidate?: GeminiGroundingSupport[][];
  retrievalQueries?: string[];
}

export interface GeminiTextPart {
  text?: string;
  thought?: boolean;
}

export interface GeminiContentPart {
  text?: string;
  thought?: boolean;
  fileData?: {
    fileUri?: string;
    mimeType?: string;
  };
  functionCall?: {
    name?: string;
    args?: Record<string, unknown>;
  };
  functionResponse?: {
    name?: string;
    response?: Record<string, unknown>;
  };
  executableCode?: {
    code?: string;
    language?: string;
  };
  codeExecutionResult?: {
    output?: string;
    exitCode?: number;
  };
}

export interface GeminiContent {
  role?: string;
  parts: GeminiContentPart[];
}

export interface GeminiCandidate {
  index: number;
  content: GeminiContent;
  finishReason?: string;
  finishMessage?: string;
  safetyRatings?: unknown[];
  groundingMetadata?: GeminiGroundingMetadata;
}

export interface GeminiPromptFeedback {
  blockReason?: string;
  safetyRatings?: unknown[];
}

export interface GeminiGenerateContentResponse {
  candidates?: GeminiCandidate[];
  promptFeedback?: GeminiPromptFeedback;
  usageMetadata?: {
    promptTokenCount: number;
    candidatesTokenCount: number;
    totalTokenCount: number;
  };
}

export interface GroundingAnalysisResult {
  answer: string;
  sources: RankedSource[];
  coverage: CoverageResult;
  ungroundedClaims: UngroundedClaim[];
  searchQueries: string[];
  sourcesList: SourceEntry[];
}

export interface RankedSource {
  index: number;
  title: string;
  uri: string;
  domain: string;
  citationCount: number;
  confidence: "high" | "medium" | "low" | "none";
}

export interface CoverageResult {
  groundedPercent: number;
  ungroundedPercent: number;
  groundedBytes: number;
  totalBytes: number;
}

export interface UngroundedClaim {
  text: string;
  byteStart: number;
  byteEnd: number;
}

export interface SourceEntry {
  index: number;
  title: string;
  uri: string;
}
