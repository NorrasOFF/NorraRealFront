import { CreateFleetExecution } from "../../src/core/execution/CreateFleetExecution";
import { MoveWarshipExecution } from "../../src/core/execution/MoveWarshipExecution";
import { WarshipExecution } from "../../src/core/execution/WarshipExecution";
import {
  Game,
  Player,
  PlayerInfo,
  PlayerType,
  Unit,
  UnitType,
} from "../../src/core/game/Game";
import { GameImpl } from "../../src/core/game/GameImpl";
import { TileRef } from "../../src/core/game/GameMap";
import { GameUpdateType } from "../../src/core/game/GameUpdates";
import { setup } from "../util/Setup";
import { executeTicks } from "../util/utils";

const OWNER_ID = "owner_id";

async function buildFleetGame(): Promise<{ game: GameImpl; player: Player }> {
  const game = (await setup(
    "world",
    { infiniteGold: true, instantBuild: true },
    [new PlayerInfo("fleet owner", PlayerType.Human, "client_owner", OWNER_ID)],
  )) as GameImpl;
  return { game, player: game.player(OWNER_ID) };
}

/** A tile with plenty of open water around it, for formations and detours. */
function findOpenWaterAnchor(game: Game, span = 110): TileRef {
  const isAllWater = (x: number, y: number): boolean => {
    for (let dy = -span; dy <= span; dy += 11) {
      for (let dx = -span; dx <= span; dx += 11) {
        if (!game.isWater(game.ref(x + dx, y + dy))) return false;
      }
    }
    return true;
  };
  for (let y = span; y < game.height() - span; y += 23) {
    for (let x = span; x < game.width() - span; x += 23) {
      if (isAllWater(x, y)) return game.ref(x, y);
    }
  }
  throw new Error("no open water area found on the world test map");
}

function baseTile(ship: Unit): TileRef {
  const base = ship.warshipState().formationBaseTile;
  if (base === undefined) throw new Error("ship has no formation base tile");
  return base;
}

function createFleet(game: Game, player: Player, ships: Unit[]): number {
  game.addExecution(
    new CreateFleetExecution(
      player,
      ships.map((s) => s.id()),
    ),
  );
  executeTicks(game, 1);
  return ships[0].fleetId()!;
}

async function buildSettledFleet(): Promise<{
  game: GameImpl;
  player: Player;
  ships: Unit[];
  anchor: TileRef;
  bases: TileRef[];
}> {
  const { game, player } = await buildFleetGame();
  const anchor = findOpenWaterAnchor(game);
  const ships = Array.from({ length: 3 }, () =>
    player.buildUnit(UnitType.Warship, anchor, { patrolTile: anchor }),
  );
  createFleet(game, player, ships);
  for (const ship of ships) game.addExecution(new WarshipExecution(ship));
  // Let every ship sail to its tight formation slot.
  executeTicks(game, 200);
  return { game, player, ships, anchor, bases: ships.map(baseTile) };
}

function drainHashes(game: Game, ticks: number): number[] {
  const hashes: number[] = [];
  for (let i = 0; i < ticks; i++) {
    const updates = game.executeNextTick();
    for (const update of updates[GameUpdateType.Hash]) {
      hashes.push(update.hash);
    }
  }
  return hashes;
}

describe("partial fleet manual moves", () => {
  test("moving one ship sends it back to its formation slot", async () => {
    const { game, player, ships, bases } = await buildSettledFleet();

    for (let i = 0; i < ships.length; i++) {
      expect(ships[i].tile()).toBe(bases[i]);
    }

    const moved = ships[0];
    const formationSlot = bases[0];
    const manualTile = game.ref(
      game.x(formationSlot) + 25,
      game.y(formationSlot) + 25,
    );
    game.addExecution(
      new MoveWarshipExecution(player, [moved.id()], manualTile),
    );
    game.executeNextTick();

    expect(moved.warshipState().patrolTile).toBe(manualTile);
    expect(moved.warshipState().formationBaseTile).toBe(formationSlot);
    expect(moved.warshipState().returnToFormation).toBe(true);

    let arrived = false;
    for (let i = 0; i < 300 && !arrived; i++) {
      game.executeNextTick();
      arrived = moved.tile() === manualTile;
    }
    expect(arrived).toBe(true);

    let returned = false;
    for (let i = 0; i < 300 && !returned; i++) {
      game.executeNextTick();
      returned =
        moved.tile() === formationSlot &&
        moved.warshipState().returnToFormation !== true;
    }
    expect(returned).toBe(true);
    expect(moved.warshipState().patrolTile).toBe(formationSlot);

    // The rest of the fleet never left its slots.
    for (let i = 1; i < ships.length; i++) {
      expect(ships[i].tile()).toBe(bases[i]);
      expect(baseTile(ships[i])).toBe(bases[i]);
    }
  });

  test("moving the whole fleet re-anchors it permanently", async () => {
    const { game, player, ships, anchor, bases } = await buildSettledFleet();

    const newAnchor = game.ref(game.x(anchor) + 60, game.y(anchor) + 60);
    game.addExecution(
      new MoveWarshipExecution(
        player,
        ships.map((s) => s.id()),
        newAnchor,
      ),
    );
    game.executeNextTick();

    for (const ship of ships) {
      expect(ship.warshipState().returnToFormation).not.toBe(true);
    }
    const newBases = ships.map(baseTile);
    for (let i = 0; i < ships.length; i++) {
      expect(newBases[i]).not.toBe(bases[i]);
    }

    // Sail to the new slots and stay there; no temporary override remains.
    executeTicks(game, 300);
    for (let i = 0; i < ships.length; i++) {
      expect(ships[i].tile()).toBe(newBases[i]);
      expect(ships[i].warshipState().returnToFormation).not.toBe(true);
    }
    executeTicks(game, 300);
    for (let i = 0; i < ships.length; i++) {
      expect(baseTile(ships[i])).toBe(newBases[i]);
      expect(ships[i].tile()).toBe(newBases[i]);
    }
  });

  test("the hash changes only while the return flag is set", async () => {
    const { game, player } = await buildFleetGame();
    const anchor = findOpenWaterAnchor(game);
    const ship = player.buildUnit(UnitType.Warship, anchor, {
      patrolTile: anchor,
    });
    const before = ship.hash();

    ship.updateWarshipState({ returnToFormation: true });
    expect(ship.hash()).toBe((before + 1) | 0);

    ship.updateWarshipState({ returnToFormation: false });
    expect(ship.hash()).toBe(before);
  });

  test("a checkpoint captured mid-return replays to identical hashes", async () => {
    const { game, player, ships, bases } = await buildSettledFleet();

    const moved = ships[0];
    const formationSlot = bases[0];
    const manualTile = game.ref(
      game.x(formationSlot) + 25,
      game.y(formationSlot) + 25,
    );
    game.addExecution(
      new MoveWarshipExecution(player, [moved.id()], manualTile),
    );
    game.executeNextTick();

    // Reach the manual destination, then wait until the ship is travelling
    // back to its ordinary slot (the override has been cleared).
    let midReturn = false;
    for (let i = 0; i < 400 && !midReturn; i++) {
      game.executeNextTick();
      const state = moved.warshipState();
      midReturn =
        moved.tile() !== manualTile &&
        moved.tile() !== formationSlot &&
        state.returnToFormation !== true &&
        state.patrolTile === formationSlot;
    }
    expect(midReturn).toBe(true);

    const checkpoint = game.checkpoint();
    expect(checkpoint).toBeDefined();

    const expectedHashes = drainHashes(game, 150);
    expect(expectedHashes.length).toBeGreaterThan(0);

    const restored = await buildFleetGame();
    restored.game.restoreFromCheckpoint(checkpoint!);
    expect(drainHashes(restored.game, 150)).toEqual(expectedHashes);
  });
});
