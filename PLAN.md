# opencode-gemini-search - Implementation Plan

## Overview

An OpenCode plugin that wraps Gemini Grounding with Google Search, returning structured grounding analysis: citation-ranked sources, coverage %, ungrounded claims, query trace.

**Tool name:** `opencode_gemini_search`

## Problem

Existing `websearch_cited` returns answer text + inline citations + Sources list, but doesn't expose full grounding metadata in a structured way that helps the LLM reason about:
- Which sources are most reliable (cited multiple times)
- Which claims lack grounding (potential hallucination)
- What percentage of the answer is verified
- What sub-queries the model ran internally

## Design

### Tool Output Format

```markdown
## Answer

[Answer text with inline [1][2] citations]

---

### Sources (ranked by citation frequency)
| # | Source | Domain | Citations | Confidence |
|---|--------|--------|-----------|------------|
| 1 | IBM Research | ibm.com | 5 | high |
| 2 | Google DeepMind | deepmind.google | 4 | high |
| 3 | Medium article | medium.com | 2 | medium |
| 4 | Substack post | substack.com | 0 | none |

### Coverage
- Grounded: 87%
- Ungrounded: 13%

### Ungrounded Claims
1. "UN recognized 2026 as International Year of Quantum..." — no grounding
2. "Fujitsu and RIKEN planning 1,000-qubit machine..." — no grounding

### Search Queries
- "latest developments in quantum computing 2026"
- "quantum computing breakthroughs 2026"
- "new quantum hardware 2026"
```

### File Structure

```
package.json              # peer dep: @opencode-ai/plugin, dev: typescript, vitest, @types/node
tsconfig.json             # ESM, strict, moduleResolution: NodeNext
.gitignore                # node_modules, dist
index.ts                  # Plugin entry — auth hook + tool registration
src/
  types.ts                # Gemini API response types (groundingMetadata schema)
  google.ts               # API client — fetch with getAuth(), extract response
  grounding.ts            # Analyze grounding metadata (ranking, coverage, ungrounded)
  format.ts               # Format answer with inline citations + structured sections
websearch.test.ts         # Unit tests (mock Gemini JSON → verify analysis)
```

### Auth Strategy

**API key only.** No OAuth.

Follows the exact pattern from `websearch-cited`:

1. Plugin registers `auth: { provider: "google", loader(getAuth) { ... } }`
2. User authenticates via `opencode auth login` (key persists in `~/.config/opencode/`)
3. Tool calls `await getAuth()` → returns `{ type: "api", key: "..." }`
4. Plugin extracts `authDetails.key` and uses it for API calls

### Model Configuration

Configurable via `opencode.json`:

```json
{
  "provider": {
    "google": {
      "options": {
        "opencode_gemini_search": {
          "model": "gemini-2.5-pro"
        }
      }
    }
  }
}
```

Falls back to `gemini-2.5-flash` if not configured.

### Grounding Analysis Logic (`src/grounding.ts`)

**1. Source Ranking**
- Build map: `chunkIndex → { count, chunk }`
- For each `groundingSupports`, increment count for each `groundingChunkIndices`
- Sort by count descending
- Assign confidence: `high` (≥3), `medium` (≥2), `low` (1), `none` (0)

**2. Coverage Calculation**
- Total answer length in UTF-8 bytes via `TextEncoder`
- Sum of grounded spans (`groundingSupports.segment.endIndex - segment.startIndex`)
- Handle overlapping spans with a boolean flag array approach
- Report percentage

**3. Ungrounded Claims Detection**
- Split answer into sentences via regex `(?<=[.!?])\s+`
- For each sentence, check if its byte range falls within any `groundingSupports.segment` range
- If not, flag as ungrounded
- Return up to 5 ungrounded claims (most impactful first)

**4. Query Trace**
- Extract `webSearchQueries` from grounding metadata
- Format as bullet list

### Gemini API Client (`src/google.ts`)

- Endpoint: `https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent`
- Headers: `x-goog-api-key: {key}`, `tools: [{ googleSearch: {} }]`
- Must include `include: ["groundingMetadata"]` in request body
- Response parsing extracts `candidates[0].content.parts[].text` + `candidates[0].groundingMetadata`
- Uses `getAuth()` from plugin context (NOT `process.env` or direct env vars)
- Supports `AbortSignal` from OpenCode context for cancellation

### Output Formatting (`src/format.ts`)

Functions:
- `formatAnswerWithCitations(text, metadata)` — inserts `[1][2]` markers at `endIndex` positions
- `formatSourceTable(chunks, citationCounts)` — markdown table sorted by citation count
- `formatCoverage(groundedBytes, totalBytes)` — percentage string
- `formatUngroundedClaims(text, metadata, limit)` — list of unverified claims
- `formatSearchQueries(queries)` — bullet list
- `formatSourcesList(chunks)` — numbered source list with URIs

## Implementation Order

1. **Scaffolding** — `package.json`, `tsconfig.json`, `.gitignore`, build script
2. **`src/types.ts`** — Shared type definitions (Gemini API response schema)
3. **`src/google.ts`** — Gemini API client with `getAuth()` integration
4. **`src/grounding.ts`** — Analysis logic (ranking, coverage, ungrounded detection)
5. **`src/format.ts`** — Output formatting
6. **`index.ts`** — Plugin registration, tool definition, model config resolution
7. **`websearch.test.ts`** — Unit tests + integration tests

## Dependencies

- **Peer:** `@opencode-ai/plugin`
- **Dev:** `typescript`, `vitest`, `@types/node`
- No other runtime dependencies

## Gotchas

- Grounding metadata lives in `candidates[0].groundingMetadata` — must include it in the request body
- Coverage and ungrounded-claim detection rely on UTF-8 byte-level segment ranges from `groundingSupports.segment` — use `TextEncoder`, not `String.length`
- Overlapping spans need a boolean flag array approach, not simple subtraction
- Sentence splitting via `(?<=[.!?])\s+` is simpler and more robust than multi-pattern split, but may miss abbreviations — acceptable trade-off
- Auth via OpenCode's `getAuth()` context — never read API keys from env vars or `.env` files
- Tool name uses snake_case: `opencode_gemini_search` (matches websearch-cited convention)
