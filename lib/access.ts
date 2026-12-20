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

import { createHash, timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";

export const ACCESS_HEADER = "x-access-code";

function digest(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

/**
 * Returns null when the request may go on, or a 401 response to return
 * as-is. Call it first, before reading the body or any API key.
 */
export function requireAccess(req: NextRequest): NextResponse | null {
  const expected = (process.env.ACCESS_CODE ?? "").trim();
  if (!expected) {
    return NextResponse.json(
      { error: "This server has no access code set, so it accepts no requests." },
      { status: 401 }
    );
  }

  const given = (req.headers.get(ACCESS_HEADER) ?? "").trim();
  // Hashing both sides gives equal-length buffers, so timingSafeEqual
  // never throws and the time taken does not depend on where they differ.
  const ok = given.length > 0 && timingSafeEqual(digest(given), digest(expected));
  if (!ok) {
    return NextResponse.json({ error: "Access code missing or wrong." }, { status: 401 });
  }
  return null;
}
