import { vi } from "vitest";
import { SpawnExecution } from "../../src/core/execution/SpawnExecution";
import { TransportShipExecution } from "../../src/core/execution/TransportShipExecution";
import { WarshipExecution } from "../../src/core/execution/WarshipExecution";
import {
  Game,
  MessageType,
  Player,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "../../src/core/game/Game";
import { GameImpl } from "../../src/core/game/GameImpl";
import {
  GameUpdateType,
  UnitIncomingUpdate,
} from "../../src/core/game/GameUpdates";
import { GameID } from "../../src/core/Schemas";
import { setup } from "../util/Setup";
import { executeTicks } from "../util/utils";

const gameID: GameID = "transport_escort";

interface BuiltGame {
  game: GameImpl;
  alpha: Player;
  beta: Player;
}

/**
 * Two spawned human players on the half-land/half-ocean map. Beta gets a
 * coastal foothold on the left shore and alpha owns a shore tile across the
 * water, so beta can send an escort invasion at alpha.
 */
async function buildGame(infiniteGold = true): Promise<BuiltGame> {
  const game = (await setup("half_land_half_ocean", {
    infiniteGold,
    instantBuild: true,
    infiniteTroops: true,
  })) as GameImpl;

  const alphaInfo = new PlayerInfo(
    "alpha",
    PlayerType.Human,
    "client_alpha",
    "alpha_id",
  );
  const betaInfo = new PlayerInfo(
    "beta",
    PlayerType.Human,
    "client_beta",
    "beta_id",
  );
  game.addPlayer(alphaInfo);
  game.addPlayer(betaInfo);

  game.addExecution(
    new SpawnExecution(
      gameID,
      game.player(alphaInfo.id).info(),
      game.ref(0, 0),
    ),
    new SpawnExecution(
      gameID,
      game.player(betaInfo.id).info(),
      game.ref(0, 15),
    ),
  );
  executeTicks(game, 2);

  const alpha = game.player(alphaInfo.id);
  const beta = game.player(betaInfo.id);

  // Alpha's landing shore across the water.
  alpha.conquer(game.ref(7, 13));
  // Beta's own coastal foothold on the same water body.
  beta.conquer(game.ref(6, 1));
  beta.conquer(game.ref(7, 1));
  beta.conquer(game.ref(7, 2));

  return { game, alpha, beta };
}

function sendEscort(
  game: Game,
  attacker: Player,
  target: number,
  troops = 100,
) {
  game.addExecution(new TransportShipExecution(attacker, target, troops, true));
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

describe("escorted naval invasion", () => {
  test("sends a normal transport plus a warship escort and warns the target", async () => {
    const { game, alpha, beta } = await buildGame();
    sendEscort(game, beta, game.ref(7, 13), 100);

    const updates = game.executeNextTick();

    const transports = beta.units(UnitType.TransportShip);
    const warships = beta.units(UnitType.Warship);
    expect(transports).toHaveLength(1);
    expect(warships).toHaveLength(1);

    const transport = transports[0];
    expect(transport.troops()).toBe(100);
    // The transport carries the standard destination used by the boat attack
    // UI / motion plan, unlike the old warship-as-boat escort.
    expect(transport.targetTile()).not.toBeUndefined();

    // The defender gets the regular naval-invasion warning, pointing at the
    // transport (not a warship), with the attacking troop count.
    const incoming = updates[
      GameUpdateType.UnitIncoming
    ] as UnitIncomingUpdate[];
    const warning = incoming.find(
      (u) => u.messageType === MessageType.NAVAL_INVASION_INBOUND,
    );
    expect(warning).toBeDefined();
    expect(warning!.unitID).toBe(transport.id());
    expect(warning!.playerID).toBe(alpha.smallID());
    expect(warning!.message).toContain("Naval invasion incoming");
    expect(warning!.message).not.toContain("(0)");
  });

  test("the escort warship moves under its own WarshipExecution", async () => {
    const { game, beta } = await buildGame();
    sendEscort(game, beta, game.ref(7, 13), 100);
    // First tick initialises the invasion and spawns the warship unit; the
    // second is the transport's first tick, which registers the escort's
    // WarshipExecution.
    game.executeNextTick();
    game.executeNextTick();

    expect(
      game
        .executions()
        .some((e) => e instanceof WarshipExecution && e.isActive()),
    ).toBe(true);

    const warship = beta.units(UnitType.Warship)[0];
    const startTile = warship.tile();
    executeTicks(game, 5);

    expect(warship.isActive()).toBe(true);
    expect(warship.tile()).not.toBe(startTile);
    // Only a real WarshipExecution moves it; the transport execution never
    // calls move() on the escort.
    expect(beta.units(UnitType.TransportShip)[0].tile()).not.toBe(startTile);
  });

  test("charges the warship cost exactly once", async () => {
    const { game, beta } = await buildGame(false);
    beta.addGold(2_000_000n);

    const warshipCost = game.unitInfo(UnitType.Warship).cost(game, beta);
    const removeGold = vi.spyOn(beta, "removeGold");

    sendEscort(game, beta, game.ref(7, 13), 100);
    game.executeNextTick();

    const paid = removeGold.mock.calls.reduce((sum, [gold]) => sum + gold, 0n);
    expect(paid).toBe(warshipCost);
    expect(beta.units(UnitType.TransportShip)).toHaveLength(1);
    expect(beta.units(UnitType.Warship)).toHaveLength(1);
  });

  test("escort invasion survives a checkpoint and replays identically", async () => {
    const { game, beta } = await buildGame();
    sendEscort(game, beta, game.ref(7, 13), 100);
    executeTicks(game, 4);

    expect(game.units(UnitType.TransportShip)).toHaveLength(1);
    expect(game.units(UnitType.Warship)).toHaveLength(1);

    const checkpoint = game.checkpoint();
    expect(checkpoint).toBeDefined();
    const expectedHashes = drainHashes(game, 30);
    expect(expectedHashes.length).toBeGreaterThan(0);

    const { game: restored } = await buildGame();
    restored.restoreFromCheckpoint(checkpoint!);

    expect(restored.units(UnitType.TransportShip)).toHaveLength(1);
    expect(restored.units(UnitType.Warship)).toHaveLength(1);

    const actualHashes = drainHashes(restored, 30);
    expect(actualHashes).toEqual(expectedHashes);
  });

  test("a checkpoint taken before the escort execution starts still restores it", async () => {
    const { game, beta } = await buildGame();
    sendEscort(game, beta, game.ref(7, 13), 100);
    // Init tick only: the warship unit exists but its WarshipExecution has not
    // been registered yet.
    game.executeNextTick();

    expect(game.units(UnitType.Warship)).toHaveLength(1);
    expect(
      game
        .executions()
        .some((e) => e instanceof WarshipExecution && e.isActive()),
    ).toBe(false);

    const checkpoint = game.checkpoint();
    expect(checkpoint).toBeDefined();
    const expectedHashes = drainHashes(game, 30);
    expect(expectedHashes.length).toBeGreaterThan(0);

    const { game: restored } = await buildGame();
    restored.restoreFromCheckpoint(checkpoint!);
    expect(restored.units(UnitType.Warship)).toHaveLength(1);

    const actualHashes = drainHashes(restored, 30);
    expect(actualHashes).toEqual(expectedHashes);
  });
});
