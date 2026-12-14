import { FleetFormation, Game, Unit, UnitType } from "../game/Game";
import { TileRef } from "../game/GameMap";
import { WaterPathFinder } from "../pathfinding/PathFinder";
import { PathStatus } from "../pathfinding/types";
import { PseudoRandom } from "../PseudoRandom";

/** Tight (rigid) formation: the historical 15-tile slot spacing. */
const FORMATION_SPACING = 15;
/** Loose formation: triple the tight spacing, so ships spread out. */
export const LOOSE_FORMATION_SPACING = FORMATION_SPACING * 3;
/** How many tiles a loose ship may veer from its ordinary slot. */
export const LOOSE_VEER_RADIUS = 5;
/** 1-in-N chance per move tick to pick a new wander point at the slot. */
export const LOOSE_VEER_CHANCE = 60;

/** Slot spacing in tiles for a formation mode. */
export function formationSpacing(formation: FleetFormation): number {
  return formation === "loose" ? LOOSE_FORMATION_SPACING : FORMATION_SPACING;
}

/**
 * Priority of a ship inside a fleet; lower number = higher priority:
 *   0 Hangar (support ship)
 *   1 MissileDefenseShip (SAM)
 *   2 MissileShip
 *   3 Warship
 *
 * The same ordering is used for formation slots (highest priority nearest the
 * centre) and for trimming an over-sized fleet selection.
 */
export function fleetShipPriority(type: UnitType): number {
  if (type === UnitType.HangarShip) return 0;
  if (type === UnitType.MissileDefenseShip) return 1;
  if (type === UnitType.MissileShip) return 2;
  return 3;
}

/**
 * Fleet members that are not currently detached to heal at a Hangar. A ship
 * with `healingHangarId` set has left its formation slot and must not be
 * re-slotted until it has finished repairing.
 */
export function nonHealingFleetShips(ships: Unit[]): Unit[] {
  return ships.filter(
    (ship) => ship.warshipState().healingHangarId === undefined,
  );
}

/**
 * Trim a fleet selection to at most `max` ships. The highest-priority ship
 * types are kept first (Hangar > SAM > missile > warship); ties within one
 * priority are broken by ascending unit id, so the result is deterministic
 * regardless of the order ids arrived in. A selection at or under the cap is
 * returned unchanged.
 */
export function selectFleetMembers(ships: Unit[], max: number): Unit[] {
  if (ships.length <= max) return ships;
  return [...ships]
    .sort(
      (a, b) =>
        fleetShipPriority(a.type()) - fleetShipPriority(b.type()) ||
        a.id() - b.id(),
    )
    .slice(0, max);
}

/**
 * Ticks between movement steps for a ship. Warships move every tick; missile
 * ships move every 1.5 ticks (two steps every three ticks).
 */
export function shipMoveInterval(type: UnitType): number {
  if (type === UnitType.Warship) return 1;
  return 1.5;
}

/** A fleet takes the slowest member's rate. */
export function computeFleetMoveRate(ships: Unit[]): number {
  return Math.max(...ships.map((s) => shipMoveInterval(s.type())));
}

/**
 * Whether a ship that moves once every `ticksPerMove` ticks should step on
 * `ticks`. The rate may be fractional (missile ships use 1.5), so the modulo
 * used for integer rates does not work. Integer half-tick math instead: the
 * ship has completed `floor(ticks * 2 / rateX2)` steps by `ticks`, where
 * `rateX2 = ticksPerMove * 2` (1 tick -> 2, 1.5 ticks -> 3).
 */
export function shipShouldMove(ticksPerMove: number, ticks: number): boolean {
  if (ticksPerMove <= 1) return true;
  const rateX2 = Math.round(ticksPerMove * 2);
  const movesNow = Math.floor((ticks * 2) / rateX2);
  const movesBefore = Math.floor(((ticks - 1) * 2) / rateX2);
  return movesNow > movesBefore;
}

/**
 * Find the nearest unused water tile to (baseX, baseY) by searching
 * expanding Chebyshev rings. Avoids collapsing ships onto a single tile
 * when a formation slot lands on land near the shore.
 */
function findWaterTile(
  mg: Game,
  baseX: number,
  baseY: number,
  usedTiles: Set<TileRef>,
): TileRef | undefined {
  for (let r = 0; r < 20; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = baseX + dx;
        const y = baseY + dy;
        if (!mg.isValidCoord(x, y)) continue;
        const tile = mg.ref(x, y);
        if (mg.isWater(tile) && !usedTiles.has(tile)) {
          return tile;
        }
      }
    }
  }
  return undefined;
}

/**
 * Collect up to `count` distinct water tiles near `anchor` in deterministic
 * ring order (nearest first). When `component` is given, only tiles reachable
 * through that water component are returned, so a bulk spawn cannot place a
 * ship on the far side of a narrow isthmus.
 */
export function findWaterTilesNear(
  mg: Game,
  anchor: TileRef,
  component: number | null,
  count: number,
): TileRef[] {
  const result: TileRef[] = [];
  const seen = new Set<TileRef>();
  const anchorX = mg.x(anchor);
  const anchorY = mg.y(anchor);
  for (let r = 0; r < 20 && result.length < count; r++) {
    for (let dy = -r; dy <= r && result.length < count; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = anchorX + dx;
        const y = anchorY + dy;
        if (!mg.isValidCoord(x, y)) continue;
        const tile = mg.ref(x, y);
        if (!mg.isWater(tile) || seen.has(tile)) continue;
        if (component !== null && !mg.hasWaterComponent(tile, component)) {
          continue;
        }
        seen.add(tile);
        result.push(tile);
        if (result.length >= count) break;
      }
    }
  }
  return result;
}

/**
 * Spawn tile for the `index`-th ship of a bulk build. The port tile is land,
 * so spread the ships over the nearest distinct water tiles around it. Falls
 * back to the port tile when the surrounding water is too small.
 */
export function bulkShipSpawnTile(
  mg: Game,
  portTile: TileRef,
  patrolTile: TileRef,
  index: number,
): TileRef {
  const component = mg.getWaterComponent(patrolTile);
  const tiles = findWaterTilesNear(mg, portTile, component, index + 1);
  return tiles[index] ?? portTile;
}

/**
 * Seed for a ship's patrol PRNG. Ships built by one bulk gesture all initialise
 * on the same tick, so without an index offset they would generate identical
 * random patrol targets and travel in lockstep on the exact same tile. Index 0
 * keeps the historical seed, so single-ship spawns are unchanged.
 */
export function shipRandomSeed(tick: number, bulkSpawnIndex?: number): number {
  return tick + (bulkSpawnIndex ?? 0) * 1_000_003;
}

/**
 * Whether a ship is currently healing at a Hangar. Such a ship has left its
 * formation and must not be pulled back into one (including by an escorting
 * transport) until healing finishes.
 *
 * Read structurally so this compiles whether or not the parallel Hangar change
 * has added `healingHangarId` to `WarshipState` yet.
 */
export function isShipHealingAtHangar(ship: Unit): boolean {
  const state = ship.warshipState() as { healingHangarId?: number };
  return state.healingHangarId !== undefined;
}

/**
 * The formation mode shared by a group of ships. Ships that are not in a fleet
 * have no mode; a mixed selection falls back to `tight` (the rigid, historical
 * behavior).
 */
export function fleetFormationOf(ships: Unit[]): FleetFormation {
  let mode: FleetFormation | undefined;
  for (const ship of ships) {
    if (ship.fleetId() === undefined) continue;
    const formation = ship.warshipState().fleetFormation;
    if (formation === undefined) continue;
    if (mode === undefined) {
      mode = formation;
    } else if (mode !== formation) {
      return "tight";
    }
  }
  return mode ?? "tight";
}

/**
 * Pick a water tile a loose ship may veer to: within `LOOSE_VEER_RADIUS` tiles
 * of its ordinary slot, in the same water component, and not the slot itself.
 * Uses the calling execution's checkpointed PRNG, so resumes are deterministic.
 */
export function pickLooseVeerTile(
  mg: Game,
  baseTile: TileRef,
  random: PseudoRandom,
): TileRef | undefined {
  const baseX = mg.x(baseTile);
  const baseY = mg.y(baseTile);
  const component = mg.getWaterComponent(baseTile);
  for (let attempt = 0; attempt < 24; attempt++) {
    const x = baseX + random.nextInt(-LOOSE_VEER_RADIUS, LOOSE_VEER_RADIUS + 1);
    const y = baseY + random.nextInt(-LOOSE_VEER_RADIUS, LOOSE_VEER_RADIUS + 1);
    if (!mg.isValidCoord(x, y)) continue;
    const tile = mg.ref(x, y);
    if (tile === baseTile || !mg.isWater(tile)) continue;
    if (component !== null && !mg.hasWaterComponent(tile, component)) {
      continue;
    }
    return tile;
  }
  return undefined;
}

/**
 * One fleet ship's movement step: hold the formation slot, or (loose) wander a
 * few tiles around it. Returns true when the ship moved.
 *
 * Shared by the warship / missile ship / missile defense ship executions so the
 * three hold formation identically. Tight behavior is exactly the previous
 * `moveToPatrolTile`: path to the slot and stop on it.
 */
export function fleetFormationStep(
  mg: Game,
  ship: Unit,
  pathfinder: WaterPathFinder,
  random: PseudoRandom,
): boolean {
  const state = ship.warshipState();
  let patrolTile = state.patrolTile;
  if (patrolTile === undefined) return false;

  const moveRate = state.fleetMoveRate ?? 1;
  if (!shipShouldMove(moveRate, mg.ticks())) return false;

  const baseTile = state.formationBaseTile;

  // A partially moved fleet ship has reached its temporary manual destination:
  // drop the override and head back to its ordinary formation slot. Healing
  // ships have no formationBaseTile, so their Hangar detour is untouched.
  if (
    state.returnToFormation === true &&
    baseTile !== undefined &&
    ship.tile() === patrolTile
  ) {
    ship.updateWarshipState({
      patrolTile: baseTile,
      returnToFormation: false,
    });
    return false;
  }

  const loose = state.fleetFormation === "loose" && baseTile !== undefined;

  if (ship.tile() === patrolTile) {
    if (!loose) return false;
    // Sitting on the current wander point: occasionally pick a new one.
    if (!random.chance(LOOSE_VEER_CHANCE)) return false;
    const next = pickLooseVeerTile(mg, baseTile!, random);
    if (next === undefined) return false;
    ship.updateWarshipState({ patrolTile: next });
    patrolTile = next;
  }

  const result = pathfinder.next(ship.tile(), patrolTile);
  switch (result.status) {
    case PathStatus.COMPLETE:
    case PathStatus.NEXT:
      ship.move(result.node);
      return true;
    case PathStatus.NOT_FOUND:
      if (loose) {
        // An unreachable wander point must not strand the ship: fall back to
        // the ordinary slot and try again from there.
        ship.updateWarshipState({ patrolTile: baseTile });
      }
      return false;
  }
  return false;
}

/**
 * Assign each ship a compact, evenly-spaced grid slot around `anchor`, with
 * missile ships (MissileShip + MissileDefenseShip) in the center. Sets each
 * ship's patrolTile, formationBaseTile, fleet formation and fleetMoveRate.
 *
 * `formation` defaults to the mode the ships already carry, so a manual fleet
 * move keeps a loose fleet loose. New fleets start tight.
 */
export function assignFleetFormation(
  mg: Game,
  ships: Unit[],
  anchor: TileRef,
  formation?: FleetFormation,
): void {
  // Ships detached to a Hangar keep their own movement/patrol tile until they
  // are fully repaired; they must not be pulled back into a formation slot.
  const members = nonHealingFleetShips(ships);
  if (members.length === 0) return;

  const mode = formation ?? fleetFormationOf(members);
  const spacing = formationSpacing(mode);

  // Highest-priority ships (Hangar > SAM > missile > warship) take the
  // innermost slots; ties are ordered by ascending id for determinism.
  const ordered = [...members].sort(
    (a, b) =>
      fleetShipPriority(a.type()) - fleetShipPriority(b.type()) ||
      a.id() - b.id(),
  );

  // Generate a square grid and sort by distance from center so the
  // innermost slots are assigned first.
  const gridSize = Math.ceil(Math.sqrt(members.length));
  const half = Math.floor(gridSize / 2);
  const offsets: { dx: number; dy: number }[] = [];
  for (let i = 0; i < gridSize * gridSize; i++) {
    const row = Math.floor(i / gridSize) - half;
    const col = (i % gridSize) - half;
    offsets.push({
      dx: col * spacing,
      dy: row * spacing,
    });
  }
  offsets.sort(
    (a, b) => a.dx * a.dx + a.dy * a.dy - (b.dx * b.dx + b.dy * b.dy),
  );

  const fleetMoveRate = computeFleetMoveRate(members);
  const usedTiles = new Set<TileRef>();
  const anchorX = mg.x(anchor);
  const anchorY = mg.y(anchor);

  ordered.forEach((ship, i) => {
    const offset = offsets[i];
    // Prefer the exact slot; if it is over land (or out of map), take the
    // nearest free water tile to it, then to the fleet anchor. The anchor
    // fallback still excludes used tiles, so ships never stack on one tile.
    const formationTile =
      findWaterTile(mg, anchorX + offset.dx, anchorY + offset.dy, usedTiles) ??
      findWaterTile(mg, anchorX, anchorY, usedTiles) ??
      anchor;

    usedTiles.add(formationTile);
    ship.updateWarshipState({
      patrolTile: formationTile,
      formationBaseTile: formationTile,
      fleetFormation: mode,
      fleetMoveRate,
      // A whole-fleet re-anchor is the permanent formation: drop any temporary
      // partial-move override.
      returnToFormation: false,
    });
    ship.setTargetTile(undefined);
  });
}

/** Compute the centroid tile of a group of ships (rounded to nearest tile). */
export function computeFleetCentroid(mg: Game, ships: Unit[]): TileRef {
  let sumX = 0;
  let sumY = 0;
  for (const s of ships) {
    sumX += mg.x(s.tile());
    sumY += mg.y(s.tile());
  }
  const cx = Math.round(sumX / ships.length);
  const cy = Math.round(sumY / ships.length);
  if (mg.isValidCoord(cx, cy)) {
    return mg.ref(cx, cy);
  }
  return ships[0].tile();
}
