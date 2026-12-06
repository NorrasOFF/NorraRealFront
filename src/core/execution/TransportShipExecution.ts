import { renderTroops } from "../../client/Utils";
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
import { findWaterTilesNear } from "./FleetFormation";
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
  /** The warship spawned for this escort invasion, if any. */
  escortWarshipId?: number | null;
  /**
   * Whether the escort's `WarshipExecution` has been registered. A checkpoint
   * can be taken between `init` and the first tick, before the execution was
   * added; restoring then must add it exactly once.
   */
  escortExecutionAdded?: boolean;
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
  private escortWarship: Unit | undefined;
  private escortExecutionAdded = false;

  private originalOwner: Player;
  private stagger: number;

  constructor(
    private attacker: Player,
    private ref: TileRef,
    private troops: number,
    private escort: boolean = false,
    stagger?: number,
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
    this.troops = Math.min(this.troops, this.attacker.troops());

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

    // The escort option sends a normal transport (so the defender gets the
    // usual naval-invasion warning, destination marker and incoming-attack
    // entry) plus a real warship tasked to the landing site. The transport
    // carries the troops; the warship fights and patrols the beachhead.
    let escortPatrolTile: TileRef | undefined;
    if (this.escort) {
      const escortCost = this.mg
        .unitInfo(UnitType.Warship)
        .cost(this.mg, this.attacker);
      if (this.attacker.gold() < escortCost) {
        // The player picked the escorted option but cannot pay for the
        // warship; abort instead of silently sending an unescorted boat.
        this.active = false;
        return;
      }
      // A warship can only patrol water. Pick the water tile nearest the
      // landing shore: the escort follows the boat's route there and then
      // guards the beachhead.
      escortPatrolTile = findWaterTilesNear(
        this.mg,
        this.dst,
        this.mg.getWaterComponent(this.dst),
        1,
      )[0];
      if (escortPatrolTile === undefined) {
        this.active = false;
        return;
      }
    }

    this.boat = this.attacker.buildUnit(UnitType.TransportShip, this.src, {
      troops: this.troops,
      targetTile: this.dst,
    });

    if (this.escort && escortPatrolTile !== undefined) {
      // `buildUnit` charges the warship's normal escalating cost, so the
      // player pays the warship price shown in the radial menu exactly once.
      // Its `WarshipExecution` is registered on the first tick: executions
      // added while another execution is initialising are dropped by
      // `GameImpl.executeNextTick` (the uninitialised queue is reassigned).
      this.escortWarship = this.attacker.buildUnit(UnitType.Warship, this.src, {
        patrolTile: escortPatrolTile,
      });
    }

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
        // TODO TranslateText
        `Naval invasion incoming from ${this.attacker.displayName()} (${renderTroops(this.boat.troops())})`,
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
   * Register the escort warship's execution exactly once. Deferred from `init`
   * because `GameImpl.executeNextTick` drops executions queued while another
   * execution is initialising; a restored checkpoint carries the flag so the
   * execution is not registered twice.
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
