# @waidrin/engine

This is the headless engine of [Waidrin](https://github.com/p-e-w/waidrin), adapted to run in React Native and in any other JS runtime. It is licensed AGPL-3.0-or-later. Original code © 2025 Philipp Emanuel Weidmann and contributors.

- `schemas.ts`: Zod schemas for the state. Adds `language`.
- `state.ts`: Zustand + Immer store with an async mutex. Storage is injectable via `setStateStorage()`, and you restore a saved game with `hydrateState()`.
- `engine.ts`: the `next()` / `back()` / `reset()` state machine. Progress callbacks include a `stepId`.
- `prompts.ts` and `context.ts`: prompts and the context budget with scene summaries.
- `backend.ts`:
  - the `Backend` interface (unchanged);
  - `BaseBackend`, which handles structured output and tolerant JSON parsing;
  - `OpenAICompatibleBackend`, which streams SSE over an injectable `fetch`.

To test it, run `npm run test:engine`. It plays a full flow against a fake streaming server in all three structured-output modes.
