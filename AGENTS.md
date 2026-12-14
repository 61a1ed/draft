# Project notes

## Verification
- Frontend (`draft_frontend/`): `npm run typecheck`, `npx vitest run`, format with `npx prettier --write <files>`.
- Backend unit tests (`draft_backend/`): `uv run pytest tests -q`.
- Backend integration tests (throwaway PostgreSQL on a free port):
  `uv run pytest tests --integration --pg-bin "D:\Downloads\postgresql-18.6-5-windows-x64-binaries\pgsql\bin" -q`
  (the `tests` path is required so `tests/conftest.py` registers the options).
- Lint: `uv run ruff check scripts tests src` (two pre-existing F841 warnings in `tests/test_integration.py`).

## Local dev
- From `draft_backend/`: `uv run python .\scripts\dev.py --pg-bin "D:\Downloads\postgresql-18.6-5-windows-x64-binaries\pgsql\bin"`.
  If Postgres fails with "could not bind ... port 55440", an older dev run is still running.

## Catalog data
- `scripts/snapshot_showdown.py` -> `../pokemon_details.json` (types, abilities, stats, Megas, Champions
  learnsets, and default Reg M-C sets from Smogon usage stats) -> `scripts/import_catalog.py --details`.
- Matchups damage calculator only allows moves from a Pokémon's Champions learnset (`Draftable.moves`).
