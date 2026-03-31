// lib/pipeline.ts
// Core pipeline logic for the North Star Agent

import Anthropic from "@anthropic-ai/sdk";

// ─── Types ───────────────────────────────────────────────────────

export interface PipelineInput {
  description: string; // what the user is building / exploring
  sector?: string;
  geography?: string;
  language?: string; // "en", "es", "both"
}

export interface SearchResult {
  url: string;
  title: string;
  snippet: string;
  sourceQuery: string;
}

export interface Finding {
  commissioner: string;
  problemMeasured: string;
  keyFigure: string;
  geographicScope: string;
  date: string;
  sourceType: string;
  confidence: "high" | "medium" | "low";
  researcher: string;
  summary: string;
  url: string;
  title: string;
  // User A (product intelligence) fields
  impliedFeatures: string;
  marketGap: string;
  pricingSignal: string;
}

export interface PipelineStatus {
  stage: "generating" | "searching" | "screening" | "analyzing" | "complete" | "error";
  message: string;
  progress?: number; // 0-100
  queriesGenerated?: number;
  urlsFound?: number;
  urlsScreened?: number;
  matchesFound?: number;
  findings?: Finding[];
  error?: string;
}

// ─── Step 1: Generate Queries ────────────────────────────────────

const QUERY_GENERATION_PROMPT = `You are generating search queries for the "Madrid Pattern" — finding organizations that have PAID to quantify their own losses or operational pain that matches what a specific tool solves.

The user has built a tool. Here is what it does:
<tool_description>
{USER_INPUT}
</tool_description>

{SECTOR_LINE}
{GEO_LINE}

Your job: work BACKWARD from this tool to the pain it solves, then generate search queries that find organizations who have COMMISSIONED STUDIES measuring that exact pain.

Step 1 (internal, do not output): Identify what operational problems this tool addresses. What bottleneck does it remove? What manual process does it replace? What delay does it shorten? What cost does it reduce?

Step 2 (internal, do not output): Think about who suffers from those problems. What industries? What types of organizations? What trade associations represent them?

Step 3 (output): Generate 30-50 search queries that find:
1. Industry association studies quantifying losses related to the problems this tool solves (e.g., "cost of [problem] study", "[association] report [problem] losses")
2. Government/regulatory reports measuring inefficiency or backlogs in the areas this tool addresses
3. Consulting firm reports (McKinsey, Deloitte, PwC, sector-specific firms) with dollar figures on the relevant pain
4. Press releases announcing commissioned research about these problems
5. Conference presentations where executives share loss data related to these bottlenecks

Each query should combine:
- Commissioner signal language: "commissioned by", "sponsored by", "study finds", "survey reveals", "report shows", "annual losses", "costs the industry"
- Loss/cost language: "cost of", "economic impact", "annual losses", "estimated cost per", "hours spent on", "processing cost"
- Domain terms derived from the problems this tool solves (NOT the tool's features — the PAIN it addresses)

IMPORTANT: The user may not know which industries need their tool. Search broadly across sectors that could have this pain, not just the obvious ones.

{LANGUAGE_INSTRUCTION}

Return ONLY a JSON array of query strings. No explanation, no markdown, no backticks. Just the JSON array.

Example: if the tool automates document extraction from PDFs, the queries should NOT be about "PDF extraction tools" — they should be about "cost of manual document processing", "data entry error rate study", "hours spent on manual form review report", etc.`;

export async function generateQueries(
  input: PipelineInput,
  anthropicKey: string
): Promise<string[]> {
  const client = new Anthropic({ apiKey: anthropicKey });

  const sectorLine = input.sector
    ? `Sector/industry focus: ${input.sector}`
    : "";
  const geoLine = input.geography
    ? `Geographic focus: ${input.geography}`
    : "";

  let langInstruction = "";
  if (input.language === "es" || input.language === "both") {
    langInstruction =
      'Include queries in both English and Spanish. For Spanish, use terms like "coste de", "impacto económico", "estudio encargado por", "pérdidas anuales", "informe elaborado para".';
  } else {
    langInstruction = "Generate queries in English.";
  }

  const prompt = QUERY_GENERATION_PROMPT.replace("{USER_INPUT}", input.description)
    .replace("{SECTOR_LINE}", sectorLine)
    .replace("{GEO_LINE}", geoLine)
    .replace("{LANGUAGE_INSTRUCTION}", langInstruction);

  const response = await client.messages.create({
    model: "claude-haiku-4-5-20251001",
    max_tokens: 4000,
    messages: [{ role: "user", content: prompt }],
  });

  const text =
    response.content[0].type === "text" ? response.content[0].text : "";

  try {
    const queries = JSON.parse(text.trim());
    if (Array.isArray(queries)) return queries;
  } catch {
    // Try to extract JSON array from the response
    const match = text.match(/\[[\s\S]*\]/);
    if (match) {
      try {
        return JSON.parse(match[0]);
      } catch {}
    }
  }

  return [];
}

// ─── Step 2: Search via Serper ───────────────────────────────────

export async function searchSerper(
  query: string,
  serperKey: string
): Promise<SearchResult[]> {
  const response = await fetch("https://google.serper.dev/search", {
    method: "POST",
    headers: {
      "X-API-KEY": serperKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ q: query, num: 10 }),
  });

  if (!response.ok) {
    console.error(`Serper error for query "${query}": ${response.status}`);
    return [];
  }

  const data = await response.json();
  const results: SearchResult[] = [];

  for (const item of data.organic || []) {
    results.push({
      url: item.link || "",
      title: item.title || "",
      snippet: item.snippet || "",
      sourceQuery: query,
    });
  }

  for (const item of data.news || []) {
    results.push({
      url: item.link || "",
      title: item.title || "",
      snippet: item.snippet || "",
      sourceQuery: query,
    });
  }

  return results;
}

export async function runAllSearches(
  queries: string[],
  serperKey: string,
  onProgress?: (searched: number, total: number, urlCount: number) => void
): Promise<SearchResult[]> {
  const allResults: SearchResult[] = [];
  const seenUrls = new Set<string>();

  for (let i = 0; i < queries.length; i++) {
    const results = await searchSerper(queries[i], serperKey);

    for (const r of results) {
      if (r.url && !seenUrls.has(r.url)) {
        seenUrls.add(r.url);
        allResults.push(r);
      }
    }

    onProgress?.(i + 1, queries.length, allResults.length);

    // Rate limit: 0.3s between requests
    await new Promise((resolve) => setTimeout(resolve, 300));
  }

  return allResults;
}

// ─── Step 3: Fetch page and screen with Haiku ────────────────────

const SCREENING_PROMPT = `You are screening web pages for the "Madrid Pattern" — evidence that an organization has PAID to quantify its own operational losses or pain.

A MATCH means:
1. An organization (industry association, company, government body, trade group) COMMISSIONED, SPONSORED, or FUNDED a study/report/survey
2. The study contains a SPECIFIC DOLLAR FIGURE, METRIC, or QUANTIFIED MEASURE of losses, costs, or inefficiency
3. The pain described is OPERATIONAL (bottlenecks, delays, manual processes, cost overruns) — not just market commentary

A match does NOT require:
- The full study to be on this page (a press release summarizing findings counts)
- The commissioner to be named (if the study itself has a clear dollar figure, that's enough)

If this page is a MATCH, respond with ONLY a JSON object (no markdown, no backticks):
{
  "match": true,
  "commissioner": "who paid for or published the study",
  "problem_measured": "what specific problem was quantified",
  "key_figure": "the headline number",
  "geographic_scope": "national/regional/municipal/company-specific",
  "date": "publication date if available",
  "source_type": "press release / full report / news coverage / presentation / government filing",
  "confidence": "high / medium / low",
  "researcher": "who conducted the study if different from commissioner",
  "summary": "2-3 sentence summary",
  "implied_features": "what product features or capabilities does this pain imply someone should build?",
  "market_gap": "what solution gap does this suggest exists?",
  "pricing_signal": "what does the dollar figure tell you about willingness to pay for a solution?"
}

If this page is NOT a match, respond with ONLY:
{"match": false, "reason": "brief reason"}

Here is the page content:
<page>
TITLE: {TITLE}
URL: {URL}
CONTENT: {CONTENT}
</page>`;

async function fetchPageText(url: string): Promise<string | null> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);

    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; NorthStarAgent/1.0; research tool)",
      },
    });

    clearTimeout(timeout);

    if (!response.ok) return null;

    const contentType = response.headers.get("content-type") || "";
    if (!contentType.includes("text/html") && !contentType.includes("text/plain")) {
      return null;
    }

    const html = await response.text();

    // Basic HTML to text extraction
    const text = html
      .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, "")
      .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
      .replace(/<nav[^>]*>[\s\S]*?<\/nav>/gi, "")
      .replace(/<footer[^>]*>[\s\S]*?<\/footer>/gi, "")
      .replace(/<header[^>]*>[\s\S]*?<\/header>/gi, "")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&#\d+;/g, "")
      .replace(/\s+/g, " ")
      .trim();

    // Truncate to ~3000 chars to stay within Haiku's sweet spot
    return text.slice(0, 3000);
  } catch {
    return null;
  }
}

export async function screenResult(
  result: SearchResult,
  anthropicKey: string
): Promise<Finding | null> {
  const pageText = await fetchPageText(result.url);

  if (!pageText || pageText.length < 100) return null;

  const client = new Anthropic({ apiKey: anthropicKey });

  const prompt = SCREENING_PROMPT.replace("{TITLE}", result.title)
    .replace("{URL}", result.url)
    .replace("{CONTENT}", pageText);

  try {
    const response = await client.messages.create({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 1000,
      messages: [{ role: "user", content: prompt }],
    });

    const text =
      response.content[0].type === "text" ? response.content[0].text : "";

    // Parse JSON response
    let parsed;
    try {
      parsed = JSON.parse(text.trim());
    } catch {
      const match = text.match(/\{[\s\S]*\}/);
      if (match) parsed = JSON.parse(match[0]);
      else return null;
    }

    if (!parsed.match) return null;

    return {
      commissioner: parsed.commissioner || "Unknown",
      problemMeasured: parsed.problem_measured || "",
      keyFigure: parsed.key_figure || "",
      geographicScope: parsed.geographic_scope || "",
      date: parsed.date || "",
      sourceType: parsed.source_type || "",
      confidence: parsed.confidence || "low",
      researcher: parsed.researcher || "",
      summary: parsed.summary || "",
      url: result.url,
      title: result.title,
      impliedFeatures: parsed.implied_features || "",
      marketGap: parsed.market_gap || "",
      pricingSignal: parsed.pricing_signal || "",
    };
  } catch (e) {
    console.error(`Screening error for ${result.url}:`, e);
    return null;
  }
}

export async function screenAllResults(
  results: SearchResult[],
  anthropicKey: string,
  onProgress?: (screened: number, total: number, matches: number) => void
): Promise<Finding[]> {
  const findings: Finding[] = [];
  const seenUrls = new Set<string>();

  // Process in batches of 5 for some parallelism without overwhelming APIs
  const batchSize = 5;

  for (let i = 0; i < results.length; i += batchSize) {
    const batch = results.slice(i, i + batchSize);

    const promises = batch.map(async (result) => {
      if (seenUrls.has(result.url)) return null;
      seenUrls.add(result.url);
      return screenResult(result, anthropicKey);
    });

    const batchResults = await Promise.all(promises);

    for (const finding of batchResults) {
      if (finding) findings.push(finding);
    }

    onProgress?.(
      Math.min(i + batchSize, results.length),
      results.length,
      findings.length
    );

    // Small delay between batches
    await new Promise((resolve) => setTimeout(resolve, 200));
  }

  return findings;
}
