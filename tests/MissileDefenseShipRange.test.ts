import { MissileDefenseShipExecution } from "../src/core/execution/MissileDefenseShipExecution";
import { SAMLauncherExecution } from "../src/core/execution/SAMLauncherExecution";
import {
  Game,
  Player,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "../src/core/game/Game";
import { setup } from "./util/Setup";
import { TestConfig } from "./util/TestConfig";
import { executeTicks } from "./util/utils";

/** Tiny range so only the tile under the launcher is covered. */
class ShortRangeConfig extends TestConfig {
  override samRange(): number {
    return 2;
  }
}

let game: Game;
let defender: Player;
let attacker: Player;

describe("missile-defense ship targeting after movement", () => {
  beforeEach(async () => {
    game = await setup(
      "half_land_half_ocean",
      { infiniteGold: true, instantBuild: true },
      [
        new PlayerInfo("defender", PlayerType.Human, null, "defender_id"),
        new PlayerInfo("attacker", PlayerType.Human, null, "attacker_id"),
      ],
      undefined,
      ShortRangeConfig,
    );
    defender = game.player("defender_id");
    attacker = game.player("attacker_id");
  });

  test("re-plans after the ship moves, instead of keeping an unreachable cache", () => {
    const ship = defender.buildUnit(
      UnitType.MissileDefenseShip,
      game.ref(8, 1),
      { patrolTile: game.ref(8, 1) },
    );
    ship.setFleetId(1);
    game.addExecution(new MissileDefenseShipExecution(ship));

    attacker.buildUnit(UnitType.AtomBomb, game.ref(8, 14), {
      targetTile: game.ref(8, 11),
      trajectory: [
        { tile: game.ref(8, 14), targetable: true },
        { tile: game.ref(8, 13), targetable: true },
        { tile: game.ref(8, 11), targetable: true },
      ],
    });

    // Out of range at first: the ship caches this nuke as unreachable.
    executeTicks(game, 3);
    expect(attacker.units(UnitType.AtomBomb)).toHaveLength(1);

    // Sailing into range must make the cache plan from the new position.
    ship.move(game.ref(8, 11));
    executeTicks(game, 3);

    expect(attacker.units(UnitType.AtomBomb)).toHaveLength(0);
  });

  test("land-based SAMs still ignore the untargetable mid-flight segment", () => {
    const sam = defender.buildUnit(UnitType.SAMLauncher, game.ref(5, 5), {});
    game.addExecution(new SAMLauncherExecution(defender, null, sam));

    attacker.buildUnit(UnitType.AtomBomb, game.ref(5, 0), {
      targetTile: game.ref(5, 10),
      trajectory: [
        { tile: game.ref(5, 0), targetable: true },
        { tile: game.ref(5, 5), targetable: false },
        { tile: game.ref(5, 10), targetable: true },
      ],
    });

    executeTicks(game, 5);

    expect(attacker.units(UnitType.AtomBomb)).toHaveLength(1);
  });
});
