# AGENTS.md

On start load the `coding` and `npm` skills from `npx @degreesign/skills` (already installed).

## Build and dist rules

- **Never build the package** casually. `dist/` is a committed build artifact and is only rebuilt deliberately for a release.
- Tests run from source with `ts-node`; never build to run them.
- If you ever build for testing, revert every change under `dist/` (e.g. `git checkout dist`) before finishing.
- Never stage, commit or report `dist/` changes as part of a change.
- Inspect the publish contents with `npm pack --dry-run` before a release and confirm only `dist/` and `bin/` ship.

## Code organization rules

- `src/index.ts` is the only public entry.
- `src/types.ts` holds every interface, type and enum.
- Implementation modules live in seven dirs: `src/core/*` (shared primitives), `src/payments/*` (rails), `src/state/*` (ledger and counters), `src/catalog/*` (config and tools), `src/publish/*` (manifest, site and build), `src/gateway/*` (HTTP and JSON-RPC) and `src/client/*` (agent client and token store).
- **Do not duplicate code.** Code needed in more than one place must be a shared helper in the same location.
- Keep `changes.md` updated with public API changes only (new exports, changed types, breaking changes). Ignore internal refactors, renames, tests and tooling.
- The changelog version header must always match the `version` in `package.json` exactly.

## Version bump rule

- **Only bump the `version` in `package.json` when explicitly requested.** Never bump it on your own initiative.

## Minimal diff rules

- **Keep the diff absolutely minimal.** Only touch what the task requires: never reformat unrelated code, reorder or rename symbols that were not asked for, or move code beyond the request.

## Docs rules

- `docs/architecture.html` is the committed dependency map. Update it in the same change as the code and verify it with the npm skill's `check_architecture.mjs`.
- Keep `docs/index.html`, `docs/showcase.css` and `docs/showcase.js` beside each other and matching the public API.
- Never put secrets, tokens, private URLs or machine-specific paths in the repository files.
