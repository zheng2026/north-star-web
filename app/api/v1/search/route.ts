// app/api/v1/search/route.ts
// 
// Unified North Star API endpoint.
// POST a tool description, get back quantified pain findings.
//
// Usage:
//   curl -X POST https://your-app.vercel.app/api/v1/search \
//     -H "Content-Type: application/json" \
//     -H "x-access-code: $ACCESS_CODE" \
//     -d '{"tool": "we built an AI that validates payment data before processing"}'
//
// Optional fields:
//   sector: "Insurance" — narrow the search to a specific industry
//   geography: "Spain" — narrow to a geography
//   language: "en" | "es" | "both" — query language (default: "en")
//   max_results: 60 — max URLs to screen (default: 60, max: 100)
//
// Every POST must carry the header "x-access-code" matching the server's
// ACCESS_CODE variable; without it (or when ACCESS_CODE is unset) the
// answer is 401 and nothing is spent.
//
// Returns:
//   { 
//     findings: [...],
//     meta: { queries_generated, urls_found, urls_screened, matches_found, cost_estimate, duration_seconds }
//   }

import { NextRequest, NextResponse } from "next/server";
import { requireAccess } from "@/lib/access";
import {
  generateQueries,
  searchSerper,
  screenResult,
  type PipelineInput,
  type SearchResult,
  type Finding,
} from "@/lib/pipeline";

export const maxDuration = 300; // Pro plan

export async function POST(req: NextRequest) {
  const denied = requireAccess(req);
  if (denied) return denied;
  const startTime = Date.now();

  // Parse input
  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body" },
      { status: 400 }
    );
  }

  // Accept both "tool" (new framing) and "description" (backward compat)
  const description = body.tool || body.description || "";
  if (!description) {
    return NextResponse.json(
      {
        error: "Missing required field: 'tool'",
        usage: "POST with { \"tool\": \"describe what your tool does\" }",
        optional: "sector, geography, language (en|es|both), max_results (default 60)",
      },
      { status: 400 }
    );
  }

  if (String(description).length > 4000) {
    return NextResponse.json(
      { error: "Field 'tool' is too long (4,000 characters at most)" },
      { status: 400 }
    );
  }

  const input: PipelineInput = {
    description,
    sector: body.sector || "",
    geography: body.geography || "",
    language: body.language || "en",
  };

  const requested = Number(body.max_results);
  const maxScreening =
    Number.isFinite(requested) && requested >= 1 ? Math.min(Math.floor(requested), 100) : 60;

  const anthropicKey = process.env.ANTHROPIC_API_KEY;
  const serperKey = process.env.SERPER_API_KEY;

  if (!anthropicKey || !serperKey) {
    return NextResponse.json(
      { error: "Server API keys not configured" },
      { status: 500 }
    );
  }

  try {
    // Step 1: Generate queries
    const queries = await generateQueries(input, anthropicKey);

    if (queries.length === 0) {
      return NextResponse.json(
        { error: "Could not generate queries from your tool description. Try being more specific about what problem it solves." },
        { status: 422 }
      );
    }

    // Step 2: Run all searches, deduplicate
    const allResults: SearchResult[] = [];
    const seenUrls = new Set<string>();

    for (const query of queries) {
      try {
        const results = await searchSerper(query, serperKey);
        for (const r of results) {
          if (r.url && !seenUrls.has(r.url)) {
            seenUrls.add(r.url);
            allResults.push(r);
          }
        }
      } catch {}
      // Rate limit
      await new Promise((resolve) => setTimeout(resolve, 250));
    }

    if (allResults.length === 0) {
      return NextResponse.json({
        findings: [],
        meta: {
          queries_generated: queries.length,
          urls_found: 0,
          urls_screened: 0,
          matches_found: 0,
          cost_estimate: "$0.05",
          duration_seconds: Math.round((Date.now() - startTime) / 1000),
          note: "No search results found. Try a broader tool description or different geography.",
        },
      });
    }

    // Step 3: Screen top results
    const toScreen = allResults.slice(0, maxScreening);
    const findings: Finding[] = [];

    // Process in parallel batches of 5
    const batchSize = 5;
    for (let i = 0; i < toScreen.length; i += batchSize) {
      const batch = toScreen.slice(i, i + batchSize);
      const promises = batch.map((r) => screenResult(r, anthropicKey));
      const results = await Promise.all(promises);

      for (const f of results) {
        if (f) findings.push(f);
      }

      // Small delay between batches
      if (i + batchSize < toScreen.length) {
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
    }

    // Sort by confidence
    findings.sort((a, b) => {
      const order: Record<string, number> = { high: 0, medium: 1, low: 2 };
      return (order[a.confidence] || 2) - (order[b.confidence] || 2);
    });

    const durationSeconds = Math.round((Date.now() - startTime) / 1000);
    const estimatedCost = `~$${(0.05 + toScreen.length * 0.001).toFixed(2)}`;

    return NextResponse.json({
      findings,
      meta: {
        tool_description: description,
        sector: input.sector || null,
        geography: input.geography || null,
        queries_generated: queries.length,
        urls_found: allResults.length,
        urls_screened: toScreen.length,
        matches_found: findings.length,
        cost_estimate: estimatedCost,
        duration_seconds: durationSeconds,
      },
    });
  } catch (e: any) {
    return NextResponse.json(
      { error: e.message || "Pipeline failed" },
      { status: 500 }
    );
  }
}

// GET returns usage info
export async function GET() {
  return NextResponse.json({
    name: "North Star Agent API",
    version: "0.1.0",
    description: "Find organizations that have paid to quantify the pain your tool solves.",
    endpoint: "POST /api/v1/search",
    auth: "header x-access-code (required; requests without it are refused)",
    required: {
      tool: "string — describe what your tool does",
    },
    optional: {
      sector: "string — narrow to a specific industry",
      geography: "string — narrow to a geography",
      language: "en | es | both (default: en)",
      max_results: "number — max URLs to screen (default: 60, max: 100)",
    },
    example: {
      tool: "We built an AI that validates payment data and flags errors before bank processing",
      sector: "Financial services",
      geography: "US",
    },
    returns: {
      findings: "array of { commissioner, problemMeasured, keyFigure, confidence, impliedFeatures, marketGap, pricingSignal, url, ... }",
      meta: "{ queries_generated, urls_found, urls_screened, matches_found, cost_estimate, duration_seconds }",
    },
    cost: "~$0.10-0.20 per run",
    time: "~3-10 minutes",
  });
}
