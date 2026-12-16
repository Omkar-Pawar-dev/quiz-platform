import { describe, expect, it } from "vitest";
import { SHARED_WORKSPACE_READY } from "@quiz-platform/shared";

describe("client workspace setup", () => {
  it("resolves @quiz-platform/shared", () => {
    expect(SHARED_WORKSPACE_READY).toBe(true);
  });
});
