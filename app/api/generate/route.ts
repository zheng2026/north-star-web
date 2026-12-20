// app/api/generate/route.ts
// Step 1: Generate search queries from user description
// Fast — completes in ~3-5 seconds

import { NextRequest, NextResponse } from "next/server";
import { requireAccess } from "@/lib/access";
import { generateQueries, type PipelineInput } from "@/lib/pipeline";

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
  const input: PipelineInput = {
    description: body.description || "",
    sector: body.sector || "",
    geography: body.geography || "",
    language: body.language || "en",
  };

  if (!input.description) {
    return NextResponse.json({ error: "Description is required" }, { status: 400 });
  }
  if (String(input.description).length > 4000) {
    return NextResponse.json({ error: "Description is too long (4,000 characters at most)" }, { status: 400 });
  }

  const anthropicKey = process.env.ANTHROPIC_API_KEY;
  if (!anthropicKey) {
    return NextResponse.json({ error: "ANTHROPIC_API_KEY not configured" }, { status: 500 });
  }

  try {
    const queries = await generateQueries(input, anthropicKey);
    return NextResponse.json({ queries });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || "Query generation failed" }, { status: 500 });
  }
}
