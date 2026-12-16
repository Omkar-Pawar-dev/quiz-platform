import { SHARED_WORKSPACE_READY } from "@quiz-platform/shared";

export function App() {
  return (
    <main>
      <h1>Quiz Platform</h1>
      <p>Workspace ready: {String(SHARED_WORKSPACE_READY)}</p>
    </main>
  );
}
