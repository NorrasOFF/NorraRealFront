# Handoff — upstream backport batch (2026-12-09)

> Future sessions: this file holds the current handoff. Overwrite it rather than
> appending; keep only the latest handoff. Write one only when the session leaves
> open items or partially verified work.

Companion notes: `testnotes.md` §"Upstream backports (engine fixes + HUD
improvements, cf1dba75c)".

## 1. Where things are

- Repo `C:\Users\ai51940\OpenFrontIO`, local branch `defense-post-priority`.
- Push target `origin` = `hexfront-dev/NorraRealFront-Remus-`, branch `main`.
  This session pushed `cf1dba75c` with
  `git push <credential-url> HEAD:main`; local `HEAD` and `origin/main` match.
- `H:\Documents\Hexfront-token.txt` is **valid again** (authenticates as
  `hexfront-dev`). The previous handoff's "expired" note is stale. Never commit
  the token or `auth-data/`.
- Upstream remote `upstream/main` is `3f8378b25` (2026-12-08), 894 commits ahead
  of the fork's base `edb14a5fd`.

## 2. What landed (cf1dba75c)

Six engine fixes and five HUD fixes/features, hand-ported from upstream (the
upstream `src/core` -> `packages/*` split makes cherry-picks awkward; map
`packages/engine/src/execution/X` -> `src/core/execution/X`).

- Transport boat troops are floored and empty/sub-unit launches rejected.
- Donation relation is computed from the actually transferred balance.
- Deleting a unit is restricted to structures and stops if the unit was
  captured or is already marked.
- Nuke launch stats are recorded on unowned tiles too.
- Alliance extensions only work inside the renewal prompt window.
- Every alliance acceptance (including nations/tribes) lifts attack embargoes;
  manual embargoes stay.
- Trade-stopped notifications now fire only when an embargo starts, not when it
  is lifted; a no-op temporary-embargo lift no longer emits an event
  (follow-up `5f353c2d8`).
- Inbound missile/naval warnings are translated and missile warnings are
  grouped per sender + bomb type with a count.
- Player-panel alliances sort by soonest expiry.
- Wilderness is shown as the boat target.
- Nuke preview clears when the last silo is lost (not when a player never had
  one); off-map build confirmations are ignored.

## 3. Verification

- `npx tsc --noEmit`, `npm run lint`, Prettier clean.
- `tests/core` + `Attack` + `Warship` + `nukes` + alliance/donation:
  584 passed, only the documented pre-existing `SAMLauncherExecution`
  dynamic-range failure.
- Targeted client suites pass (`BuildPreviewController`, `PlayerPanel`
  countdown, alliance sort, `EventsDisplay` incoming).
- `tests/DeleteUnitExecution.test.ts` fails in `beforeEach` ("Player has no
  tiles") on this machine; pre-existing and documented in `testnotes.md`. The
  new cases are in place for CI.
- `node e2e/run.mjs --map Benelux --bots 10` -> SMOKE OK.
- **Not visually inspected live:** the alliance sort and grouped missile
  warnings (covered by unit tests only).

## 4. What upstream still has that the fork does not

Deliberately not portable (fork removed these surfaces): store/ads/Steam/Apple/
mobile apps, player cards/cosmetics, public-lobby and ranked queue systems,
clan map, scenario editor and published scenarios, Crowd Control, Poki/CrazyGames
wrappers, multi-server routing, Faro telemetry, the `src/core` package split.

Good next candidates, roughly easiest first:

1. Finish `2ba4700f1`: allow dead players/spectators to open build hotkeys and
   preview SAM/nuke ranges (`InputHandler.canUseBuildKeybinds`, spectator-safe
   ghost resolution in `BuildPreviewController`). The `hadSilo`/`wasAlive`
   half is already in.
2. `48d528a62` build-multiplier-cycle setting, plus `ced7b1884` (the fork only
   jumps 1 -> 5 today, upstream cycles 5/10/.../50 and has a toggle).
3. `420f27a33` Snap Build Preview setting — depends on the v35 "preview snaps to
   the legal build tile" behaviour, which the fork does not have yet.
4. `5b75bd3ad` nuke range circle colours (yellow = breaks alliance, flashing
   red = traitor).
5. New upstream maps (18): brahmaputra, california, canada, galapagos, indochina,
   london, mexico, ottomanempire, paris, tongass, turkiye, ukraine,
   valdespeninsula, whitesea, world10000, world4000, zealandia, tutorial. Copy
   `resources/maps/<name>/*`, `map-generator/assets/maps/<name>/*`, the
   `Maps.gen.ts` entry, `map.<name>` in `en.json`, and any missing flags; then
   run `MapConsistency`/`MapManifestFlags`/`MapLayers`.
6. Larger: replay viewer + "continue from replay" (`602fd0fcb`, `482f2b788`),
   singleplayer save/load (`503b46c4c`; the fork has its own save/resume),
   nation AI rebalances (`7daa92df6`, `fac309acc`, `394311509`) and tick
   performance work (`d1f236242`, `e07895093`); all need care because the fork's
   nation/defense-post code diverged.

## 5. Open items and caveats

- The club-membership gate from the previous handoff is unchanged; its open
  items (no email binding, reset bypass) are still open.
- `pr-result.json` remains untracked in the repo root; do not commit it.
- `TranslationSystem` continues to fail only on the four documented unused keys;
  `EnJsonSorted` passes.
- The browser smoke test drives singleplayer only; a two-browser check of the
  grouped missile warnings and alliance ordering would close the visual gap.
