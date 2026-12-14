# Handoff — warship/trade tuning, fleet cap, Hangar Ship, naval escorts (2026-12-14)

> Future sessions: this file holds the current handoff. Overwrite it rather than
> appending; keep only the latest handoff. Write one only when the session leaves
> open items or partially verified work.

## 1. Where things are

- Repo `C:\Users\ai51940\OpenFrontIO`, local branch `defense-post-priority`.
- Feature tip `b0fd970ed`; the handoff/performance-report commit `c9fb1d82f`
  plus the final handoff-record commit are directly on top of it (branch HEAD).
- Push target `origin` = `hexfront-dev/NorraRealFront-Remus-`, branch `main`.
  This session **pushed** `d260100ec..c9fb1d82f` (plus the follow-up handoff
  commit). `origin/main` was `c7fcbcfa9` when the work began.
- Backup: branch `overnight-backup` points at the complete pre-split snapshot
  (`3bdcdb26e`, temporary commit). It contains every file including the internal
  notes; keep it locally until the split commits have been deployed and verified.
- `NIGHT-SPEC.md` and `NIGHT-PERF-REPORT.md` are internal orchestration notes,
  not product docs. Do not commit them; delete or ignore them. The public copy
  of the audit is `docs/OvernightPerfReport.md`.
- `pr-result.json` is untracked in the repo root; do not commit it.
- Never commit a token or `auth-data/`.

## 2. This session's feature commits

1. `168a46cf0` — Revert warship shell speed to 3 tiles/tick
2. `d0adfed8b` — Halve warship shell damage only
3. `c471ce512` — Make trade ships 50% faster
4. `3cb869de4` — Raise fleet cap to 30 with priority truncation
5. `ea89eae13` — Add Hangar Ship with fleet healing
6. `b0fd970ed` — Let fleets escort naval invasions

The last commit adds this handoff and `docs/OvernightPerfReport.md`.

Behaviour summary:

- Warship shells travel 3 tiles/tick again. Only shells fired by a Warship deal
  50% damage; Defence Post shells keep full damage.
- Trade ships move 3 tiles every 2 ticks (1.5 tiles/tick), including saved games
  and client replay.
- Fleet cap is 30. Oversized selections keep Hangar > SAM > missile > warship,
  with ascending unit id as the deterministic tie-break, instead of failing.
- New Hangar Ship: port-built support ship, flat 3,000,000 gold for a new ship
  or each level, 1000 HP, levels 1-4, no guns. Heals up to `level` friendly ships
  at 5 HP/tick within docking range. Damaged fleet members are detached lowest HP
  first, path to the Hangar, rejoin when full, and the remaining fleet re-packs.
  The Hangar takes the centre formation slot. Hotkey CapsLock+4; nukes moved to
  CapsLock+5/6/7. Atlas column 14, sprite and HUD icon included.
- Both naval-invasion transport types now offer a fleet submenu ("No fleet" or an
  owned fleet). The escort re-forms tight around the transport every move until
  the transport lands or dies, then stays put. Foreign, unknown, or wrong-water
  fleets are ignored and the invasion proceeds normally.
- Every buildable ship (Warship, Missile Carrier, AAC Carrier, Hangar Ship) now
  shows the red ghost placement crosshair; MIRV keeps its existing marker
  (`a76b6def4`).

## 3. Verification

- `npx tsc --noEmit` — clean.
- `npm run lint` — clean (oxlint + eslint).
- `npx vitest run tests/core --run` — 504 passed, 1 accepted failure:
  `SAMLauncherExecution` dynamic-range (pre-existing environment-only).
- `npx vitest run tests/zbin tests/client/graphics/RadialMenuElements.test.ts tests/client/controllers --run`
  — 235 passed.
- `npx vitest run tests/Warship.test.ts tests/Attack.test.ts tests/ShellRandom.test.ts --run`
  — 69 passed.
- Focused feature tests cover shell speed 3, warship damage vs defence post,
  trade 3 steps/2 ticks and motion-plan replay, 31→30 fleet truncation and
  priority, Hangar heal/level/centre/checkpoint, and escort follow/validation.
- Known accepted environment-only / pre-existing failures, not caused by these
  changes: `SAMLauncherExecution` dynamic range, `InputHandler`/`UserSettings`
  localStorage, `LiveTradeRevenue`, `DeleteUnitExecution`, and the documented
  three server golden failures.

## 4. Open items

- **Deploy**: merge/fast-forward `hexfront-dev/NorraRealFront-Remus-:main` into
  `NorrasOFF/NorraRealFront:main` and deploy. Nothing from this session is live.
- **Visual review**: check the Hangar HUD/build-menu icon and the escort fleet
  following a transport in a live or long e2e game. Logic and rendering plumbing
  are covered by tests, but the final art placement has not been eyeballed.
- **Fly.io**: follow `docs/OvernightPerfReport.md`. The server relays and stores
  turns rather than simulating, so late-game lag is a client/core problem, not a
  CPU-upgrade problem. Raise RAM to 2 GB as the practical minimum (512 MB is
  risky for checkpoint decode and multiple lobbies); keep `NUM_WORKERS=1` on
  2 GB and prefer vertical scaling.
- Older open items from previous handoffs (club-membership gate, map
  author/description metadata) are unchanged.
