// app/api/screen/route.ts
// Step 3: Screen a batch of URLs with Claude Haiku
// Processes up to 8 URLs per call (~15-25 seconds)

import { NextRequest, NextResponse } from "next/server";
import { requireAccess } from "@/lib/access";
import { screenResult, type SearchResult, type Finding } from "@/lib/pipeline";

export const maxDuration = 55; // just under hobby limit

export async function POST(req: NextRequest) {
  const denied = requireAccess(req);
  if (denied) return denied;
  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const results: SearchResult[] = Array.isArray(body.results) ? body.results : [];

  if (results.length === 0) {
    return NextResponse.json({ error: "No results to screen" }, { status: 400 });
  }

  if (results.length > 10) {
    return NextResponse.json({ error: "At most 10 results per call" }, { status: 400 });
  }

  const anthropicKey = process.env.ANTHROPIC_API_KEY;
  if (!anthropicKey) {
    return NextResponse.json({ error: "ANTHROPIC_API_KEY not configured" }, { status: 500 });
  }

  try {
    const findings: Finding[] = [];

    // Process in parallel batches of 4 within this call
    const batchSize = 4;
    for (let i = 0; i < results.length; i += batchSize) {
      const batch = results.slice(i, i + batchSize);
      const promises = batch.map((r) => screenResult(r, anthropicKey));
      const batchFindings = await Promise.all(promises);

      for (const f of batchFindings) {
        if (f) findings.push(f);
      }

      // Small delay between sub-batches
      if (i + batchSize < results.length) {
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
    }

    return NextResponse.json({ findings });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || "Screening failed" }, { status: 500 });
  }
}
