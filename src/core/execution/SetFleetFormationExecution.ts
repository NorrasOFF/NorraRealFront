import {
  Execution,
  FleetFormation,
  Game,
  Player,
  WarShips,
} from "../game/Game";
import { assignFleetFormation, computeFleetCentroid } from "./FleetFormation";

/**
 * Switch one of the player's fleets between the tight and loose formation and
 * re-form its ships immediately around the fleet centroid.
 */
export class SetFleetFormationExecution implements Execution {
  private active = true;

  constructor(
    private player: Player,
    private fleetId: number,
    private formation: FleetFormation,
  ) {}

  init(mg: Game): void {
    const ships = this.player
      .units(...WarShips.types)
      .filter((u) => u.isActive() && u.fleetId() === this.fleetId);

    if (ships.length === 0) {
      this.active = false;
      return;
    }

    // Only the fleet's own owner can switch its formation: `units()` is the
    // caller's units, so a foreign fleet id simply matches nothing.
    assignFleetFormation(
      mg,
      ships,
      computeFleetCentroid(mg, ships),
      this.formation,
    );

    this.active = false;
  }

  tick(): void {}

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }
}
