// Run with: npm test   (Node 23.6 or later runs TypeScript directly)
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkAccessCode } from "../lib/access-check.ts";

test("refuses everything when ACCESS_CODE is not set", () => {
  for (const given of [undefined, null, "", "anything"]) {
    assert.equal(checkAccessCode(undefined, given), "no-code-on-server");
  }
});

test("refuses everything when ACCESS_CODE is empty or blank", () => {
  for (const expected of ["", "   ", "\t\n"]) {
    for (const given of [null, "", "   ", "anything"]) {
      assert.equal(checkAccessCode(expected, given), "no-code-on-server");
    }
  }
});

test("refuses a missing, empty, blank or wrong code", () => {
  for (const given of [undefined, null, "", "   ", "wrong", "right-cod", "right-code-and-more", "RIGHT-CODE"]) {
    assert.equal(checkAccessCode("right-code", given), "denied", String(given));
  }
});

test("lets the right code through, ignoring outer spaces", () => {
  assert.equal(checkAccessCode("right-code", "right-code"), "ok");
  assert.equal(checkAccessCode(" right-code ", "right-code "), "ok");
});
