// app/api/search/route.ts
// Step 2: Run a batch of queries through Serper
// Processes up to 20 queries per call (~10-15 seconds)

import { NextRequest, NextResponse } from "next/server";
import { requireAccess } from "@/lib/access";
import { searchSerper, type SearchResult } from "@/lib/pipeline";

export const maxDuration = 30;

export async function POST(req: NextRequest) {
  const denied = requireAccess(req);
  if (denied) return denied;
  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const queries: string[] = Array.isArray(body.queries) ? body.queries : [];

  if (queries.length === 0) {
    return NextResponse.json({ error: "No queries provided" }, { status: 400 });
  }

  if (queries.length > 20) {
    return NextResponse.json({ error: "At most 20 queries per call" }, { status: 400 });
  }

  const serperKey = process.env.SERPER_API_KEY;
  if (!serperKey) {
    return NextResponse.json({ error: "SERPER_API_KEY not configured" }, { status: 500 });
  }

  // Existing URLs to deduplicate against (passed from frontend)
  const existingUrls: string[] = body.existingUrls || [];
  const seenUrls = new Set(existingUrls);

  try {
    const results: SearchResult[] = [];

    for (const query of queries) {
      const searchResults = await searchSerper(query, serperKey);

      for (const r of searchResults) {
        if (r.url && !seenUrls.has(r.url)) {
          seenUrls.add(r.url);
          results.push(r);
        }
      }

      // Small delay between queries
      await new Promise((resolve) => setTimeout(resolve, 250));
    }

    return NextResponse.json({
      results,
      newUrls: results.map((r) => r.url),
    });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || "Search failed" }, { status: 500 });
  }
}
