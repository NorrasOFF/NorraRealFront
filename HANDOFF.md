# Handoff — tight/loose fleet formations (2026-12-13)

> Future sessions: this file holds the current handoff. Overwrite it rather than
> appending; keep only the latest handoff. Write one only when the session leaves
> open items or partially verified work.

Companion notes: `testnotes.md`, last section ("Fleet formations: tight
(default) and loose").

## 1. Where things are

- Repo `C:\Users\ai51940\OpenFrontIO`, local branch `defense-post-priority`.
- Push target `origin` = `hexfront-dev/NorraRealFront-Remus-`, branch `main`.
  `origin/main` = `c7fcbcfa9` (head of this session; local HEAD matches).
- `H:\Documents\Hexfront-token.txt` authenticates as `hexfront-dev` with push
  access but no PR API permission. `H:\Documents\norrasoff-token.txt` has the
  extra PR permission (per the previous handoff). Never commit a token or
  `auth-data/`.
- `norrasoff/main` = `3bce42d02` ("Merge pull request #47 from
  hexfront-dev/main") and is **4 commits behind** `origin/main`:
  `0729e7c92` (train gold), `99a0e4d8c` + `95ca2e687` (missile-defense ships),
  and this session's `c7fcbcfa9`.
- `pr-result.json` is untracked in the repo root; do not commit it.

## 2. What this session added

Per-fleet formation toggle in the fleet panel (second, attached row under each
fleet entry): **Tight** (default) = the old rigid 15-tile grid where every ship
sits exactly on its slot; **Loose** = 45-tile (3x) slots and ships wander up to
5 tiles around their ordinary slot.

- Core: `FleetFormation` type + optional `WarshipState.fleetFormation` /
  `formationBaseTile`; `assignFleetFormation(..., formation?)`;
  `fleetFormationStep` shared by the three ship executions;
  `pickLooseVeerTile`; `SetFleetFormationExecution`.
- Wire: `set_fleet_formation { fleetId, formation }`, appended last to
  `IntentSchema`/`Intent` (ordinals unchanged). `CHECKPOINT_VERSION` stays 5
  (fields ride inside the already-captured `WarshipState`).
- Client: `SendSetFleetFormationIntentEvent`; `FleetDisplay` reads the mode from
  the first unit's `warshipState()` and sends the intent on click.
- Tests: `tests/core/FleetFormationModes.test.ts`; both enum values added to
  `tests/zbin/wire.test.ts`.

## 3. Verification

- `npx tsc --noEmit`, `npm run lint`, Prettier clean.
- `tests/core` + `tests/zbin` + `tests/economy` + `tests/Warship.test.ts`: 676
  passed, only the documented pre-existing `SAMLauncherExecution` dynamic-range
  failure. `GameServerWire` still fails its documented pre-existing golden.
- `node e2e/run.mjs --map Benelux --bots 10` → SMOKE OK.
- Browser (headless Chrome): built a Port + 3 warships, Shift+drag box-select +
  Enter created fleet 1, panel showed `Formation Tight`; clicking flipped it to
  `Loose` (amber) with every unit's `fleetFormation` = `"loose"`, then back to
  tight. Screenshots `e2e/artifacts/fleet-tight.png` / `fleet-loose.png`.
- Not visually inspected: a loose fleet wandering over a long period (the veer
  bounds and checkpoint determinism are covered by unit tests only).

## 4. Open items

- **Deploy**: fast-forward/merge `hexfront-dev/NorraRealFront-Remus-:main`
  (`c7fcbcfa9`) into `NorrasOFF/NorraRealFront:main` (`3bce42d02`) and deploy.
  Live is missing this feature and the three commits before it.
- Optional: watch a loose fleet in a live/longer e2e run and tune
  `LOOSE_VEER_RADIUS` (5) / `LOOSE_VEER_CHANCE` (1-in-60 per move tick) if the
  wander looks too busy or too subtle.
- Older open items from the previous handoff (club-membership gate, map
  author/description metadata) are unchanged.
