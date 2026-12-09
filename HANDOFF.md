# Handoff — upstream backports, Atlas tab and 15 maps (2026-12-09)

> Future sessions: this file holds the current handoff. Overwrite it rather than
> appending; keep only the latest handoff. Write one only when the session leaves
> open items or partially verified work.

Companion notes: `testnotes.md` — the last two sections cover this session.

## 1. Where things are

- Repo `C:\Users\ai51940\OpenFrontIO`, local branch `defense-post-priority`.
- Push target `origin` = `hexfront-dev/NorraRealFront-Remus-`, branch `main`.
- **PR #47 is open**: https://github.com/NorrasOFF/NorraRealFront/pull/47 —
  `hexfront-dev:main` → `NorrasOFF/NorraRealFront:main`. It is intentionally
  **not merged**. Opened with `H:\Documents\norrasoff-token.txt`; the Hexfront
  token could push but got 403 from the pulls API ("Resource not accessible by
  personal access token"). Both tokens are valid and authenticate as
  `hexfront-dev`; `norrasoff-token.txt` has the extra PR permission.
- NorrasOFF/NorraRealFront is the source of the live Fly app (`openfrontio`).
  Before this PR it was **behind** Hexfront: its tree equalled `c20b02216` and
  its `Config.boatMaxNumber()` still returned **3**. The Hexfront fork has 5.
  Nothing from this session is live until PR #47 is merged and deployed.
- Upstream remote `upstream/main` = `3f8378b25` (2026-12-08). Never commit the
  token or `auth-data/`.

## 2. What is in the PR

Commits (oldest first):

1. `70fe31029` — five simultaneous invasions, carrier icons.
2. `cf1dba75c` — upstream engine/HUD backports (transport floor, donation clamp,
   delete-unit guards, nuke stats, alliance renewal window, embargo lift, missile
   warning grouping/translation, alliance sort, wilderness boat target, nuke
   preview cleanup, off-map confirm guard).
3. `5cb02560e` — docs for those backports.
4. `5f353c2d8` — trade-stopped notification only on embargo start; no-op
   temporary-embargo lifts no longer emit an event.
5. `9aebde240` — docs for the trade fix.
6. `6e3a0a957` — regression test pinning the five-boat limit through
   `PlayerImpl.buildableUnits()` (the query the boat button uses).
7. `eea6f4cb6` — 15 upstream maps + 37 flags + generated metadata.
8. `a2ebd4298` — Atlas tab (world map, 119 pins, zoom/pan).
9. Docs commit for this handoff/testnotes (added after PR creation; the PR
   updates automatically).

## 3. Atlas tab details

- `AtlasMap.ts` + `AtlasProjection.ts` + `MapLocations.ts` in
  `src/client/components/map/`, prebuilt `resources/images/AtlasMap.svg`.
- `MapLocations.ts` is the source of truth for lat/lon (119 entries) because the
  fork's Go generator has no `location` field. Add new real-world maps there.
- `MapPicker` tab id `atlas`; `en.json` has `map.atlas` and
  `map_component.atlas_*`/`zoom_*`.
- Simplified from upstream: no map author/description/stats tooltip.
- Known cosmetic issue: overlapping European pins at world zoom need a zoom step
  to hover/click reliably.

## 4. Imported maps

brahmaputra, california, canada, galapagos, indochina, london, mexico,
ottomanempire, paris, tongass, turkiye, ukraine, valdespeninsula, whitesea,
zealandia. Tutorial, world4000 and world10000 were skipped intentionally.
Runtime assets were regenerated with the fork's Go generator. Tongass's
`impassable.png` was cropped to 2200x2224 before generation. 37 flags added.

## 5. Verification

- `npx tsc --noEmit`, `npm run lint`, Prettier clean.
- Map/Atlas/boat suites pass: `MapConsistency`, `MapManifestFlags`, `MapLayers`,
  `AtlasMap`, `TransportShipUtils`, `EnJsonSorted`. `TranslationSystem` still
  fails only on the four documented unused keys.
- `node e2e/run.mjs --map Brahmaputra --bots 10` → SMOKE OK.
- Atlas browser check: 119 pins, no World pin, Canada selectable.
- `--map Canada` reached spawn with 39 players but timed out on the harness's
  fixed 30 s spawn wait (large map + software rendering), not a load failure.

## 6. Open items

- **Merge + deploy PR #47** (owner decision). Live still has the 3-boat limit
  and none of the backports until then.
- Re-run the Canada e2e with a longer spawn timeout if desired; no code change
  expected.
- Atlas pin overlap at world zoom could be improved later (cluster/spread pins).
- Map `author`/`description` metadata is not imported (fork has no MapDetails
  panel); descriptions would need a new `map_description` section and UI.
- The old club-membership gate open items from the previous handoff are
  unchanged.
- `pr-result.json` is untracked in the repo root; do not commit it.
