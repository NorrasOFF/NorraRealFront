import { CreateFleetExecution } from "../../src/core/execution/CreateFleetExecution";
import { SetFleetFormationExecution } from "../../src/core/execution/SetFleetFormationExecution";
import { SpawnExecution } from "../../src/core/execution/SpawnExecution";
import { TransportShipExecution } from "../../src/core/execution/TransportShipExecution";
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
import { GameID } from "../../src/core/Schemas";
import { setup } from "../util/Setup";
import { executeTicks } from "../util/utils";

const gameID: GameID = "transport_fleet_escort";

interface BuiltGame {
  game: GameImpl;
  alpha: Player;
  beta: Player;
}

/**
 * Two spawned humans on the half-land/half-ocean map. Beta owns a shore tile on
 * the left coast, alpha owns a shore tile across the ocean, so beta can launch a
 * naval invasion at alpha.
 */
async function buildGame(): Promise<BuiltGame> {
  const game = (await setup("half_land_half_ocean", {
    infiniteGold: true,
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

  alpha.conquer(game.ref(7, 13));
  beta.conquer(game.ref(6, 1));
  beta.conquer(game.ref(7, 1));
  beta.conquer(game.ref(7, 2));

  return { game, alpha, beta };
}

function waterTilesNear(game: Game, anchor: TileRef, count: number): TileRef[] {
  const component = game.getWaterComponent(anchor);
  if (component === null) throw new Error("anchor is not on water");
  const result: TileRef[] = [];
  const anchorX = game.x(anchor);
  const anchorY = game.y(anchor);
  for (let r = 1; r < 20 && result.length < count; r++) {
    for (let dy = -r; dy <= r && result.length < count; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = anchorX + dx;
        const y = anchorY + dy;
        if (!game.isValidCoord(x, y)) continue;
        const tile = game.ref(x, y);
        if (tile === anchor) continue;
        if (!game.isWater(tile) || result.includes(tile)) continue;
        if (!game.hasWaterComponent(tile, component)) continue;
        result.push(tile);
        if (result.length >= count) break;
      }
    }
  }
  return result;
}

/** Build a fleet of `count` warships on the water next to `anchor`. */
function buildFleet(
  game: Game,
  player: Player,
  anchor: TileRef,
  count: number,
): { fleetId: number; ships: Unit[] } {
  const tiles = waterTilesNear(game, anchor, count);
  if (tiles.length < count) throw new Error("not enough water for the fleet");
  const ships = tiles.map((tile) =>
    player.buildUnit(UnitType.Warship, tile, { patrolTile: tile }),
  );
  game.addExecution(
    new CreateFleetExecution(
      player,
      ships.map((s) => s.id()),
    ),
  );
  executeTicks(game, 1);
  return { fleetId: ships[0].fleetId()!, ships };
}

function sendBoat(
  game: Game,
  attacker: Player,
  target: TileRef,
  escort: boolean,
  fleetId?: number,
  troops = 100,
) {
  game.addExecution(
    new TransportShipExecution(
      attacker,
      target,
      troops,
      escort,
      undefined,
      fleetId,
    ),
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

function chebyshev(game: Game, a: TileRef, b: TileRef): number {
  return Math.max(
    Math.abs(game.x(a) - game.x(b)),
    Math.abs(game.y(a) - game.y(b)),
  );
}

function baseTile(ship: Unit): TileRef {
  const base = ship.warshipState().formationBaseTile;
  if (base === undefined) throw new Error("ship has no formation base tile");
  return base;
}

function transportCheckpoint(game: Game): {
  kind: string;
  data: Record<string, unknown>;
} {
  const checkpoint = game.checkpoint!();
  expect(checkpoint).toBeDefined();
  const transport = checkpoint!.executions.find(
    (exec) => exec.kind === "transport_ship",
  );
  expect(transport).toBeDefined();
  return transport as { kind: string; data: Record<string, unknown> };
}

describe.each([
  { escort: false, label: "normal transport" },
  { escort: true, label: "armoured transport" },
])("fleet-escorted $label", ({ escort }) => {
  test("the chosen fleet follows and is forced into the tight formation", async () => {
    const { game, beta } = await buildGame();
    const dst = game.ref(7, 13);
    const src = beta.canBuild(UnitType.TransportShip, dst);
    expect(src).not.toBe(false);
    const { fleetId, ships } = buildFleet(game, beta, src as TileRef, 3);

    // Start out loose so the forced-tight result is observable.
    game.addExecution(new SetFleetFormationExecution(beta, fleetId, "loose"));
    executeTicks(game, 1);
    for (const ship of ships) {
      expect(ship.warshipState().fleetFormation).toBe("loose");
    }

    sendBoat(game, beta, dst, escort, fleetId);
    game.executeNextTick();

    const [boat] = beta.units(UnitType.TransportShip);
    expect(boat).toBeDefined();
    if (escort) {
      expect(boat.maxHealth()).toBe(1000);
    } else {
      // Without the armoured hull a normal transport still goes out.
      expect(boat.hasHealth()).toBe(false);
    }

    // The escort was accepted: the checkpoint keeps the fleet id and the fleet
    // was re-formed tight around the transport.
    expect(transportCheckpoint(game).data.fleetId).toBe(fleetId);
    for (const ship of ships) {
      expect(ship.warshipState().fleetFormation).toBe("tight");
      expect(chebyshev(game, baseTile(ship), boat.tile())).toBeLessThanOrEqual(
        25,
      );
    }
  });
});

describe("fleet escort follows the transport", () => {
  test("re-forms the fleet centre around every transport move", async () => {
    const { game, beta } = await buildGame();
    const dst = game.ref(7, 13);
    const src = beta.canBuild(UnitType.TransportShip, dst);
    expect(src).not.toBe(false);
    const { fleetId, ships } = buildFleet(game, beta, src as TileRef, 3);
    for (const ship of ships) game.addExecution(new WarshipExecution(ship));

    sendBoat(game, beta, dst, false, fleetId);
    game.executeNextTick();
    const [boat] = beta.units(UnitType.TransportShip);
    expect(boat).toBeDefined();

    const firstBases = ships.map(baseTile);
    const firstBoatTile = boat.tile();
    let moves = 0;
    let baseChanged = false;
    let shipMoved = false;
    const firstShipTiles = ships.map((s) => s.tile());

    for (let i = 0; i < 12; i++) {
      if (!boat.isActive()) break;
      const before = boat.tile();
      game.executeNextTick();
      if (!boat.isActive()) break;
      if (boat.tile() !== before) {
        moves++;
        // Every move re-anchors the formation on the transport's new tile.
        for (const ship of ships) {
          expect(ship.warshipState().fleetFormation).toBe("tight");
          expect(
            chebyshev(game, baseTile(ship), boat.tile()),
          ).toBeLessThanOrEqual(25);
        }
      }
      ships.forEach((ship, index) => {
        if (baseTile(ship) !== firstBases[index]) baseChanged = true;
        if (ship.tile() !== firstShipTiles[index]) shipMoved = true;
      });
    }

    expect(moves).toBeGreaterThanOrEqual(4);
    expect(boat.tile()).not.toBe(firstBoatTile);
    expect(baseChanged).toBe(true);
    expect(shipMoved).toBe(true);
  });
});

describe("fleet escort validation", () => {
  test("a foreign fleet id is ignored and never moves the other player's ships", async () => {
    const { game, alpha, beta } = await buildGame();
    const dst = game.ref(7, 13);
    const src = beta.canBuild(UnitType.TransportShip, dst);
    expect(src).not.toBe(false);

    // Alpha has a fleet in the same water; beta must not be able to use it.
    const foreign = buildFleet(game, alpha, src as TileRef, 2);
    // Give it a distinctive formation so any accidental re-form is visible.
    game.addExecution(
      new SetFleetFormationExecution(alpha, foreign.fleetId, "loose"),
    );
    executeTicks(game, 1);
    const originalBases = foreign.ships.map(baseTile);
    const originalTiles = foreign.ships.map((s) => s.tile());

    sendBoat(game, beta, dst, false, foreign.fleetId);
    game.executeNextTick();

    const [boat] = beta.units(UnitType.TransportShip);
    expect(boat).toBeDefined();
    expect(boat.hasHealth()).toBe(false);
    // Ignored: no fleet recorded, no foreign ship touched.
    expect(transportCheckpoint(game).data.fleetId).toBeUndefined();
    foreign.ships.forEach((ship, index) => {
      expect(ship.tile()).toBe(originalTiles[index]);
      expect(baseTile(ship)).toBe(originalBases[index]);
      expect(ship.warshipState().fleetFormation).toBe("loose");
    });
  });

  test("an unknown fleet id degrades to a normal transport", async () => {
    const { game, beta } = await buildGame();
    const dst = game.ref(7, 13);
    sendBoat(game, beta, dst, true, 987654321);
    game.executeNextTick();

    const [boat] = beta.units(UnitType.TransportShip);
    expect(boat).toBeDefined();
    // The armoured hull is still the player's choice; the invalid fleet is
    // simply ignored.
    expect(boat.maxHealth()).toBe(1000);
    expect(transportCheckpoint(game).data.fleetId).toBeUndefined();
  });
});

describe("fleet escort checkpoints", () => {
  test("restores the fleet id and replays identically", async () => {
    const { game, beta } = await buildGame();
    const dst = game.ref(7, 13);
    const src = beta.canBuild(UnitType.TransportShip, dst);
    expect(src).not.toBe(false);
    const { fleetId, ships } = buildFleet(game, beta, src as TileRef, 3);
    for (const ship of ships) game.addExecution(new WarshipExecution(ship));

    sendBoat(game, beta, dst, false, fleetId);
    executeTicks(game, 4);

    const checkpoint = game.checkpoint!();
    expect(checkpoint).toBeDefined();
    const transport = checkpoint!.executions.find(
      (exec) => exec.kind === "transport_ship",
    );
    expect((transport!.data as { fleetId?: number }).fleetId).toBe(fleetId);

    const expectedHashes = drainHashes(game, 20);
    expect(expectedHashes.length).toBeGreaterThan(0);

    const restored = await buildGame();
    restored.game.restoreFromCheckpoint(checkpoint!);
    expect(drainHashes(restored.game, 20)).toEqual(expectedHashes);
  });
});
