import { expect, it } from "vitest";

import { tabId } from "../src/tab-id.ts";

it("is a compact token that is safe in keys, URLs and logs", () => {
  expect(tabId).toMatch(/^[a-z0-9]+-[a-z0-9]*$/);
});
