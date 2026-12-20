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

test("refuses everything when ACCESS_CODE is shorter than 12 characters", () => {
  assert.equal(checkAccessCode("short", "short"), "no-code-on-server");
  assert.equal(checkAccessCode("elevenchars", "elevenchars"), "no-code-on-server");
  assert.equal(checkAccessCode("twelve-chars", "twelve-chars"), "ok");
});

test("refuses a missing, empty, blank or wrong code", () => {
  for (const given of [undefined, null, "", "   ", "wrong", "right-code-lon", "right-code-long-and-more", "RIGHT-CODE-LONG"]) {
    assert.equal(checkAccessCode("right-code-long", given), "denied", String(given));
  }
});

test("lets the right code through, ignoring outer spaces", () => {
  assert.equal(checkAccessCode("right-code-long", "right-code-long"), "ok");
  assert.equal(checkAccessCode(" right-code-long ", "right-code-long "), "ok");
});
