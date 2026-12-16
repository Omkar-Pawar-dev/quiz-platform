import { describe, expect, it } from "vitest";
import { isSignalingScaffoldReady } from "./server.js";

describe("signaling-server workspace setup", () => {
  it("resolves @quiz-platform/shared", () => {
    expect(isSignalingScaffoldReady()).toBe(true);
  });
});
