import { CreateFleetExecution } from "../../src/core/execution/CreateFleetExecution";
import { fleetShipPriority } from "../../src/core/execution/FleetFormation";
import {
  Game,
  MAX_FLEET_SIZE,
  Player,
  PlayerInfo,
  PlayerType,
  Unit,
  UnitType,
} from "../../src/core/game/Game";
import { TileRef } from "../../src/core/game/GameMap";
import { setup } from "../util/Setup";

const OWNER_ID = "owner_id";

async function buildCapGame(): Promise<{ game: Game; player: Player }> {
  const game = await setup(
    "world",
    { infiniteGold: true, instantBuild: true },
    [new PlayerInfo("owner", PlayerType.Human, null, OWNER_ID)],
  );
  return { game, player: game.player(OWNER_ID) };
}

/** A tile with plenty of open water around it, for a 6x6 tight formation. */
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

function buildShips(
  player: Player,
  type: UnitType,
  anchor: TileRef,
  count: number,
): Unit[] {
  return Array.from({ length: count }, () =>
    player.buildUnit(type, anchor, { patrolTile: anchor }),
  );
}

function createFleet(game: Game, player: Player, ships: Unit[]): void {
  new CreateFleetExecution(
    player,
    ships.map((s) => s.id()),
  ).init(game);
}

describe("fleet cap", () => {
  test("MAX_FLEET_SIZE is 30, so FleetDisplay shows x/30", () => {
    expect(MAX_FLEET_SIZE).toBe(30);
  });

  test("a 31-ship selection creates a 30-ship fleet and omits a warship", async () => {
    const { game, player } = await buildCapGame();
    const anchor = findOpenWaterAnchor(game);
    const warships = buildShips(player, UnitType.Warship, anchor, 31);

    // Reversed selection order: the tie-break is ascending id, not input order.
    createFleet(game, player, [...warships].reverse());

    const inFleet = warships.filter((w) => w.fleetId() !== undefined);
    expect(inFleet).toHaveLength(30);
    const fleetId = inFleet[0].fleetId();
    expect(new Set(inFleet.map((w) => w.fleetId()))).toEqual(
      new Set([fleetId]),
    );

    // Ascending id is the within-priority rule, so the last-built warship loses.
    expect(warships[30].fleetId()).toBeUndefined();
    expect(inFleet).not.toContain(warships[30]);
  });

  test("priority keeps SAMs and missile ships over warships", async () => {
    const { game, player } = await buildCapGame();
    const anchor = findOpenWaterAnchor(game);
    const warships = buildShips(player, UnitType.Warship, anchor, 30);
    const sams = buildShips(player, UnitType.MissileDefenseShip, anchor, 2);
    const missiles = buildShips(player, UnitType.MissileShip, anchor, 1);

    // 33 selected; only 30 fit.
    createFleet(game, player, [...warships, ...sams, ...missiles].reverse());

    for (const ship of [...sams, ...missiles]) {
      expect(ship.fleetId()).toBeDefined();
    }

    const fleetWarships = warships.filter((w) => w.fleetId() !== undefined);
    expect(fleetWarships).toHaveLength(27);
    // The three highest warship ids are dropped, one per remaining slot.
    expect(warships.slice(27).every((w) => w.fleetId() === undefined)).toBe(
      true,
    );

    const fleetMembers = player
      .units(
        UnitType.Warship,
        UnitType.MissileShip,
        UnitType.MissileDefenseShip,
      )
      .filter((u) => u.fleetId() !== undefined);
    expect(fleetMembers).toHaveLength(MAX_FLEET_SIZE);
    expect(fleetMembers).toHaveLength(30);
  });

  test("fleetShipPriority orders Hangar > SAM > missile > warship", () => {
    expect(fleetShipPriority(UnitType.HangarShip)).toBe(0);
    expect(fleetShipPriority(UnitType.MissileDefenseShip)).toBe(1);
    expect(fleetShipPriority(UnitType.MissileShip)).toBe(2);
    expect(fleetShipPriority(UnitType.Warship)).toBe(3);
  });
});
