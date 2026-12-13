import { CreateFleetExecution } from "../../src/core/execution/CreateFleetExecution";
import {
  assignFleetFormation,
  formationSpacing,
  LOOSE_FORMATION_SPACING,
  LOOSE_VEER_RADIUS,
  pickLooseVeerTile,
} from "../../src/core/execution/FleetFormation";
import { SetFleetFormationExecution } from "../../src/core/execution/SetFleetFormationExecution";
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
import { PseudoRandom } from "../../src/core/PseudoRandom";
import { setup } from "../util/Setup";
import { executeTicks } from "../util/utils";

const OWNER_ID = "owner_id";
const OTHER_ID = "other_id";

async function buildFleetGame(): Promise<{
  game: GameImpl;
  player: Player;
  other: Player;
}> {
  const game = (await setup(
    "world",
    { infiniteGold: true, instantBuild: true },
    [
      new PlayerInfo("fleet owner", PlayerType.Human, "client_owner", OWNER_ID),
      new PlayerInfo("other", PlayerType.Human, "client_other", OTHER_ID),
    ],
  )) as GameImpl;
  return {
    game,
    player: game.player(OWNER_ID),
    other: game.player(OTHER_ID),
  };
}

/** A tile with plenty of open water around it, for wide (loose) formations. */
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

function buildShips(player: Player, anchor: TileRef, count: number): Unit[] {
  return Array.from({ length: count }, () =>
    player.buildUnit(UnitType.Warship, anchor, { patrolTile: anchor }),
  );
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

describe("fleet formations", () => {
  test("tight keeps the historical 15-tile spacing; loose triples it", async () => {
    const { game, player } = await buildFleetGame();
    const anchor = findOpenWaterAnchor(game);
    const ships = buildShips(player, anchor, 9);

    assignFleetFormation(game, ships, anchor, "tight");
    expect(formationSpacing("tight")).toBe(15);
    expect(formationSpacing("loose")).toBe(LOOSE_FORMATION_SPACING);
    expect(LOOSE_FORMATION_SPACING).toBe(45);

    const tightOffsets = new Set(
      ships.map((s) => {
        expect(s.warshipState().fleetFormation).toBe("tight");
        const base = baseTile(s);
        return `${game.x(base) - game.x(anchor)},${game.y(base) - game.y(anchor)}`;
      }),
    );
    const expectedTight = new Set<string>();
    for (const dx of [-15, 0, 15]) {
      for (const dy of [-15, 0, 15]) expectedTight.add(`${dx},${dy}`);
    }
    expect(tightOffsets).toEqual(expectedTight);

    assignFleetFormation(game, ships, anchor, "loose");
    const looseOffsets = new Set(
      ships.map((s) => {
        expect(s.warshipState().fleetFormation).toBe("loose");
        const base = baseTile(s);
        return `${game.x(base) - game.x(anchor)},${game.y(base) - game.y(anchor)}`;
      }),
    );
    const expectedLoose = new Set<string>();
    for (const dx of [-45, 0, 45]) {
      for (const dy of [-45, 0, 45]) expectedLoose.add(`${dx},${dy}`);
    }
    expect(looseOffsets).toEqual(expectedLoose);
  });

  test("loose veer targets stay a few tiles from the ordinary slot", async () => {
    const { game, player } = await buildFleetGame();
    const anchor = findOpenWaterAnchor(game);
    const ship = buildShips(player, anchor, 1)[0];
    assignFleetFormation(game, [ship], anchor, "loose");
    const base = baseTile(ship);
    const component = game.getWaterComponent(base);
    const random = new PseudoRandom(1234);

    let targets = 0;
    for (let i = 0; i < 200; i++) {
      const tile = pickLooseVeerTile(game, base, random);
      if (tile === undefined) continue;
      targets++;
      expect(tile).not.toBe(base);
      expect(game.isWater(tile)).toBe(true);
      expect(chebyshev(game, tile, base)).toBeLessThanOrEqual(
        LOOSE_VEER_RADIUS,
      );
      if (component !== null) {
        expect(game.hasWaterComponent(tile, component)).toBe(true);
      }
    }
    // Open water: every attempt must find a legal wander tile.
    expect(targets).toBe(200);
  });

  test("the fleet formation intent re-forms a fleet around its centroid", async () => {
    const { game, player, other } = await buildFleetGame();
    const anchor = findOpenWaterAnchor(game);
    const ships = buildShips(player, anchor, 4);
    const fleetId = createFleet(game, player, ships);

    for (const ship of ships) {
      expect(ship.fleetId()).toBe(fleetId);
      expect(ship.warshipState().fleetFormation).toBe("tight");
    }

    game.addExecution(new SetFleetFormationExecution(player, fleetId, "loose"));
    executeTicks(game, 1);

    for (const ship of ships) {
      expect(ship.warshipState().fleetFormation).toBe("loose");
      // Loose slots are 45 tiles apart, so the outermost ships are further
      // from the anchor than any tight slot could be.
      expect(chebyshev(game, baseTile(ship), anchor)).toBeLessThanOrEqual(45);
    }
    expect(
      Math.max(...ships.map((s) => chebyshev(game, baseTile(s), anchor))),
    ).toBeGreaterThan(15);

    // A foreign player toggling the same fleet id changes nothing.
    game.addExecution(new SetFleetFormationExecution(other, fleetId, "tight"));
    executeTicks(game, 1);
    for (const ship of ships) {
      expect(ship.warshipState().fleetFormation).toBe("loose");
    }
  });

  test("tight ships stay on their slot; loose ships veer around it", async () => {
    const { game, player } = await buildFleetGame();
    const anchor = findOpenWaterAnchor(game);
    const ships = buildShips(player, anchor, 2);
    const fleetId = createFleet(game, player, ships);
    for (const ship of ships) game.addExecution(new WarshipExecution(ship));

    // Tight: sail to the slot and stay exactly on it.
    executeTicks(game, 160);
    for (const ship of ships) {
      expect(ship.tile()).toBe(baseTile(ship));
    }
    executeTicks(game, 300);
    for (const ship of ships) {
      expect(ship.tile()).toBe(baseTile(ship));
    }

    // Loose: re-form wider, then wander within a few tiles of the new slot.
    game.addExecution(new SetFleetFormationExecution(player, fleetId, "loose"));
    executeTicks(game, 400);
    const bases = ships.map((s) => baseTile(s));
    const widest = Math.max(
      ...ships.map((s) => chebyshev(game, baseTile(s), anchor)),
    );
    expect(widest).toBeGreaterThan(30);

    let veered = 0;
    let maxDeviation = 0;
    for (let i = 0; i < 1200; i++) {
      game.executeNextTick();
      for (let j = 0; j < ships.length; j++) {
        const deviation = chebyshev(game, ships[j].tile(), bases[j]);
        maxDeviation = Math.max(maxDeviation, deviation);
        if (ships[j].tile() !== bases[j]) veered++;
      }
    }
    expect(veered).toBeGreaterThan(0);
    expect(maxDeviation).toBeLessThanOrEqual(LOOSE_VEER_RADIUS + 2);

    // Back to tight: rigid again, exactly on the (re-formed) slots.
    game.addExecution(new SetFleetFormationExecution(player, fleetId, "tight"));
    executeTicks(game, 220);
    for (const ship of ships) {
      expect(ship.warshipState().fleetFormation).toBe("tight");
      expect(ship.tile()).toBe(baseTile(ship));
    }
  });

  test("a loose fleet resumes deterministically from a checkpoint", async () => {
    const { game, player } = await buildFleetGame();
    const anchor = findOpenWaterAnchor(game);
    const ships = buildShips(player, anchor, 3);
    const fleetId = createFleet(game, player, ships);
    for (const ship of ships) game.addExecution(new WarshipExecution(ship));
    game.addExecution(new SetFleetFormationExecution(player, fleetId, "loose"));
    // Let the ships spread out and wander for a while before capturing.
    executeTicks(game, 400);

    const checkpoint = game.checkpoint();
    expect(checkpoint).toBeDefined();

    const drainHashes = (g: Game, ticks: number): number[] => {
      const hashes: number[] = [];
      for (let i = 0; i < ticks; i++) {
        const updates = g.executeNextTick();
        for (const update of updates[GameUpdateType.Hash])
          hashes.push(update.hash);
      }
      return hashes;
    };

    const expectedHashes = drainHashes(game, 120);
    expect(expectedHashes.length).toBeGreaterThan(0);

    const restored = await buildFleetGame();
    restored.game.restoreFromCheckpoint(checkpoint!);
    expect(drainHashes(restored.game, 120)).toEqual(expectedHashes);
  });
});
