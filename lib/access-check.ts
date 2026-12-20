// lib/access-check.ts
// The access-code decision on its own, with no Next.js import, so it can be
// tested with plain Node (see tests/access.test.ts).

import { createHash, timingSafeEqual } from "crypto";

export type AccessResult = "ok" | "no-code-on-server" | "denied";

// A short code can be guessed: nothing slows down repeated tries on
// serverless hosting. A server code shorter than this counts as no code.
export const MIN_CODE_LENGTH = 12;

function digest(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

/**
 * expected: the server's ACCESS_CODE (may be undefined).
 * given: the request's x-access-code header (may be null).
 * Fails closed: no code on the server means every request is refused.
 */
export function checkAccessCode(
  expected: string | undefined,
  given: string | null | undefined
): AccessResult {
  const want = (expected ?? "").trim();
  if (want.length < MIN_CODE_LENGTH) return "no-code-on-server";
  const got = (given ?? "").trim();
  // Hashing both sides gives equal-length buffers, so timingSafeEqual never
  // throws and the time taken does not depend on where the codes differ.
  if (got.length > 0 && timingSafeEqual(digest(got), digest(want))) return "ok";
  return "denied";
}
