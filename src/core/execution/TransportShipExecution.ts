import { ExecutionCheckpoint } from "../Checkpoint";
import {
  Execution,
  Game,
  MessageType,
  Player,
  PlayerID,
  PlayerType,
  TerraNullius,
  Unit,
  UnitType,
  WarShips,
} from "../game/Game";
import { TileRef } from "../game/GameMap";
import { MotionPlanRecord } from "../game/MotionPlans";
import { targetTransportTile } from "../game/TransportShipUtils";
import {
  WaterPathFinder,
  WaterPathFinderSnapshot,
} from "../pathfinding/PathFinder";
import { transportShipStagger } from "../pathfinding/PathfinderStagger";
import { PathStatus } from "../pathfinding/types";
import { AttackExecution } from "./AttackExecution";
import { assignFleetFormation, isShipHealingAtHangar } from "./FleetFormation";
import { WarshipExecution } from "./WarshipExecution";

export interface TransportShipExecutionCheckpoint {
  attackerId: PlayerID;
  originalOwnerId: PlayerID;
  ref: TileRef;
  troops: number;
  escort: boolean;
  active: boolean;
  lastMove: number;
  /** null when the target is TerraNullius. */
  targetId: PlayerID | null;
  dst: TileRef | null;
  src: TileRef | null;
  retreatDst: TileRef | false | null;
  retreating: boolean;
  boatId: number | null;
  motionPlanId: number;
  motionPlanDst: TileRef | null;
  /** null for an execution captured before its first tick. */
  pathFinder: WaterPathFinderSnapshot | null;
  /**
   * The pathfinder rebuild stagger assigned to this voyage. Captured so a
   * restored execution keeps the exact slot instead of drawing a fresh one from
   * the process-global counter (which would depend on restore ordering).
   */
  stagger: number;
  /**
   * Legacy/intermediate-save compatibility: an escort invasion saved while the
   * design briefly used a separate warship. New invasions are a single
   * armoured transport and never set this.
   */
  escortWarshipId?: number | null;
  /**
   * Whether a legacy separate escort's `WarshipExecution` has been registered.
   * A checkpoint can be taken between `init` and the first tick, before the
   * execution was added; restoring then must add it exactly once.
   */
  escortExecutionAdded?: boolean;
  /**
   * Fleet assigned to accompany this invasion, when one was requested and
   * validated at init. Optional so pre-escort saves restore unchanged.
   */
  fleetId?: number;
}

export class TransportShipExecution implements Execution {
  private active = true;

  // TODO: make this configurable
  private ticksPerMove = 1;
  private lastMove: number;

  private mg: Game;
  private target: Player | TerraNullius;
  private pathFinder: WaterPathFinder;

  private initialized = false;

  private dst: TileRef | null;
  private src: TileRef | null;
  private retreatDst: TileRef | false | null = null;
  private retreating = false;
  private boat: Unit;
  private motionPlanId = 1;
  private motionPlanDst: TileRef | null = null;
  /** Legacy separate-escort unit restored from an intermediate checkpoint. */
  private escortWarship: Unit | undefined;
  private escortExecutionAdded = false;
  /**
   * Validated escort fleet id. `undefined` when no fleet was requested, or when
   * the requested fleet is not the attacker's / has no ship on this water body.
   */
  private escortedFleetId: number | undefined;

  private originalOwner: Player;
  private stagger: number;

  constructor(
    private attacker: Player,
    private ref: TileRef,
    private troops: number,
    private escort: boolean = false,
    stagger?: number,
    /** Fleet requested by the player; only applied after validation at init. */
    private requestedFleetId?: number,
  ) {
    this.originalOwner = this.attacker;
    // Assigned once, at construction, so the slot is part of the execution's
    // own state and restores exactly rather than being redrawn on a later tick.
    this.stagger = stagger ?? transportShipStagger.next();
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  init(mg: Game, ticks: number) {
    if (!mg.isValidRef(this.ref)) {
      console.warn(`TransportShipExecution: ref ${this.ref} not valid`);
      this.active = false;
      return;
    }

    this.lastMove = ticks;
    this.mg = mg;
    this.target = mg.owner(this.ref);
    this.pathFinder = new WaterPathFinder(mg, this.stagger);
    this.initialized = true;

    if (
      this.attacker.unitCount(UnitType.TransportShip) >=
      mg.config().boatMaxNumber()
    ) {
      mg.displayMessage(
        "events_display.no_boats_available",
        MessageType.ATTACK_FAILED,
        this.attacker.id(),
        undefined,
        { max: mg.config().boatMaxNumber() },
      );
      this.active = false;
      return;
    }

    if (this.target.isPlayer()) {
      const targetPlayer = this.target as Player;
      if (
        targetPlayer.type() !== PlayerType.Bot &&
        this.attacker.type() !== PlayerType.Bot
      ) {
        this.rejectIncomingAllianceRequests(targetPlayer);
      }
    }

    if (this.target === this.attacker) {
      this.active = false;
      return;
    }

    if (this.target.isPlayer() && !this.attacker.canAttackPlayer(this.target)) {
      this.active = false;
      return;
    }

    this.troops ??= this.mg
      .config()
      .boatAttackAmount(this.attacker, this.target);
    this.troops = Math.floor(Math.min(this.troops, this.attacker.troops()));
    if (this.troops <= 0) {
      // A fractional or empty launch would deduct no troops yet still take a
      // boat slot, send an invasion warning and conquer on arrival.
      this.active = false;
      return;
    }

    this.dst = targetTransportTile(this.mg, this.attacker, this.ref);

    if (this.dst === null) {
      console.warn(
        `${this.attacker} cannot send ship to ${this.target}, cannot find target tile`,
      );
      this.active = false;
      return;
    }

    const src = this.attacker.canBuild(UnitType.TransportShip, this.dst);

    if (src === false) {
      console.warn(
        `${this.attacker} cannot send ship to ${this.target}, cannot find start tile`,
      );
      this.active = false;
      return;
    }

    this.src = src;

    // The escort option is a single armoured transport: a TransportShip hull
    // with the health of a Warship. One unit means the enemy's standard
    // naval-invasion notice/attack/destination UI applies unchanged, and the
    // troops can never outlive (or be stranded by) a separate escort.
    if (this.escort) {
      const escortCost = this.mg
        .unitInfo(UnitType.Warship)
        .cost(this.mg, this.attacker);
      if (this.attacker.gold() < escortCost) {
        // The player picked the escorted option but cannot pay for the hull;
        // abort instead of silently sending an unescorted boat.
        this.active = false;
        return;
      }
      // A TransportShip's own cost is 0, so charge the warship price for the
      // armoured hull here (exactly once).
      this.attacker.removeGold(escortCost);
    }

    this.boat = this.escort
      ? this.attacker.buildUnit(UnitType.TransportShip, this.src, {
          troops: this.troops,
          targetTile: this.dst,
          maxHealth: this.mg.unitInfo(UnitType.Warship).maxHealth ?? 1000,
        })
      : this.attacker.buildUnit(UnitType.TransportShip, this.src, {
          troops: this.troops,
          targetTile: this.dst,
        });

    // Resolve the requested escort fleet against the launch water. A fleet that
    // is not the attacker's, or has no ship on this water body, is ignored: the
    // invasion still goes out, just without the escort.
    this.escortedFleetId = this.resolveEscortFleet();
    this.updateFleetEscort();

    const fullPath = this.pathFinder.findPath(this.src, this.dst) ?? [this.src];
    if (fullPath.length === 0 || fullPath[0] !== this.src) {
      fullPath.unshift(this.src);
    }

    const motionPlan: MotionPlanRecord = {
      kind: "grid",
      unitId: this.boat.id(),
      planId: this.motionPlanId,
      startTick: ticks + this.ticksPerMove,
      ticksPerStep: this.ticksPerMove,
      path: fullPath,
    };
    this.mg.recordMotionPlan(motionPlan);
    this.motionPlanDst = this.dst;

    // Notify the target player about the incoming naval invasion
    if (this.target.id() !== mg.terraNullius().id()) {
      mg.displayIncomingUnit(
        this.boat.id(),
        "events_display.naval_invasion_inbound",
        MessageType.NAVAL_INVASION_INBOUND,
        this.target.id(),
      );
    }

    // Record stats
    this.mg
      .stats()
      .boatSendTroops(this.attacker, this.target, this.boat.troops());
  }

  /** B2: capture the invasion voyage (boat, route cache, retreat state). */
  checkpoint(): ExecutionCheckpoint {
    return {
      kind: "transport_ship",
      data: {
        attackerId: this.attacker.id(),
        originalOwnerId: this.originalOwner.id(),
        ref: this.ref,
        troops: this.troops,
        escort: this.escort,
        active: this.active,
        lastMove: this.lastMove ?? 0,
        targetId:
          this.initialized && this.target.isPlayer() ? this.target.id() : null,
        dst: this.dst,
        src: this.src,
        retreatDst: this.retreatDst,
        retreating: this.retreating,
        boatId: this.boat?.id() ?? null,
        motionPlanId: this.motionPlanId,
        motionPlanDst: this.motionPlanDst,
        pathFinder: this.initialized ? this.pathFinder.snapshot() : null,
        stagger: this.stagger,
        escortWarshipId: this.escortWarship?.id() ?? null,
        escortExecutionAdded: this.escortExecutionAdded,
        fleetId: this.escortedFleetId,
      } satisfies TransportShipExecutionCheckpoint,
    };
  }

  /**
   * B2: overwrite this execution from a checkpoint. The attacker/troops/escort
   * come in through the constructor; everything derived during `init` (boat,
   * target, route cache) is reinstalled here. Returns false when the boat is
   * missing (fail-safe).
   */
  restoreCheckpoint(
    game: Game,
    data: TransportShipExecutionCheckpoint,
  ): boolean {
    this.mg = game;
    this.active = data.active;
    this.lastMove = data.lastMove;
    this.ref = data.ref;
    this.troops = data.troops;
    this.escort = data.escort;
    this.attacker = game.player(data.attackerId);
    this.originalOwner = game.player(data.originalOwnerId);
    this.target =
      data.targetId === null ? game.terraNullius() : game.player(data.targetId);
    this.dst = data.dst;
    this.src = data.src;
    this.retreatDst = data.retreatDst;
    this.retreating = data.retreating;
    this.motionPlanId = data.motionPlanId;
    this.motionPlanDst = data.motionPlanDst;
    this.stagger = data.stagger ?? data.pathFinder?.stagger ?? 0;
    this.escortWarship =
      data.escortWarshipId === null || data.escortWarshipId === undefined
        ? undefined
        : game.unit(data.escortWarshipId);
    this.escortExecutionAdded = data.escortExecutionAdded ?? false;
    this.escortedFleetId = data.fleetId;
    if (data.boatId === null) {
      this.boat = undefined as unknown as Unit;
    } else {
      const boat = game.unit(data.boatId);
      if (boat === undefined) return false;
      this.boat = boat;
    }
    if (data.pathFinder !== null) {
      this.pathFinder = new WaterPathFinder(
        game,
        this.stagger,
        data.pathFinder.memoized,
      );
      this.pathFinder.restore(data.pathFinder);
      this.initialized = true;
    }
    return true;
  }

  tick(ticks: number) {
    this.ensureEscortExecution();
    if (this.dst === null) {
      this.active = false;
      return;
    }
    if (!this.active) {
      return;
    }
    if (!this.boat.isActive()) {
      this.active = false;
      return;
    }
    if (ticks - this.lastMove < this.ticksPerMove) {
      return;
    }
    this.lastMove = ticks;

    // Team mate can conquer disconnected player and get their ships
    // captureUnit has changed the owner of the unit, now update attacker
    const boatOwner = this.boat.owner();
    if (
      this.originalOwner.isDisconnected() &&
      boatOwner !== this.originalOwner &&
      boatOwner.isOnSameTeam(this.originalOwner)
    ) {
      this.attacker = boatOwner;
      this.originalOwner = boatOwner; // for when this owner disconnects too
    }

    if (this.pathFinder.rebuilt) {
      this.motionPlanDst = null; // Force motion plan re-recording
    }

    // Auto-retreat if destination was destroyed by nuke (turned to water)
    if (this.dst !== null && this.mg.isWater(this.dst)) {
      if (!this.isRetreating()) {
        this.setRetreating(true);
      }
      // Reset cached retreat destination so it's recomputed from current position
      this.retreatDst = null;
    }

    if (this.isRetreating()) {
      // Resolve retreat destination once, based on current boat location when retreat begins.
      this.retreatDst ??= this.attacker.bestTransportShipSpawn(
        this.boat.tile(),
      );

      if (this.retreatDst === false) {
        console.warn(
          `TransportShipExecution: retreating but no retreat destination found`,
        );
        this.attacker.addTroops(this.boatTroops());
        this.boat.delete(false);
        this.active = false;
        return;
      } else {
        this.dst = this.retreatDst;

        if (this.boat.targetTile() !== this.dst) {
          this.boat.setTargetTile(this.dst);
        }
      }
    }

    const result = this.pathFinder.next(this.boat.tile(), this.dst);
    switch (result.status) {
      case PathStatus.COMPLETE: {
        // If the destination was nuked into water while the boat was en route,
        // don't attempt to conquer it — refund the troops and disband the boat.
        if (this.mg.isWater(this.dst)) {
          this.attacker.addTroops(this.boatTroops());
          this.boat.delete(false);
          this.active = false;
          return;
        }
        if (this.mg.owner(this.dst) === this.attacker) {
          const survivors = this.boatTroops();
          this.attacker.addTroops(survivors);
          this.boat.delete(false);
          this.active = false;

          this.mg
            .stats()
            .boatArriveTroops(this.attacker, this.target, survivors);
          return;
        }
        this.attacker.conquer(this.dst);
        const landingTroops = this.boatTroops();
        if (this.target.isPlayer() && this.attacker.isFriendly(this.target)) {
          this.attacker.addTroops(landingTroops);
        } else {
          this.mg.addExecution(
            new AttackExecution(
              landingTroops,
              this.attacker,
              this.target.id(),
              this.dst,
              false,
            ),
          );
        }
        this.boat.delete(false);
        this.active = false;

        this.mg
          .stats()
          .boatArriveTroops(this.attacker, this.target, landingTroops);
        return;
      }
      case PathStatus.NEXT:
        this.boat.move(result.node);
        this.updateFleetEscort();
        break;
      case PathStatus.NOT_FOUND: {
        const map = this.mg.map();
        const boatTile = this.boat.tile();
        console.warn(
          `TransportShip path not found: boat@(${map.x(boatTile)},${map.y(boatTile)}) -> dst@(${map.x(this.dst)},${map.y(this.dst)}), attacker=${this.attacker.id()}, target=${this.target.id()}`,
        );
        const refundTroops = this.boatTroops();
        this.attacker.addTroops(refundTroops);
        this.boat.delete(false);
        this.active = false;
        return;
      }
    }

    if (this.dst !== null && this.dst !== this.motionPlanDst) {
      this.motionPlanId++;
      const fullPath = this.pathFinder.findPath(this.boat.tile(), this.dst) ?? [
        this.boat.tile(),
      ];
      if (fullPath.length === 0 || fullPath[0] !== this.boat.tile()) {
        fullPath.unshift(this.boat.tile());
      }

      this.mg.recordMotionPlan({
        kind: "grid",
        unitId: this.boat.id(),
        planId: this.motionPlanId,
        startTick: ticks + this.ticksPerMove,
        ticksPerStep: this.ticksPerMove,
        path: fullPath,
      });
      this.motionPlanDst = this.dst;
    }
  }

  owner(): Player {
    return this.attacker;
  }

  isActive(): boolean {
    return this.active;
  }

  /**
   * Ships of `fleetId` that may follow the transport right now: active, still
   * in the fleet, not healing at a Hangar, and on the given water component.
   * Only the attacker's own units are ever returned, so a foreign fleet id can
   * never move another player's ships.
   */
  private escortFleetShips(fleetId: number, component: number): Unit[] {
    return this.attacker
      .units(WarShips.types)
      .filter(
        (ship) =>
          ship.isActive() &&
          ship.fleetId() === fleetId &&
          !isShipHealingAtHangar(ship) &&
          this.mg.hasWaterComponent(ship.tile(), component),
      );
  }

  /**
   * The requested fleet id when it can escort from the launch water, otherwise
   * `undefined`. Invalid requests fall back to a normal transport.
   */
  private resolveEscortFleet(): number | undefined {
    if (this.requestedFleetId === undefined) return undefined;
    const component = this.mg.getWaterComponent(this.boat.tile());
    if (component === null) return undefined;
    const ships = this.escortFleetShips(this.requestedFleetId, component);
    return ships.length > 0 ? this.requestedFleetId : undefined;
  }

  /**
   * Re-form the escort fleet around the transport's current tile, forcing the
   * tight formation. Called after every transport move; once the transport
   * lands or is destroyed this is no longer called and the fleet stays put.
   */
  private updateFleetEscort(): void {
    if (this.escortedFleetId === undefined) return;
    if (this.boat === undefined || !this.boat.isActive()) return;
    const component = this.mg.getWaterComponent(this.boat.tile());
    if (component === null) return;
    const ships = this.escortFleetShips(this.escortedFleetId, component);
    if (ships.length === 0) return;
    assignFleetFormation(this.mg, ships, this.boat.tile(), "tight");
  }

  /**
   * Register the execution of a legacy separate escort restored from an
   * intermediate checkpoint. New invasions have no second unit, so
   * `escortWarship` stays undefined and this is a no-op. Deferred from
   * `restoreCheckpoint` because executions queued while another execution is
   * initialising are dropped by `GameImpl.executeNextTick`.
   */
  private ensureEscortExecution(): void {
    if (!this.escort || this.escortExecutionAdded) return;
    if (this.escortWarship === undefined || !this.escortWarship.isActive()) {
      return;
    }
    this.escortExecutionAdded = true;
    this.mg.addExecution(new WarshipExecution(this.escortWarship));
  }

  private isRetreating(): boolean {
    // Checkpoints written before the escort rework captured the escort as a
    // single troops-carrying warship with no transport-ship state. Keep those
    // saves resumable by reading the execution-level retreat flag instead.
    if (this.isLegacyEscortWarship()) {
      return this.retreating;
    }
    return this.boat.transportShipState().isRetreating;
  }

  private setRetreating(value: boolean): void {
    if (this.isLegacyEscortWarship()) {
      this.retreating = value;
      return;
    }
    this.boat.updateTransportShipState({ isRetreating: value });
  }

  /**
   * True when restoring an in-flight escort invasion saved by the old
   * single-warship design (the boat unit is a warship, troops live on the
   * execution rather than in transport-ship state).
   */
  private isLegacyEscortWarship(): boolean {
    return this.escort && this.boat.type() === UnitType.Warship;
  }

  /** Troops still aboard the invasion (legacy escorts keep them on the execution). */
  private boatTroops(): number {
    return this.isLegacyEscortWarship() ? this.troops : this.boat.troops();
  }

  private rejectIncomingAllianceRequests(target: Player) {
    const request = this.attacker
      .incomingAllianceRequests()
      .find((ar) => ar.requestor() === target);
    if (request !== undefined) {
      request.reject();
    }
  }
}
