import type { GeminiGenerateContentResponse, GeminiGroundingMetadata, GeminiGroundingSupport, GeminiGroundingSupportWithIndex, GeminiTextPart, GroundingAnalysisResult, RankedSource, SourceEntry, UngroundedClaim } from "./types";

const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta";

export interface GeminiClientConfig {
  model: string;
  apiKey: string;
}

function buildGeminiUrl(model: string): string {
  const encoded = encodeURIComponent(model);
  return `${GEMINI_API_BASE}/models/${encoded}:generateContent`;
}

export async function callGemini(config: GeminiClientConfig, query: string, abortSignal?: AbortSignal): Promise<GeminiGenerateContentResponse> {
  const url = buildGeminiUrl(config.model);

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": config.apiKey,
    },
    body: JSON.stringify({
      contents: [
        {
          role: "user",
          parts: [{ text: query }],
        },
      ],
      tools: [{ googleSearch: {} }],
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: 4096,
      },
    }),
    signal: abortSignal,
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Gemini API error ${response.status}: ${text}`);
  }

  return response.json() as Promise<GeminiGenerateContentResponse>;
}

export function extractAnswer(response: GeminiGenerateContentResponse): string {
  const parts = response.candidates?.[0]?.content?.parts;
  if (!parts || parts.length === 0) {
    return "";
  }

  return parts
    .filter((p): p is GeminiTextPart => typeof p === "object" && p !== null && typeof p.text === "string" && !p.thought)
    .map(p => p.text!)
    .join("");
}

export function extractGroundingMetadata(response: GeminiGenerateContentResponse): GeminiGroundingMetadata | undefined {
  return response.candidates?.[0]?.groundingMetadata;
}

export function buildGroundingSupportsMap(metadata: GeminiGroundingMetadata): Map<number, GeminiGroundingSupportWithIndex> {
  const map = new Map<number, GeminiGroundingSupportWithIndex>();
  const supports = metadata.groundingSupports || [];

  for (const support of supports) {
    const indices = support.groundingChunkIndices || [];

    for (const chunkIndex of indices) {
      if (!map.has(chunkIndex)) {
        map.set(chunkIndex, {
          support: {
            segment: support.segment,
            groundingChunkIndices: indices,
            confidenceScores: support.confidenceScores,
          },
          chunkIndex,
        });
      }
    }
  }

  return map;
}

export function rankSources(metadata: GeminiGroundingMetadata): RankedSource[] {
  const chunks = metadata.groundingChunks || [];
  const supports = metadata.groundingSupports || [];

  const chunkCounts = new Map<number, number>();
  for (const support of supports) {
    const indices = support.groundingChunkIndices || [];
    for (const chunkIndex of indices) {
      chunkCounts.set(chunkIndex, (chunkCounts.get(chunkIndex) || 0) + 1);
    }
  }

  const sortedChunks = Array.from(chunkCounts.entries())
    .sort((a, b) => b[1] - a[1]);

  return sortedChunks.map(([chunkIndex, count]) => {
    const chunk = chunks[chunkIndex];
    const web = chunk?.web;
    const title = web?.title || `Source ${chunkIndex + 1}`;
    const uri = web?.uri || "";
    const domain = parseDomain(uri);
    const confidence = count >= 3 ? "high" : count === 2 ? "medium" : count === 1 ? "low" : "none";

    return {
      index: chunkIndex + 1,
      title,
      uri,
      domain,
      citationCount: count,
      confidence,
    };
  });
}

export function calculateCoverage(answer: string, metadata: GeminiGroundingMetadata): { groundedBytes: number; totalBytes: number } {
  const encoder = new TextEncoder();
  const answerBytes = encoder.encode(answer);
  const totalBytes = answerBytes.length;

  if (totalBytes === 0) {
    return { groundedBytes: 0, totalBytes: 0 };
  }

  const supports = metadata.groundingSupports || [];
  const flags = new Uint8Array(totalBytes);

  for (const support of supports) {
    const start = support.segment?.startIndex || 0;
    const end = support.segment?.endIndex || 0;
    const clampedEnd = Math.min(end, totalBytes);

    for (let i = start; i < clampedEnd; i++) {
      flags[i] = 1;
    }
  }

  let groundedBytes = 0;
  for (let i = 0; i < totalBytes; i++) {
    groundedBytes += flags[i];
  }

  return { groundedBytes, totalBytes };
}

export function detectUngroundedClaims(answer: string, metadata: GeminiGroundingMetadata, limit: number = 5): UngroundedClaim[] {
  const encoder = new TextEncoder();
  const answerBytes = encoder.encode(answer);
  const totalBytes = answerBytes.length;

  const supports = metadata.groundingSupports || [];
  const flags = new Uint8Array(totalBytes);

  for (const support of supports) {
    const start = support.segment?.startIndex || 0;
    const end = support.segment?.endIndex || 0;
    const clampedEnd = Math.min(end, totalBytes);

    for (let i = start; i < clampedEnd; i++) {
      flags[i] = 1;
    }
  }

  const sentences = splitSentences(answer);
  const ungrounded: UngroundedClaim[] = [];

  for (const sentence of sentences) {
    const sentenceBytes = encoder.encode(sentence.text);
    const prefix = answer.slice(0, sentence.textStartIndex);
    const byteStart = encoder.encode(prefix).length;
    const byteEnd = byteStart + sentenceBytes.length;

    let hasGrounding = false;
    for (let i = byteStart; i < Math.min(byteEnd, totalBytes); i++) {
      if (flags[i]) {
        hasGrounding = true;
        break;
      }
    }

    if (!hasGrounding && sentence.text.trim().length > 0) {
      ungrounded.push({
        text: sentence.text.trim(),
        byteStart,
        byteEnd: Math.min(byteEnd, totalBytes),
      });

      if (ungrounded.length >= limit) {
        break;
      }
    }
  }

  return ungrounded;
}

function splitSentences(text: string): { text: string; textStartIndex: number }[] {
  const sentences: { text: string; textStartIndex: number }[] = [];
  const pattern = /(?<=[.!?])\s+/;
  const parts = text.split(pattern);

  let currentIndex = 0;
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.length > 0) {
      sentences.push({
        text: trimmed,
        textStartIndex: currentIndex,
      });
    }
    currentIndex += part.length;
  }

  return sentences;
}

export function extractSearchQueries(metadata: GeminiGroundingMetadata): string[] {
  if (!metadata.webSearchQueries || metadata.webSearchQueries.length === 0) {
    return [];
  }

  return metadata.webSearchQueries
    .map(q => {
      if (typeof q === "string") return q;
      if (typeof q === "object" && q !== null && typeof q.query === "string") return q.query;
      return null;
    })
    .filter((q): q is string => q !== null && q.trim().length > 0);
}

export function buildSourcesList(metadata: GeminiGroundingMetadata): SourceEntry[] {
  const chunks = metadata.groundingChunks || [];
  return chunks.map((chunk, index) => ({
    index: index + 1,
    title: chunk.web?.title || `Source ${index + 1}`,
    uri: chunk.web?.uri || "",
  }));
}

function parseDomain(uri: string): string {
  try {
    const url = new URL(uri);
    return url.hostname;
  } catch {
    return uri;
  }
}
