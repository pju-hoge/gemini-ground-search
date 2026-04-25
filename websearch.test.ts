import { describe, it, expect } from "vitest";

import {
  extractAnswer,
  extractGroundingMetadata,
  rankSources,
  calculateCoverage,
  detectUngroundedClaims,
  extractSearchQueries,
  buildSourcesList,
} from "./src/google";
import { analyzeGrounding, formatAnalysis } from "./src/grounding";
import type {
  GeminiGenerateContentResponse,
  GeminiGroundingMetadata,
} from "./src/types";

const mockGroundingMetadata: GeminiGroundingMetadata = {
  groundingChunks: [
    {
      web: {
        title: "IBM Research - Quantum Computing",
        uri: "https://research.ibm.com/quantum",
      },
    },
    {
      web: {
        title: "Google DeepMind - Quantum Supremacy",
        uri: "https://deepmind.google/quantum",
      },
    },
    {
      web: {
        title: "MIT Technology Review - Quantum 2026",
        uri: "https://technologyreview.com/quantum-2026",
      },
    },
    {
      web: {
        title: "Nature - Quantum Breakthroughs",
        uri: "https://nature.com/quantum-breakthroughs",
      },
    },
  ],
  groundingSupports: [
    {
      segment: { startIndex: 0, endIndex: 45 },
      groundingChunkIndices: [0, 1],
    },
    {
      segment: { startIndex: 46, endIndex: 90 },
      groundingChunkIndices: [0, 1, 2],
    },
    {
      segment: { startIndex: 91, endIndex: 120 },
      groundingChunkIndices: [3],
    },
    {
      segment: { startIndex: 121, endIndex: 150 },
      groundingChunkIndices: [],
    },
  ],
  webSearchQueries: [
    { query: "quantum computing breakthroughs 2026" },
    { query: "latest quantum hardware developments" },
  ],
};

function createMockResponse(
  text: string,
  metadata?: GeminiGroundingMetadata
): GeminiGenerateContentResponse {
  return {
    candidates: [
      {
        index: 0,
        content: {
          role: "model",
          parts: [{ text }],
        },
        finishReason: "STOP",
        groundingMetadata: metadata,
      },
    ],
  };
}

describe("extractAnswer", () => {
  it("extracts text from candidate parts", () => {
    const response = createMockResponse("Hello world");
    expect(extractAnswer(response)).toBe("Hello world");
  });

  it("filters out thought parts", () => {
    const response: GeminiGenerateContentResponse = {
      candidates: [
        {
          index: 0,
          content: {
            role: "model",
            parts: [
              { text: "Thinking..." },
              { thought: true },
              { text: "Answer" },
            ],
          },
          finishReason: "STOP",
        },
      ],
    };
    expect(extractAnswer(response)).toBe("Thinking...Answer");
  });

  it("returns empty string for missing candidates", () => {
    expect(extractAnswer({ candidates: [] })).toBe("");
  });
});

describe("rankSources", () => {
  it("ranks sources by citation count descending", () => {
    const sources = rankSources(mockGroundingMetadata);

    expect(sources).toHaveLength(4);
    expect(sources[0].citationCount).toBe(2);
    expect(sources[0].title).toBe("IBM Research - Quantum Computing");
    expect(sources[0].confidence).toBe("medium");
    expect(sources[1].citationCount).toBe(2);
    expect(sources[1].confidence).toBe("medium");
    expect(sources[2].citationCount).toBe(1);
    expect(sources[2].confidence).toBe("low");
    expect(sources[3].citationCount).toBe(1);
    expect(sources[3].confidence).toBe("low");
  });

  it("excludes sources with zero citations", () => {
    const metadata: GeminiGroundingMetadata = {
      groundingChunks: [
        { web: { title: "A", uri: "http://a.com" } },
        { web: { title: "B", uri: "http://b.com" } },
      ],
      groundingSupports: [],
    };

    const sources = rankSources(metadata);
    expect(sources).toHaveLength(0);
  });

  it("extracts domain from URI", () => {
    const sources = rankSources(mockGroundingMetadata);
    expect(sources[0].domain).toBe("research.ibm.com");
    expect(sources[1].domain).toBe("deepmind.google");
    expect(sources[2].domain).toBe("technologyreview.com");
  });
});

describe("calculateCoverage", () => {
  it("calculates correct coverage percentage", () => {
    const answer = "This is a test answer for coverage calculation.";
    const result = calculateCoverage(answer, mockGroundingMetadata);

    const totalBytes = new TextEncoder().encode(answer).length;
    const groundedBytes = result.groundedBytes;

    expect(result.totalBytes).toBe(totalBytes);
    expect(groundedBytes).toBeGreaterThan(0);
    expect(groundedBytes).toBeLessThan(totalBytes);
  });

  it("returns zero for empty answer", () => {
    const result = calculateCoverage("", mockGroundingMetadata);
    expect(result.groundedBytes).toBe(0);
    expect(result.totalBytes).toBe(0);
  });

  it("handles overlapping spans correctly", () => {
    const answer = "A".repeat(100);
    const metadata: GeminiGroundingMetadata = {
      groundingChunks: [{ web: { title: "X", uri: "http://x.com" } }],
      groundingSupports: [
        { segment: { startIndex: 0, endIndex: 50 }, groundingChunkIndices: [0] },
        { segment: { startIndex: 25, endIndex: 75 }, groundingChunkIndices: [0] },
      ],
    };

    const result = calculateCoverage(answer, metadata);
    expect(result.groundedBytes).toBe(75);
    expect(result.totalBytes).toBe(100);
  });
});

describe("detectUngroundedClaims", () => {
  it("identifies ungrounded sentences", () => {
    const answer = "Grounded text. This sentence has no grounding.";
    const metadata: GeminiGroundingMetadata = {
      groundingChunks: [{ web: { title: "A", uri: "http://a.com" } }],
      groundingSupports: [
        { segment: { startIndex: 0, endIndex: 14 }, groundingChunkIndices: [0] },
      ],
    };

    const claims = detectUngroundedClaims(answer, metadata);

    expect(claims.length).toBeGreaterThan(0);
    expect(claims[0].text).toContain("no grounding");
  });

  it("returns empty array when all sentences are grounded", () => {
    const answer = "Grounded text. More grounded text.";
    const metadata: GeminiGroundingMetadata = {
      groundingChunks: [{ web: { title: "A", uri: "http://a.com" } }],
      groundingSupports: [
        { segment: { startIndex: 0, endIndex: 50 }, groundingChunkIndices: [0] },
        { segment: { startIndex: 50, endIndex: 80 }, groundingChunkIndices: [0] },
      ],
    };

    const claims = detectUngroundedClaims(answer, metadata);
    expect(claims).toHaveLength(0);
  });

  it("respects limit parameter", () => {
    const answer = "A. B. C. D. E. F. G.";
    const metadata: GeminiGroundingMetadata = {
      groundingChunks: [{ web: { title: "A", uri: "http://a.com" } }],
      groundingSupports: [],
    };

    const claims = detectUngroundedClaims(answer, metadata, 3);
    expect(claims.length).toBe(3);
  });
});

describe("extractSearchQueries", () => {
  it("extracts search queries from metadata", () => {
    const queries = extractSearchQueries(mockGroundingMetadata);
    expect(queries).toHaveLength(2);
    expect(queries[0]).toBe("quantum computing breakthroughs 2026");
    expect(queries[1]).toBe("latest quantum hardware developments");
  });

  it("returns empty array when no queries", () => {
    const queries = extractSearchQueries({});
    expect(queries).toHaveLength(0);
  });
});

describe("buildSourcesList", () => {
  it("builds numbered source list", () => {
    const sources = buildSourcesList(mockGroundingMetadata);
    expect(sources).toHaveLength(4);
    expect(sources[0].index).toBe(1);
    expect(sources[0].title).toBe("IBM Research - Quantum Computing");
    expect(sources[0].uri).toBe("https://research.ibm.com/quantum");
  });
});

describe("analyzeGrounding", () => {
  it("returns empty results when no grounding metadata", () => {
    const response = createMockResponse("Some answer");
    const result = analyzeGrounding(response);

    expect(result.answer).toBe("Some answer");
    expect(result.sources).toHaveLength(0);
    expect(result.coverage.groundedPercent).toBe(0);
    expect(result.searchQueries).toHaveLength(0);
    expect(result.sourcesList).toHaveLength(0);
  });

  it("produces full analysis with metadata", () => {
    const response = createMockResponse(
      "Quantum computing is advancing rapidly. Researchers achieved new milestones. Some ungrounded claim here.",
      mockGroundingMetadata
    );
    const result = analyzeGrounding(response);

    expect(result.answer).toContain("Quantum computing");
    expect(result.sources.length).toBeGreaterThan(0);
    expect(result.coverage.totalBytes).toBeGreaterThan(0);
    expect(result.coverage.groundedBytes).toBeGreaterThan(0);
    expect(result.searchQueries.length).toBeGreaterThan(0);
    expect(result.sourcesList.length).toBeGreaterThan(0);
  });
});

describe("formatAnalysis", () => {
  it("produces valid markdown output", () => {
    const response = createMockResponse(
      "Quantum computing is advancing rapidly. Researchers achieved new milestones.",
      mockGroundingMetadata
    );
    const result = analyzeGrounding(response);
    const markdown = formatAnalysis(result);

    expect(markdown).toContain("## Answer");
    expect(markdown).toContain("### Sources (ranked by citation frequency)");
    expect(markdown).toContain("| # | Source | Domain | Citations | Confidence |");
    expect(markdown).toContain("### Coverage");
    expect(markdown).toContain("Grounded:");
    expect(markdown).toContain("Ungrounded:");
    expect(markdown).toContain("### Search Queries");
    expect(markdown).toContain("quantum computing breakthroughs 2026");
    expect(markdown).toContain("### Sources List");
  });

  it("includes ungrounded claims section when present", () => {
    const answer = "Grounded text. This sentence has no grounding.";
    const metadata: GeminiGroundingMetadata = {
      groundingChunks: [{ web: { title: "A", uri: "http://a.com" } }],
      groundingSupports: [
        { segment: { startIndex: 0, endIndex: 14 }, groundingChunkIndices: [0] },
      ],
    };
    const response = createMockResponse(answer, metadata);
    const result = analyzeGrounding(response);
    const markdown = formatAnalysis(result);

    expect(markdown).toContain("### Ungrounded Claims");
    expect(markdown).toContain("no grounding");
  });

  it("handles empty sources gracefully", () => {
    const response = createMockResponse("No sources here");
    const result = analyzeGrounding(response);
    const markdown = formatAnalysis(result);

    expect(markdown).toContain("## Answer");
    expect(markdown).toContain("### Sources (ranked by citation frequency)");
    expect(markdown).toContain("No sources found");
  });
});
