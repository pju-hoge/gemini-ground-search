import type { GeminiGroundingMetadata, GeminiGenerateContentResponse, GroundingAnalysisResult, RankedSource, CoverageResult, UngroundedClaim, SourceEntry } from "./types";
import { extractAnswer, extractGroundingMetadata, rankSources, calculateCoverage, detectUngroundedClaims, extractSearchQueries, buildSourcesList } from "./google";

export function analyzeGrounding(response: GeminiGenerateContentResponse, rawAnswer?: string): GroundingAnalysisResult {
  const answer = rawAnswer || extractAnswer(response as any);
  const metadata = extractGroundingMetadata(response as any);

  if (!metadata) {
    return {
      answer,
      sources: [],
      coverage: { groundedPercent: 0, ungroundedPercent: 0, groundedBytes: 0, totalBytes: new TextEncoder().encode(answer).length },
      ungroundedClaims: [],
      searchQueries: [],
      sourcesList: [],
    };
  }

  const sources = rankSources(metadata);
  const rawCoverage = calculateCoverage(answer, metadata);
  const totalBytes = rawCoverage.totalBytes;
  const groundedBytes = rawCoverage.groundedBytes;
  const groundedPercent = totalBytes > 0 ? (groundedBytes / totalBytes) * 100 : 0;
  const ungroundedPercent = totalBytes > 0 ? ((totalBytes - groundedBytes) / totalBytes) * 100 : 0;
  const coverage: CoverageResult = {
    groundedPercent,
    ungroundedPercent,
    groundedBytes,
    totalBytes,
  };
  const ungroundedClaims = detectUngroundedClaims(answer, metadata);
  const searchQueries = extractSearchQueries(metadata);
  const sourcesList = buildSourcesList(metadata);

  return {
    answer,
    sources,
    coverage,
    ungroundedClaims,
    searchQueries,
    sourcesList,
  };
}

export function formatAnalysis(result: GroundingAnalysisResult): string {
  const lines: string[] = [];

  lines.push("## Answer");
  lines.push("");
  lines.push(result.answer);
  lines.push("");
  lines.push("---");
  lines.push("");

  // Sources table
  lines.push("### Sources (ranked by citation frequency)");
  lines.push("");
  lines.push("| # | Source | Domain | Citations | Confidence |");
  lines.push("|---|--------|--------|-----------|------------|");

  for (const source of result.sources) {
    lines.push(`| ${source.index} | ${source.title} | ${source.domain} | ${source.citationCount} | ${source.confidence} |`);
  }

  if (result.sources.length === 0) {
    lines.push("| — | No sources found | — | 0 | none |");
  }

  lines.push("");

  // Coverage
  lines.push("### Coverage");
  lines.push(`- **Grounded:** ${result.coverage.groundedPercent.toFixed(1)}%`);
  lines.push(`- **Ungrounded:** ${result.coverage.ungroundedPercent.toFixed(1)}%`);
  lines.push("");

  // Ungrounded claims
  if (result.ungroundedClaims.length > 0) {
    lines.push("### Ungrounded Claims (potential hallucination risk)");
    lines.push("");
    for (let i = 0; i < result.ungroundedClaims.length; i++) {
      const claim = result.ungroundedClaims[i];
      lines.push(`${i + 1}. "${claim.text}" — no grounding`);
    }
    lines.push("");
  }

  // Search queries
  if (result.searchQueries.length > 0) {
    lines.push("### Search Queries");
    lines.push("");
    for (const query of result.searchQueries) {
      lines.push(`- "${query}"`);
    }
    lines.push("");
  }

  // Sources list
  if (result.sourcesList.length > 0) {
    lines.push("### Sources List");
    lines.push("");
    for (const source of result.sourcesList) {
      lines.push(`[${source.index}] ${source.title} - ${source.uri}`);
    }
    lines.push("");
  }

  return lines.join("\n");
}
