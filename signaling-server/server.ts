import { SHARED_WORKSPACE_READY } from "@quiz-platform/shared";

export function isSignalingScaffoldReady(): boolean {
  return SHARED_WORKSPACE_READY;
}
