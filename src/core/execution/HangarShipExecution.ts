import { ExecutionCheckpoint } from "../Checkpoint";
import {
  Execution,
  Game,
  OwnerComp,
  Unit,
  UnitParams,
  UnitType,
  WarShips,
  isUnit,
} from "../game/Game";
import { TileRef } from "../game/GameMap";
import {
  WaterPathFinder,
  WaterPathFinderSnapshot,
} from "../pathfinding/PathFinder";
import { PathStatus } from "../pathfinding/types";
import { PseudoRandom, PseudoRandomState } from "../PseudoRandom";
import {
  assignFleetFormation,
  bulkShipSpawnTile,
  fleetFormationStep,
  shipMoveInterval,
  shipRandomSeed,
  shipShouldMove,
} from "./FleetFormation";

export interface HangarShipExecutionCheckpoint {
  warshipId: number | null;
  active: boolean;
  random: PseudoRandomState;
  pathfinder: WaterPathFinderSnapshot;
}

/**
 * The Hangar Ship is a support ship: it carries no guns and instead repairs
 * friendly ships. Up to `level` ships heal at once, each at the port's per-ship
 * rate, provided they are within the warship docking range of the Hangar.
 *
 * Fleet integration: while the Hangar belongs to a fleet, damaged fleet members
 * are detached (lowest health first, ties by ascending id) and path to the
 * Hangar via the ordinary fleet movement. The rest of the fleet is re-packed
 * around the Hangar whenever the healing set changes. Once a ship is full it
 * clears `healingHangarId` and rejoins the formation, freeing a slot for the
 * next-lowest-HP ship.
 */
export class HangarShipExecution implements Execution {
  private active = true;
  private warship: Unit;
  private mg: Game;
  private pathfinder: WaterPathFinder;
  private random: PseudoRandom;

  constructor(
    private input:
      | (UnitParams<UnitType.HangarShip> &
          OwnerComp & {
            bulkSpawnIndex?: number;
          })
      | Unit,
  ) {}

  checkpoint(): ExecutionCheckpoint {
    return {
      kind: "hangar_ship",
      data: {
        warshipId: this.warship?.id() ?? null,
        active: this.active,
        random: this.random.state(),
        pathfinder: this.pathfinder.snapshot(),
      } satisfies HangarShipExecutionCheckpoint,
    };
  }

  restoreCheckpoint(game: Game, data: HangarShipExecutionCheckpoint): boolean {
    if (data.warshipId === null) return false;
    const warship = game.unit(data.warshipId);
    if (warship === undefined) return false;
    this.mg = game;
    this.warship = warship;
    this.active = data.active;
    this.random = new PseudoRandom(0);
    this.random.setState(data.random);
    this.pathfinder = new WaterPathFinder(
      game,
      data.pathfinder.stagger,
      data.pathfinder.memoized,
    );
    this.pathfinder.restore(data.pathfinder);
    return true;
  }

  init(mg: Game): void {
    this.mg = mg;
    this.pathfinder = new WaterPathFinder(mg);
    const bulkSpawnIndex = isUnit(this.input)
      ? undefined
      : this.input.bulkSpawnIndex;

    if (isUnit(this.input)) {
      this.warship = this.input;
    } else {
      const spawn = this.input.owner.canBuild(
        UnitType.HangarShip,
        this.input.patrolTile,
      );
      if (spawn === false) {
        console.warn(
          `Failed to spawn HangarShip for ${this.input.owner.name()} at ${this.input.patrolTile}`,
        );
        this.active = false;
        return;
      }
      const spawnTile =
        bulkSpawnIndex === undefined
          ? spawn
          : bulkShipSpawnTile(
              this.mg,
              spawn,
              this.input.patrolTile,
              bulkSpawnIndex,
            );
      this.warship = this.input.owner.buildUnit(
        UnitType.HangarShip,
        spawnTile,
        this.input,
      );
    }
    this.random = new PseudoRandom(shipRandomSeed(mg.ticks(), bulkSpawnIndex));
  }

  tick(): void {
    if (!this.warship || !this.warship.isActive()) {
      // The Hangar can be sunk while ships are still attached to it. Release
      // them (and re-pack the surviving fleet) so they are not stranded.
      if (this.warship) this.releaseHealers();
      this.active = false;
      return;
    }

    this.healNearbyShips();

    // Movement: fleeted ships hold formation, others patrol.
    if (this.warship.fleetId() !== undefined) {
      this.moveToPatrolTile();
    } else {
      this.patrol();
    }
  }

  /** Heal in-range ships and manage the detached healers of the fleet. */
  private healNearbyShips(): void {
    const hangarId = this.warship.id();
    const hangarTile = this.warship.tile();
    const dockingRange = this.mg.config().warshipDockingRange();
    const healPerTick = this.mg.config().hangarShipHealPerTick();
    const maxHealers = Math.max(1, this.warship.level());

    const ships = this.ownerShips();
    const damaged = ships.filter(
      (ship) => ship.hasHealth() && ship.health() < ship.maxHealth(),
    );
    const isDamaged = (ship: Unit): boolean =>
      ship.hasHealth() && ship.health() < ship.maxHealth();
    const damagedIds = new Set(damaged.map((ship) => ship.id()));

    // Existing healers keep their slot until they are fully repaired.
    let healingSetChanged = false;
    const healers: Unit[] = [];
    for (const ship of ships) {
      if (ship.warshipState().healingHangarId !== hangarId) continue;
      if (!damagedIds.has(ship.id())) {
        ship.updateWarshipState({ healingHangarId: undefined });
        healingSetChanged = true;
        continue;
      }
      healers.push(ship);
    }
    const beforeHealerIds = healers
      .map((ship) => ship.id())
      .sort((a, b) => a - b);

    let healed = 0;
    for (const ship of healers) {
      if (healed >= maxHealers) break;
      if (!this.inHealRange(ship, hangarTile, dockingRange)) {
        // The Hangar may have moved since the ship was detached.
        if (ship.warshipState().patrolTile !== hangarTile) {
          ship.updateWarshipState({ patrolTile: hangarTile });
        }
        continue;
      }
      this.stopAtHangar(ship, hangarTile);
      this.healShip(ship, healPerTick);
      healed++;
      if (ship.health() >= ship.maxHealth()) {
        ship.updateWarshipState({ healingHangarId: undefined });
        healingSetChanged = true;
      }
    }

    // Fill freed slots with the lowest-HP damaged fleet members. A ship must
    // belong to the Hangar's fleet to be detached; nearby non-fleet ships are
    // repaired in place below.
    const currentHealerIds = new Set(
      ships
        .filter((ship) => ship.warshipState().healingHangarId === hangarId)
        .map((ship) => ship.id()),
    );
    let freeSlots = maxHealers - currentHealerIds.size;
    const fleetId = this.warship.fleetId();
    if (freeSlots > 0 && fleetId !== undefined) {
      const candidates = damaged
        .filter(
          (ship) =>
            isDamaged(ship) &&
            !currentHealerIds.has(ship.id()) &&
            ship.warshipState().healingHangarId === undefined &&
            ship.fleetId() === fleetId,
        )
        .sort((a, b) => a.health() - b.health() || a.id() - b.id());

      for (const ship of candidates) {
        if (freeSlots <= 0) break;
        ship.updateWarshipState({
          healingHangarId: hangarId,
          patrolTile: hangarTile,
          formationBaseTile: undefined,
        });
        currentHealerIds.add(ship.id());
        freeSlots--;
        healingSetChanged = true;
      }
    }

    // Opportunity healing: any friendly ship already inside the docking range
    // is repaired in place while the Hangar has spare healing capacity.
    if (healed < maxHealers) {
      const inPlace = damaged
        .filter(
          (ship) =>
            isDamaged(ship) &&
            !currentHealerIds.has(ship.id()) &&
            ship.warshipState().healingHangarId === undefined &&
            this.inHealRange(ship, hangarTile, dockingRange),
        )
        .sort((a, b) => a.health() - b.health() || a.id() - b.id());

      for (const ship of inPlace) {
        if (healed >= maxHealers) break;
        this.healShip(ship, healPerTick);
        healed++;
      }
    }

    // Re-pack the remaining fleet whenever a ship joined or left the healing
    // set, so no slot stays empty while a ship is away.
    const afterHealerIds = ships
      .filter(
        (ship) =>
          ship.isActive() && ship.warshipState().healingHangarId === hangarId,
      )
      .map((ship) => ship.id())
      .sort((a, b) => a - b);
    if (
      healingSetChanged ||
      afterHealerIds.length !== beforeHealerIds.length ||
      afterHealerIds.some((id, i) => id !== beforeHealerIds[i])
    ) {
      this.reformFleet();
    }
  }

  /** Ships owned by the Hangar's owner, excluding the Hangar itself. */
  private ownerShips(): Unit[] {
    return this.warship
      .owner()
      .units(WarShips.types)
      .filter((unit) => unit.isActive() && unit !== this.warship);
  }

  private inHealRange(
    ship: Unit,
    hangarTile: TileRef,
    dockingRange: number,
  ): boolean {
    // Same Euclidean range test as the warship docking search.
    const dx = this.mg.x(ship.tile()) - this.mg.x(hangarTile);
    const dy = this.mg.y(ship.tile()) - this.mg.y(hangarTile);
    return dx * dx + dy * dy <= dockingRange * dockingRange;
  }

  /** A healer that has arrived stops on its current tile instead of stacking. */
  private stopAtHangar(ship: Unit, hangarTile: TileRef): void {
    const state = ship.warshipState();
    if (state.patrolTile === hangarTile && ship.tile() !== hangarTile) {
      ship.updateWarshipState({ patrolTile: ship.tile() });
    }
  }

  private healShip(ship: Unit, amount: number): void {
    const missing = ship.maxHealth() - ship.health();
    if (missing <= 0) return;
    ship.modifyHealth(Math.min(amount, missing));
  }

  /** Clear attachments and put the fleet back into its normal formation. */
  private releaseHealers(): void {
    const hangarId = this.warship.id();
    let changed = false;
    for (const ship of this.ownerShips()) {
      if (ship.warshipState().healingHangarId === hangarId) {
        ship.updateWarshipState({ healingHangarId: undefined });
        changed = true;
      }
    }
    if (changed) this.reformFleet();
  }

  /**
   * Re-form the fleet's non-healing ships around the Hangar's formation slot
   * (or its current tile when it has none). Healers keep their own patrol tile.
   */
  private reformFleet(): void {
    const fleetId = this.warship.fleetId();
    if (fleetId === undefined) return;
    const remaining = this.warship
      .owner()
      .units(WarShips.types)
      .filter(
        (unit) =>
          unit.isActive() &&
          unit.fleetId() === fleetId &&
          unit.warshipState().healingHangarId === undefined,
      );
    if (remaining.length === 0) return;
    const state = this.warship.warshipState();
    const anchor =
      state.formationBaseTile ?? state.patrolTile ?? this.warship.tile();
    assignFleetFormation(this.mg, remaining, anchor);
  }

  private patrol(): void {
    const interval = shipMoveInterval(this.warship.type());
    if (!shipShouldMove(interval, this.mg.ticks())) return;

    if (this.warship.targetTile() === undefined) {
      const tile = this.randomTile();
      if (tile !== undefined) {
        this.warship.setTargetTile(tile);
      }
    }
    const target = this.warship.targetTile();
    if (target === undefined) return;

    const result = this.pathfinder.next(this.warship.tile(), target);
    if (
      result.status === PathStatus.NEXT ||
      result.status === PathStatus.COMPLETE
    ) {
      this.warship.move(result.node);
    }
    if (result.status === PathStatus.COMPLETE) {
      this.warship.setTargetTile(undefined);
    }
  }

  private moveToPatrolTile(): void {
    fleetFormationStep(this.mg, this.warship, this.pathfinder, this.random);
  }

  private randomTile(): number | undefined {
    const patrolTile = this.warship.warshipState().patrolTile;
    const center = patrolTile ?? this.warship.tile();
    for (let i = 0; i < 20; i++) {
      const rx = this.random.nextInt(-50, 50);
      const ry = this.random.nextInt(-50, 50);
      const x = this.mg.x(center) + rx;
      const y = this.mg.y(center) + ry;
      if (this.mg.isValidCoord(x, y) && this.mg.isWater(this.mg.ref(x, y))) {
        return this.mg.ref(x, y);
      }
    }
    return undefined;
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }
}
