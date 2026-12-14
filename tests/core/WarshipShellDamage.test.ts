import { DefensePostExecution } from "../../src/core/execution/DefensePostExecution";
import { ShellExecution } from "../../src/core/execution/ShellExecution";
import { WarshipExecution } from "../../src/core/execution/WarshipExecution";
import {
  Game,
  Player,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "../../src/core/game/Game";
import { setup } from "../util/Setup";

const coastX = 7;

describe("Warship shell damage", () => {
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

  function fullDamageRange(): { min: number; max: number } {
    const baseDamage = game.config().unitInfo(UnitType.Shell).damage ?? 250;
    return {
      min: Math.round((baseDamage / 250) * 200),
      max: Math.round((baseDamage / 250) * 300),
    };
  }

  test("per-execution damage percent defaults to 100 and scales the roll", () => {
    const target = player2.buildUnit(
      UnitType.Warship,
      game.ref(coastX + 5, 10),
      { patrolTile: game.ref(coastX + 5, 10) },
    );
    const shooter = player1.buildUnit(UnitType.Warship, game.ref(coastX, 10), {
      patrolTile: game.ref(coastX, 10),
    });

    const full = new ShellExecution(
      game.ref(coastX, 10),
      player1,
      shooter,
      target,
    );
    const explicitFull = new ShellExecution(
      game.ref(coastX, 10),
      player1,
      shooter,
      target,
      undefined,
      100,
    );
    const half = new ShellExecution(
      game.ref(coastX, 10),
      player1,
      shooter,
      target,
      undefined,
      50,
    );

    full.init(game, game.ticks());
    explicitFull.init(game, game.ticks());
    half.init(game, game.ticks());

    const fullDamage = full.getEffectOnTargetForTesting();
    expect(explicitFull.getEffectOnTargetForTesting()).toBe(fullDamage);
    expect(half.getEffectOnTargetForTesting()).toBe(Math.round(fullDamage / 2));
  });

  test("warship-fired shells deal half damage", () => {
    player1.buildUnit(UnitType.Port, game.ref(coastX, 10), {});

    const warship = player1.buildUnit(
      UnitType.Warship,
      game.ref(coastX + 1, 10),
      { patrolTile: game.ref(coastX + 1, 10) },
    );
    const target = player2.buildUnit(
      UnitType.Warship,
      game.ref(coastX + 2, 10),
      { patrolTile: game.ref(coastX + 2, 10) },
    );
    const initialHealth = target.health();

    warship.setTargetUnit(target);
    game.addExecution(new WarshipExecution(warship));

    let damage = -1;
    for (let attempt = 0; attempt < 100 && damage < 0; attempt++) {
      const before = target.health();
      game.executeNextTick();
      const after = target.health();
      if (after < before) {
        damage = before - after;
        target.modifyHealth(-(before - initialHealth));
      }
    }

    const full = fullDamageRange();
    expect(damage).toBeGreaterThanOrEqual(Math.round(full.min / 2));
    expect(damage).toBeLessThanOrEqual(Math.round(full.max / 2));
  });

  test("defence-post shells keep full damage", () => {
    player1.conquer(game.ref(coastX, 5));
    const spawn = player1.canBuild(UnitType.DefensePost, game.ref(coastX, 5));
    if (spawn === false) {
      throw new Error("Unable to build defense post for test");
    }
    const defensePostUnit = player1.buildUnit(UnitType.DefensePost, spawn, {});
    const defensePost = new DefensePostExecution(defensePostUnit);
    defensePost.init(game, game.ticks());

    const target = player2.buildUnit(
      UnitType.Warship,
      game.ref(coastX + 1, 10),
      { patrolTile: game.ref(coastX + 1, 10) },
    );
    const initialHealth = target.health();

    // Defence posts no longer auto-acquire targets (and their tick does not
    // call shoot), so drive the same internal shoot path directly. This
    // exercises the ShellExecution the defence post constructs.
    defensePost["target"] = target;
    defensePost["lastShellAttack"] = -1000; // bypass the attack-rate cooldown
    defensePost["shoot"]();

    let damage = -1;
    for (let attempt = 0; attempt < 100 && damage < 0; attempt++) {
      const before = target.health();
      game.executeNextTick();
      const after = target.health();
      if (after < before) {
        damage = before - after;
        target.modifyHealth(-(before - initialHealth));
      }
    }

    const full = fullDamageRange();
    expect(damage).toBeGreaterThanOrEqual(full.min);
    expect(damage).toBeLessThanOrEqual(full.max);
  });
});
