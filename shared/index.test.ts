import { describe, expect, it } from "vitest";
import { SHARED_WORKSPACE_READY } from "./index.js";

describe("shared workspace setup", () => {
  it("exports workspace readiness flag", () => {
    expect(SHARED_WORKSPACE_READY).toBe(true);
  });
});
