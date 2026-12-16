# Engineering Decisions

This log records architectural and implementation fill-in decisions made while building the Quiz Platform.

## 0.1 Workspace & Tooling Setup
- **Monorepo layout:** Adopted npm workspaces (`shared`, `signaling-server`, `client`) per the build plan, overriding the single-package directory tree implied in `SPEC.md` while keeping all module boundaries and responsibilities intact.
- **Shared package resolution:** `@quiz-platform/shared` compiles TypeScript to `shared/dist/` with declarations (`NodeNext` module resolution with `.js` relative import specifiers) so both Node ESM (`signaling-server`) and Vite (`client`) resolve exports cleanly without runtime bundler mismatches.
- **CSV module location:** Placed CSV question-bank import/export logic in `shared/csvBank.ts` alongside `shared/scoring.ts` so both editor validation and future tooling share identical parsing and formula-escaping rules.
