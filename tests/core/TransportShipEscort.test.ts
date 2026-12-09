import { vi } from "vitest";
import { SpawnExecution } from "../../src/core/execution/SpawnExecution";
import { TransportShipExecution } from "../../src/core/execution/TransportShipExecution";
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

function sendBoat(
  game: Game,
  attacker: Player,
  target: number,
  escort: boolean,
  troops = 100,
) {
  game.addExecution(
    new TransportShipExecution(attacker, target, troops, escort),
  );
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
  test("is one transport with a warship hull, and warns the target", async () => {
    const { game, alpha, beta } = await buildGame();
    sendBoat(game, beta, game.ref(7, 13), true, 100);

    const updates = game.executeNextTick();

    const transports = beta.units(UnitType.TransportShip);
    expect(transports).toHaveLength(1);
    // No separate escort unit: the boat itself is the escort.
    expect(beta.units(UnitType.Warship)).toHaveLength(0);

    const transport = transports[0];
    expect(transport.troops()).toBe(100);
    expect(transport.targetTile()).not.toBeUndefined();
    expect(transport.hasHealth()).toBe(true);
    expect(transport.maxHealth()).toBe(1000);
    expect(transport.health()).toBe(1000);

    // The defender gets the regular naval-invasion warning, pointing at the
    // transport, with the attacking troop count.
    const incoming = updates[
      GameUpdateType.UnitIncoming
    ] as UnitIncomingUpdate[];
    const warning = incoming.find(
      (u) => u.messageType === MessageType.NAVAL_INVASION_INBOUND,
    );
    expect(warning).toBeDefined();
    expect(warning!.unitID).toBe(transport.id());
    expect(warning!.playerID).toBe(alpha.smallID());
    expect(warning!.message).toBe("events_display.naval_invasion_inbound");
  });

  test("survives several shells and is destroyed with its troops", async () => {
    const { game, beta } = await buildGame();
    sendBoat(game, beta, game.ref(7, 13), true, 100);
    game.executeNextTick();

    const transport = beta.units(UnitType.TransportShip)[0];
    transport.modifyHealth(-300);
    expect(transport.isActive()).toBe(true);
    expect(transport.health()).toBe(700);

    transport.modifyHealth(-700);
    expect(transport.isActive()).toBe(false);
    expect(beta.units(UnitType.TransportShip)).toHaveLength(0);

    // The TransportShipExecution notices the lost hull on the next tick and
    // stops; there is no separate escort left behind.
    expect(() => game.executeNextTick()).not.toThrow();
  });

  test("ordinary boats keep the one-shot hull", async () => {
    const { game, beta } = await buildGame();
    sendBoat(game, beta, game.ref(7, 13), false, 100);
    game.executeNextTick();

    const transport = beta.units(UnitType.TransportShip)[0];
    expect(transport.hasHealth()).toBe(false);
    expect(transport.maxHealth()).toBe(1);

    transport.modifyHealth(-1);
    expect(transport.isActive()).toBe(false);
  });

  test("charges the warship hull cost exactly once", async () => {
    const { game, beta } = await buildGame(false);
    beta.addGold(2_000_000n);

    const warshipCost = game.unitInfo(UnitType.Warship).cost(game, beta);
    const removeGold = vi.spyOn(beta, "removeGold");

    sendBoat(game, beta, game.ref(7, 13), true, 100);
    game.executeNextTick();

    const paid = removeGold.mock.calls.reduce((sum, [gold]) => sum + gold, 0n);
    expect(paid).toBe(warshipCost);
    expect(beta.units(UnitType.TransportShip)).toHaveLength(1);
    expect(beta.units(UnitType.Warship)).toHaveLength(0);
  });

  test("floors boat troops and rejects empty or sub-unit launches", async () => {
    const { game, beta } = await buildGame();
    sendBoat(game, beta, game.ref(7, 13), false, 0.9);
    executeTicks(game, 1);
    expect(beta.units(UnitType.TransportShip)).toHaveLength(0);

    sendBoat(game, beta, game.ref(7, 13), false, 10.9);
    executeTicks(game, 1);
    const [boat] = beta.units(UnitType.TransportShip);
    expect(boat.troops()).toBe(10);
  });

  test("the armoured hull survives a checkpoint and replays identically", async () => {
    const { game, beta } = await buildGame();
    sendBoat(game, beta, game.ref(7, 13), true, 100);
    executeTicks(game, 4);

    expect(game.units(UnitType.TransportShip)).toHaveLength(1);

    const checkpoint = game.checkpoint();
    expect(checkpoint).toBeDefined();
    const expectedHashes = drainHashes(game, 30);
    expect(expectedHashes.length).toBeGreaterThan(0);

    const { game: restored } = await buildGame();
    restored.restoreFromCheckpoint(checkpoint!);

    const restoredTransport = restored.units(UnitType.TransportShip)[0];
    expect(restoredTransport).toBeDefined();
    expect(restoredTransport.hasHealth()).toBe(true);
    expect(restoredTransport.maxHealth()).toBe(1000);

    const actualHashes = drainHashes(restored, 30);
    expect(actualHashes).toEqual(expectedHashes);
  });
});
