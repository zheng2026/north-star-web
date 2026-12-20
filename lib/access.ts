// lib/access.ts
// Guard for every route that spends money (Anthropic or Serper calls).
//
// Fails closed:
//   - If the server variable ACCESS_CODE is not set (or is blank), every
//     paid request is refused.
//   - Otherwise the request must carry the same code in the
//     "x-access-code" header. The comparison runs in constant time.
//
// A memory-based rate limit would not help here: on serverless hosting each
// request can land on a fresh instance with empty memory. The access code is
// the guard.

import { NextRequest, NextResponse } from "next/server";
import { checkAccessCode } from "./access-check";

export const ACCESS_HEADER = "x-access-code";

/**
 * Returns null when the request may go on, or a 401 response to return
 * as-is. Call it first, before reading the body or any API key.
 */
export function requireAccess(req: NextRequest): NextResponse | null {
  const result = checkAccessCode(process.env.ACCESS_CODE, req.headers.get(ACCESS_HEADER));
  if (result === "ok") return null;
  if (result === "no-code-on-server") {
    return NextResponse.json(
      { error: "This server has no access code set (or one shorter than 12 characters), so it accepts no requests." },
      { status: 401 }
    );
  }
  return NextResponse.json({ error: "Access code missing or wrong." }, { status: 401 });
}
