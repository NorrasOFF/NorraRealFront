import { ShellExecution } from "../../src/core/execution/ShellExecution";
import {
  Game,
  Player,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "../../src/core/game/Game";
import { setup } from "../util/Setup";

const coastX = 7;

describe("Warship shell speed", () => {
  let game: Game;
  let player1: Player;
  let player2: Player;

  beforeEach(async () => {
    game = await setup(
      "half_land_half_ocean",
      { infiniteGold: true, instantBuild: true },
      [
        new PlayerInfo("attacker", PlayerType.Human, null, "player_1_id"),
        new PlayerInfo("defender", PlayerType.Human, null, "player_2_id"),
      ],
    );
    player1 = game.player("player_1_id");
    player2 = game.player("player_2_id");
  });

  test("shells travel 3 tiles per tick", () => {
    expect(game.config().warshipShellSpeed()).toBe(3);

    const spawn = game.ref(coastX + 1, 10);
    const shooter = player1.buildUnit(UnitType.Warship, spawn, {
      patrolTile: spawn,
    });
    const target = player2.buildUnit(
      UnitType.Warship,
      game.ref(coastX + 8, 10),
      { patrolTile: game.ref(coastX + 8, 10) },
    );

    const shell = new ShellExecution(spawn, player1, shooter, target);
    shell.init(game, game.ticks());
    shell.tick(game.ticks());

    const shellUnit = game.units(UnitType.Shell)[0];
    expect(shellUnit).toBeDefined();
    // One tick should cover exactly 3 tiles of the (horizontal) route.
    expect(game.manhattanDist(spawn, shellUnit.tile())).toBe(3);
  });
});
