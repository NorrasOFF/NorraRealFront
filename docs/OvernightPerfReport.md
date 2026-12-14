# NIGHT-PERF-REPORT — long-game / many-entity performance audit

Date: 2026-12-14
Repo: `C:\Users\ai51940\OpenFrontIO` (snapshot of working tree at commit `d260100ec`, plus the
in-progress feature edits visible in `git status`; no files were modified by this audit).
Harnesses used: `tests/perf/fullgame/QuickBench.ts`, `tests/perf/fullgame/FullGamePerf.ts`,
`tests/perf/entity/EntityStressPerf.ts`, plus the existing CPU/profiling helpers.
Measurements are from this Windows development machine, headless Node, no rendering. They are
useful for relative hot spots, not as absolute Fly.io numbers. Every estimate is labelled
**estimate**.

---

## Executive summary

- The server does **not** simulate the game. `src/server/GameServer.ts` only relays/stores turns
  and checkpoints (see also `docs/SaveResumeLongGames.md` §2.1: “The server never simulates”).
  A several-thousand-entity game therefore adds almost no CPU load to Fly; the simulation cost is
  paid by each player's browser worker.
- **Do not buy a big Fly CPU expecting faster late-game ticks.** If the symptom is low tick rate,
  FPS, or input lag while the local game is running, the fix is client/core optimisation (below),
  not a machine upgrade.
- The current Fly machine is **1 shared CPU / 512 MB** (`fly.toml:43-46`). That is under-provisioned
  in **RAM and stability**, not in CPU, for long private games, checkpoint decode, and more than
  one concurrent lobby. Treat **2 GB** as the practical minimum and keep `NUM_WORKERS=1` unless
  you also raise RAM.
- Measured hot spots in the headless harnesses:
  - Territory/attack work dominates a large-player game even with almost no units:
    `TileSet.add` 8.3%, `ownerID` 5.8%, `isLand` 4.7%, `PlayerImpl.toUpdate`+`toFullUpdate` ≈ 6%
    in a 300-bot World profile (only 81 units).
  - Entity-heavy train/attack scenario: 1,816 units → **0.83 ms/tick mean, 2.82 ms p99**;
    with 1,907 units but twice the live train traffic → **1.95 ms mean, 7.01 ms p99** (single runs).
  - CPU profile of the entity scenario: `UnitGrid.highestLevelNearby` 10.8%,
    `UnitImpl.delete` 6.0%, pathfinding heap 4.6%, `executeNextTick` 4.0%,
    `AttackExecution.refreshDefenseTiers` 2.7%, `PlayerImpl.units` 2.5%.
  - World checkpoint with 1,325 units: capture **12.8 ms**, plain encode **299 ms / 11.0 MB**,
    gzip wire **178 ms / 0.93 MB**. This happens on demand (Save button), not every tick, but it is
    a large transient allocation and a visible hitch on the client worker.
- Highest-value safe work for your stated scenario (15 players, 30-ship fleets, thousands of
  entities): allocation-free/owner-filtered `UnitGrid` queries, avoiding the per-call array copies
  in `PlayerImpl.units(type)`, cheap defense-post versioning, and making Hangar healing O(fleet)
  with re-formation only on state changes. Details and expected benefits below.

---

## (a) Measured / estimated hot spots

### Measurements actually run

| Scenario (headless) | Units | mean ms/tick | p95 | p99 | Notes |
|---|---:|---:|---:|---:|---|
| `EntityStressPerf`, big_plains, 600 ticks, 320 posts, 120 trains | 1,816 | 0.83 | 1.52 | 2.82 | single run; max 12.7 ms; checkpoint below |
| `EntityStressPerf`, big_plains, 300 ticks, 400 trains | 1,907 | 1.95 | 3.30 | 7.01 | 201 live trains (≈2× train traffic); single run |
| `EntityStressPerf`, World, 250 ticks, 320 posts, 120 trains | 1,325 | 0.93 | 1.80 | 2.78 | single run; World checkpoint below |
| `QuickBench` World, 900 ticks, 300 bots | 81 | 5.18 | 9.32 | 13.10 | profiling off; total 4.66 s; hash `-805244752` |
| `FullGamePerf` World, 900 ticks, 300 bots | 81 | 8.18 | 14.1 | 19.2 | same scenario with `--footprint` (forced GC at windows; separate invocation, so slower/noisier than QuickBench); RSS 230 MB, live heap 26 MB, ArrayBuffers 44 MB |
| `FullGamePerf` World, 2000 ticks, 15 bots, nations disabled | 0 | 0.44 | 0.92 | 1.91 | baseline player/territory loop only |

The 300-bot World run has 174 players but almost no units. It is a good model of a late-game map
with large territories: CPU is dominated by territory/border maintenance and per-player updates,
not by entity count. Conversely, the 400-train entity run shows what “thousands of units” does when
many of them move every tick.

### CPU profiles

`EntityStressPerf --cpu-profile`, 500 ticks (train/attack scenario, 1.8k units):

| self % | function | file |
|---:|---|---|
| 10.8 | `highestLevelNearby` | `src/core/game/UnitGrid.ts:281` |
| 6.0 | `UnitImpl.delete` | `src/core/game/UnitImpl.ts:519` |
| 4.6 | `PriorityQueue.push` | `src/core/pathfinding/algorithms/PriorityQueue.ts` |
| 4.0 | `GameImpl.executeNextTick` | `src/core/game/GameImpl.ts:560` |
| 2.7 | `AttackExecution.refreshDefenseTiers` | `src/core/execution/AttackExecution.ts:240` |
| 2.5 | `PlayerImpl.units` | `src/core/game/PlayerImpl.ts:607` |
| 2.3 | anonymous GameImpl | `src/core/game/GameImpl.ts` |
| 2.2 | `TrainExecution.tick` | `src/core/execution/TrainExecution.ts:167` |
| 2.1 | `PlayerImpl.unitCount` | `src/core/game/PlayerImpl.ts:684` |
| 1.9 | `AStar` | `src/core/pathfinding/algorithms/AStar.ts` |
| 1.6 | `AttackExecution.defenseLevelAt` | `src/core/execution/AttackExecution.ts:190` |

`FullGamePerf` World, 900 ticks, 300 bots, CPU profile (profiling inflates wall time):

| self % | function | file |
|---:|---|---|
| 8.3 | `TileSet.add` | `src/core/game/TileSet.ts` |
| 5.8 | `GameMap.ownerID` | `src/core/game/GameMap.ts` |
| 4.7 | `GameMap.isLand` | `src/core/game/GameMap.ts` |
| 4.3 | anonymous | `src/core/game/GameImpl.ts` |
| 3.9 | `PlayerImpl.toUpdate` | `src/core/game/PlayerImpl.ts:312` |
| 3.6 | `AttackExecution.tick` | `src/core/execution/AttackExecution.ts` |
| 3.0 | `TileSet.delete` | `src/core/game/TileSet.ts` |
| 2.3 | `PlayerImpl.toFullUpdate` | `src/core/game/PlayerImpl.ts:443` |
| 1.9 | `PlayerImpl.units` | `src/core/game/PlayerImpl.ts:607` |
| 1.9 | anonymous | `src/core/execution/PlayerExecution.ts` |
| 1.6 | `FlatBinaryHeap.siftDown` | `src/core/execution/utils/FlatBinaryHeap.ts` |

### Estimated costs that the harnesses do not isolate

These are scale estimates for a 15-player, 3,000-unit late game, based on the code paths; they are
not measured:

- **Warship target scans (high).** Every non-fleet and fleet warship calls
  `WarshipExecution.findBestTarget()` → `Game.nearbyUnits()` every tick
  (`WarshipExecution.ts:382-470`, `GameImpl.nearbyUnits` → `UnitGrid.nearbyUnits`,
  `UnitGrid.ts:135-202`). Each query allocates one `{unit, distSquared}` object per candidate and
  sorts the result (`sortNearby`, `UnitGrid.ts:211`). In a tight 30-ship fleet all candidates are
  in one 100-tile grid cell. 15 fleets × up to 30 warships × ~30 candidates ≈ 13k objects/tick
  (≈130k objects/s at 10 ticks/s) even before enemy ships are included; loose formations spread
  across several cells and make it worse. **Estimate: 1-3 ms/tick** in a fleet-heavy late game on
  a desktop CPU, proportionally more in a browser worker.
- **`PlayerImpl.units(type)` copies (medium).** The memo-hit path still returns
  `memo.list.slice()` (`PlayerImpl.ts:639-651`), so every `owner.units(Port)` in
  `WarshipExecution.healWarship` (`WarshipExecution.ts:252-283`) allocates. 450 ships/tick =
  450+ array copies/tick, and `computeDefensePostSignature` also copies and sorts the defender's
  posts every attack tick (`AttackExecution.ts:221-234`). **Estimate: 0.3-1 ms/tick** in the
  fleet/attack-heavy case.
- **Defense-post tier refresh (medium).** `refreshDefenseTiers` rebuilds a string signature over
  every defender post each attack tick, then `toConquer.retier()` calls `defenseLevelAt()` for the
  frontier when the signature changes (`AttackExecution.ts:190-250`). `highestLevelNearby` is
  already 10.8% of the entity profile. A version counter plus an integer/coverage cache would
  remove the string/sort work; a tile-level coverage cache would remove most spatial queries.
  **Estimate: 2-8% of attack CPU**, more when posts are built/upgraded continuously.
- **Train traffic (high if players spam rail).** 400 target trains produced 1,907 units and
  1.95 ms/tick mean; trains are ~60% of execution time in the entity harness. If your game has
  hundreds of live trains, this dominates. It is gameplay-driven; the safe fixes are allocation
  reductions in `TrainExecution`/`TrainStation`, not changing train counts.
- **Trade ships (medium).** Spawn equilibrium is around 400 trade ships
  (`Config.tradeShipSpawnRate`, `Config.ts:547-560`). Each `TradeShipExecution.tick` calls
  `applyTolls` every tick (`TradeShipExecution.ts:286,354`), which runs a `nearbyUnits` query and
  allocates a result array per ship. With no tollhouses in the game this is pure waste. A global
  `unitCount(UnitType.Tollhouse) === 0` guard is exact and free. `projectedArrivalValue` also runs
  a one-shot `findPath(curTile, dst)` whenever a toll is actually collected
  (`TradeShipExecution.ts:405-410`); rare but a potential A* hitch.
- **SAM-defence ships (medium, easy win).** `MissileDefenseShipExecution` scans MIRV warheads and
  runs `SAMTargetingSystem.getValidTargets()` every tick while off cooldown
  (`MissileDefenseShipExecution.ts:155-189`). Unlike `SAMLauncherExecution`
  (`SAMLauncherExecution.ts:431-444`), it has **no “no nukes in flight” fast path**. Mirroring
  that memoised `mg.unitCount(...) === 0` guard avoids a grid query and allocations for every SAM
  ship every peaceful tick. **Estimate: 1-3%** of a late-game tick with many SAM ships; zero when
  nukes exist (behaviour-neutral).
- **Hangar healing (high risk when implemented).** The planned Hangar is not in this tree yet.
  The safe design is O(fleet) per hangar tick: scan only the hangar's `fleetId` members (≤30),
  keep a small lowest-HP selection for `level` heal slots, and move only healers. Do **not** call
  `assignFleetFormation` every tick: its `findWaterTile` ring search can probe up to ~1,600 tiles
  per ship (`FleetFormation.ts:98-125`), so 30 ships × 15 hangars × 1,600 ≈ 720k tile checks/tick
  — tens of ms. Re-form only when a healer leaves/returns; prefer a `repackFleetFormation` that
  permutes the existing known-water `formationBaseTile` values (O(30)) over a fresh ring search.
- **Player updates / cluster recalculation (low for 15 players, high for many nations).**
  `GameImpl.executeNextTick` calls `player.toUpdate()` for every player every tick
  (`GameImpl.ts:590-596`). With 15 players this is negligible; with 174 players it is ~6% of the
  profile. `PlayerExecution.calculateClusters` flood-fills all border tiles every ~20 ticks
  (`PlayerExecution.ts:142-155,429-540`); with 15 large empires this produces periodic p95 spikes
  but is territory-bound, not entity-bound. Avoid “fixing” it by changing the cadence (that is a
  gameplay/behaviour change).
- **Checkpoint / autosave (medium, on demand).** In this fork checkpoints are captured when the
  user saves, not on a timer (`ClientGameRunner.ts:1110-1119`, `Worker.worker.ts:157-202`;
  local saves persist turn deltas every 25 turns). Measured World: 12.8 ms capture, 299 ms plain
  encode, 178 ms gzip wire, 11.0 MB plain / 0.93 MB wire with 1,325 units. With 3k units expect
  roughly linear growth in the unit part: **estimate 20-50 ms capture and 0.2-1.5 MB wire**
  (map size dominates plain size). The gzip/encode runs in the client worker, so it does not
  freeze the UI, but it is a large transient heap allocation (see memory).
- **Memory.** Headless World, 300 bots: 26 MB live JS heap + 44 MB ArrayBuffers, RSS 230 MB
  after forced GC. The client worker per player holds a similar map/pathfinder footprint (the
  water path memo alone is budgeted at 24 MB per game, `PathFinder.ts:83-95`). On the server the
  long-lived costs are the turn log (`GameServer.ts:225,2614`, all turns for the game; estimate
  **20-100 MB per 100k-turn game** depending on intent density) and one retained checkpoint string
  per game (`GameServer.ts:282`; measured 0.93 MB gzip on World). The current 512 MB machine has
  little headroom for Node + nginx + several games + a checkpoint decode.

---

## (b) Safe optimisation candidates

Ordered by expected value for your scenario. “Safe” means no simulation-state change; validate
with the state hash (`npm run perf:quick -- --compare`) and the entity checkpoint hash.

| # | Candidate | Files | Change | Expected benefit (estimate) | Risk |
|---|---|---|---|---|---|
| 1 | Allocation-free, owner-filtered spatial queries | `UnitGrid.ts:135-220`, `WarshipExecution.ts:382-470`, `MissileDefenseShipExecution.ts:162`, `SAMLauncherExecution.ts:260` | Add `forEachNearbyUnit`/`nearestNearbyUnit` that visits candidates without allocating `{unit, distSquared}` and without sorting; let callers filter owner/type first. Keep `sortNearby` only where deterministic order is required. | Removes ~10-20k objects/tick and an O(k log k) sort in a 450-ship fleet scenario; **1-3 ms/tick** | Low. Preserve exact tie-break `(dist,id)` where callers depend on it. |
| 2 | Avoid `PlayerImpl.units(type)` copies on hot read paths | `PlayerImpl.ts:607-664` loop sites | Add an internal readonly `unitsRef(type)` (memo array, no `.slice()`) for `healWarship`, `shouldStartRepairRetreat`, `findNearestPort`, `computeDefensePostSignature`, etc.; keep public `units()` copying. | 450+ array copies/tick removed; **0.3-1 ms/tick** | Low if callers never mutate/sort the returned array. |
| 3 | Integer defense-post version / coverage | `AttackExecution.ts:190-250`, `PlayerImpl.ts`, `UnitImpl.ts` | Bump a per-player post version on build/upgrade/construction change/delete/capture; compare the integer instead of rebuilding a string; drop the redundant sort. Optionally cache tile→level until the version changes (cap the cache). | Removes string/sort work every attack tick; **2-8% of attack CPU**; more with a coverage cache | Medium, behaviour must match active/under-construction/owner/level/distance exactly. |
| 4 | SAM-defence no-nuke fast path | `MissileDefenseShipExecution.ts:155-189`; precedent `SAMLauncherExecution.ts:431-444` | Return early when `mg.unitCount(AtomBomb/HydrogenBomb/MIRVWarhead)` are all 0; skip the MIRV grid query and targeting system. | **1-3%** of late-game tick with many SAM ships; no cost when nukes exist | Very low. Exact: no nukes means no valid target. |
| 5 | Trade-ship no-tollhouse guard | `TradeShipExecution.ts:286,354-362` | If `mg.unitCount(UnitType.Tollhouse) === 0`, skip `applyTolls` entirely. | Removes one grid query + array per trade ship per tick (≈400/tick) while peace | Very low. Exact. |
| 6 | Hangar / fleet re-formation discipline | `FleetFormation.ts:98-125,239-350`; future Hangar execution | Hangar tick scans only `fleetId` members (≤30); no `nearbyUnits`, no `WarShips.types` global scan. Re-form only on membership/healer-state changes; add `repackFleetFormation` that permutes existing water `formationBaseTile`s. | Avoids a potential **10s of ms/tick** worst case; Hangar steady-state becomes O(level×30) | Medium; must keep formation/hash deterministic and checkpoint fields. |
| 7 | Structure index for `PlayerExecution` | `PlayerExecution.ts:66-99`; `PlayerImpl.ts` | Maintain a per-player structure list (or per-type lists) updated on add/delete/capture instead of walking every owned unit every tick. | **0.2-0.5 ms/tick** with 3k+ units across 15 players | Low-medium; keep deletion/capture order semantics. |
| 8 | Compact movement updates for fleet ships | `UnitImpl.ts:322-362`, `GameView.ts:502-539`, `GameUpdates.ts` | Add a move-only update (`{type,id,pos,lastPos}`) or packed movement records for warships; stop re-sending the full 30-field `UnitUpdate` plus a spread `warshipState` on every tile move. | Client worker→main clone and main-thread handler savings; **estimate 0.5-2 ms/tick** with hundreds of moving ships; reduces GC | Medium; the view must preserve unchanged state fields and motion-plan bookkeeping. |
| 9 | Port trade-destination cache | `PortExecution.ts:153-209` | Cache eligible foreign/own ports per water component; invalidate on port build/delete and trade/embargo relation changes. | Avoids `flatMap`/sort/expanded arrays on every spawn attempt (every 10 ticks per port); **0.1-0.5 ms/tick** at 100+ ports | Medium; keep probabilistic weighting/order deterministic. |
| 10 | Checkpoint capture trimming | `GameImpl.ts:1568-1623`, per-execution `checkpoint()` | Skip inactive/captured executions (already), avoid copying immutable paths/`usedTiles`; reuse arrays where safe; project size before plain encode (already done for wire). | Cuts the Save hitch; **estimate 20-40%** of capture+encode for train-heavy games | Low if serialization format unchanged and restore tested. |

Notes:

- `UnitGrid.nearbyUnits` is also used by client hover/build previews (`GameView.ts:1067-1108`);
  the allocation-free variant benefits the main thread too.
- `PlayerImpl.units(type)` already memoises the scan, so the remaining cost is the defensive copy,
  not the scan. Do not remove the copy from the public API without auditing all callers.
- `GameImpl.unitCount(type)` is already memoised and allocation-free on a hit
  (`GameImpl.ts:416-427`), which is why the SAM fast path is cheap.
- The new `MAX_FLEET_SIZE = 30` (`Game.ts:270`) increases the worst-case warship scan set by
  ~44% versus 25; candidate 1 is the right mitigation, not lowering the cap.
- The in-progress trade-ship speed change (`TradeShipExecution.ts`, 3 steps per 2 ticks) adds no
  per-tick cost; it already records a fractional `speed` motion plan. Keep it to one path record
  per destination, not one per step.

Suggested validation for any of the above:

```powershell
npm run perf:quick -- --runs 3 --save tests/perf/output/baseline.json
# apply one candidate
npm run perf:quick -- --runs 3 --compare tests/perf/output/baseline.json   # hash must match
npm run perf:entities -- --ticks 600 --profile                            # same checkpoint hash
npx vitest run tests/core tests/Attack.test.ts tests/PlayerUpdateDiff.test.ts --run
```

---

## (c) Fly.io recommendation

### What actually runs on Fly

From `docs/SaveResumeLongGames.md` §2.1 and `GameServer.ts` (no `GameRunner`/`GameImpl` import),
the server is a relay and save store: it accepts intents, commits turns (10/s), fans them out to
clients, stores the turn log, and accepts/decompresses a client-produced checkpoint. The
simulation runs in every client's web worker. Therefore:

- Thousands of entities do **not** increase Fly CPU proportionally.
- A long 15-player game increases Fly **memory** (turn log + checkpoint string) and **network**
  slightly, not tick CPU.
- If the server is healthy and players still lag, the bottleneck is a client browser (or a slow
  host), not the Fly machine.

### Sizing

Current: `shared-cpu-1x`, 512 MB, `ams` (`fly.toml:43-46`). Fly prices below are approximate
monthly prices from Fly's public pricing page (Dec 2026).

| Need | Machine | RAM | Approx. $/mo | Why |
|---|---|---:|---:|---|
| One 15-player game, tight budget | `shared-cpu-1x` | 2 GB | ≈12.70 | CPU is sufficient for relay; 2 GB removes the OOM/decode headroom risk |
| One/few long games, stable event loop | `performance-1x` | 2 GB | ≈33 | Dedicated CPU avoids shared-CPU noisy-neighbour stalls and health-check restarts |
| Several concurrent 15-player games / tournaments | `performance-2x` | 4 GB | ≈66 | Headroom for turn logs, checkpoint decodes, and 2 workers if needed |
| Absolute minimum | `shared-cpu-1x` | 1 GB | ≈6.70 | Only if you accept one game at a time and monitor memory closely |

`shared-cpu-2x` with 2 GB (≈$13.39) is a reasonable middle ground: more burst CPU than 1× while
keeping the RAM that actually matters. Do **not** run 512 MB for long private games if you care
about resumability; a checkpoint decode plus turn history can push a shared 512 MB container into
the OOM killer.

### Region

- Keep `ams` if most players are in Europe. Choose the region closest to the **player group**,
  not to you: `fra`/`ams` (EU), `iad`/`ord` (US East/Central), `sjc` (US West), `sin`/`syd`
  (APAC).
- A single region adds RTT to distant players. Because all clients simulate locally, this affects
  **command responsiveness**, not simulation speed. For a truly transatlantic/global group,
  choose a central region and accept it, or run separate regional deployments (separate app +
  region-local volume); moving one machine's volume across regions is not a live operation.
- `primary_region` is part of the machine/volume placement; changing it means creating the new
  machine/volume in the target region.

### Autoscaling / availability

- Set `min_machines_running = 1` and `auto_stop_machines = 'off'` (or keep `'stop'` with a
  minimum of 1) for a game service. `min_machines_running = 0` gives cold starts and can make a
  scheduled 15-player lobby wait on machine boot.
- **Do not horizontally autoscale game traffic.** A game's turns, WebSocket clients, and
  `SAVE_DIR` volume are machine-local (`GameServer.ts:225`, `SaveStore.ts`); a new machine starts
  empty and would split/strand games. Scale **vertically** (more RAM/CPU on one machine).
- If you ever need multiple machines, route by game ID and give each machine its own volume, or
  move saves/history to shared object storage first. Fly's `fly-replay`/proxy can route, but the
  volume and in-memory game state are the blockers.
- Keep `NUM_WORKERS=1` on 2 GB. Each additional worker is another Node process with its own map
  caches; use 2 workers only on 4 GB and only when you have many concurrent lobbies.
- Keep the `/api/health` check. If you see machines restarting under load, inspect `fly logs` for
  OOM first, then move from shared to `performance-1x` before increasing CPU count.

Suggested `fly.toml` change (performance tier, 2 GB):

```toml
[http_service]
  min_machines_running = 1
  auto_stop_machines = 'off'
  auto_start_machines = true

[[vm]]
  cpu_kind = 'performance'
  cpus = 1
  memory_mb = 2048
```

Budget version: `cpu_kind = 'shared'`, `cpus = 1`, `memory_mb = 2048` (or
`cpu_kind = 'shared'`, `cpus = 2`, `memory_mb = 2048`). Apply a memory-only change immediately
with `fly machine update <machine-id> --vm-memory 2048` (or `fly scale memory 2048`) without
waiting for a full deploy; changing CPU kind/count is similarly possible with
`fly machine update ... --vm-size ...`.

### Decision rule

- **Lag in tick rate/FPS, server healthy** → do not upgrade Fly for CPU; profile and optimise the
  client/core (candidates 1-8), or reduce entity counts (trains/fleets) in the lobby settings.
- **OOM/restarts/502s during saves, or several concurrent games** → upgrade RAM to 2 GB (minimum)
  or 4 GB (recommended for multiple games). CPU tier is secondary.
- **Players far from `ams`** → move/duplicate the deployment to their region; this improves input
  responsiveness more than a CPU upgrade.

---

## Caveats

- All timings are single-run samples from a Windows dev machine unless a table says otherwise;
  run-to-run noise on this repo is documented at about ±5% (`testnotes.md`, core perf pass).
- The 300-bot World scenario has only 81 units, so it measures territory/player cost, not entity
  cost. The entity harness measures trains/attacks, not a 15-player mixed fleet. The fleet/SAM/
  trade estimates are derived from the code paths and candidate counts, and are labelled
  **estimate**.
- The working tree contains in-progress feature edits (fleet cap 30, trade speed, shell damage,
  etc.). Line numbers are from the tree at analysis time and may move when those commits land.
- No source, test, or asset files were modified by this audit; the only output is this report.
