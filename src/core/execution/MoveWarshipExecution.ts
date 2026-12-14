import { Execution, Game, Player, Unit, WarShips } from "../game/Game";
import { TileRef } from "../game/GameMap";
import { assignFleetFormation } from "./FleetFormation";

export class MoveWarshipExecution implements Execution {
  constructor(
    private readonly owner: Player,
    private readonly unitIds: number[],
    private readonly position: TileRef,
  ) {}

  init(mg: Game, _ticks: number): void {
    if (!mg.isValidRef(this.position)) {
      console.warn(`MoveWarshipExecution: position ${this.position} not valid`);
      return;
    }
    // Get water component of new TargetTile for connectivity check
    const newPatrolTileWaterComponent = mg.getWaterComponent(this.position);
    // Cache the owner's live warships and build a lookup map — avoids repeated
    // iteration and excludes destroyed units from fleet membership.
    const liveWarships = this.owner
      .units(WarShips.types)
      .filter((u) => u.isActive());
    const warshipMap = new Map(liveWarships.map((u) => [u.id(), u]));
    // Deduplicate ids so each warship is only moved once
    const dedupedIds = [...new Set(this.unitIds)];

    const ships: Unit[] = [];
    for (const unitId of dedupedIds) {
      const warship = warshipMap.get(unitId);
      if (!warship) continue;
      // Do not update the warship's patrolTile if it is in a different Water Component
      if (!mg.hasWaterComponent(warship.tile(), newPatrolTileWaterComponent!)) {
        continue;
      }
      ships.push(warship);
    }

    if (ships.length === 0) return;

    const selectedIds = new Set(ships.map((ship) => ship.id()));
    const fleetMembers = new Map<number, Unit[]>();
    for (const ship of liveWarships) {
      const fleetId = ship.fleetId();
      if (fleetId === undefined) continue;
      const members = fleetMembers.get(fleetId);
      if (members === undefined) {
        fleetMembers.set(fleetId, [ship]);
      } else {
        members.push(ship);
      }
    }

    const fleetIds = new Set<number>();
    const nonFleetShips: Unit[] = [];
    for (const ship of ships) {
      const fleetId = ship.fleetId();
      if (fleetId === undefined) {
        nonFleetShips.push(ship);
      } else {
        fleetIds.add(fleetId);
      }
    }

    for (const fleetId of fleetIds) {
      const members = fleetMembers.get(fleetId) ?? [];
      const movedAsWholeFleet =
        members.length > 0 &&
        members.every((member) => selectedIds.has(member.id()));

      if (movedAsWholeFleet) {
        // Moving every live ship re-anchors the fleet permanently.
        assignFleetFormation(mg, members, this.position);
        continue;
      }

      // Moving only part of the fleet is a temporary manual override: travel to
      // the destination, then return to the ordinary formation slot. Healing
      // ships are detached at their Hangar and must not be disturbed.
      for (const ship of ships) {
        if (ship.fleetId() !== fleetId) continue;
        if (ship.warshipState().healingHangarId !== undefined) continue;
        ship.updateWarshipState({
          patrolTile: this.position,
          returnToFormation: true,
        });
        ship.setTargetTile(undefined);
      }
    }

    if (nonFleetShips.length > 0) {
      assignFleetFormation(mg, nonFleetShips, this.position);
    }
  }

  tick(_ticks: number): void {}

  isActive(): boolean {
    return false;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }
}
