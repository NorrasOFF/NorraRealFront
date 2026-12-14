import {
  assignFleetFormation,
  fleetShipPriority,
} from "../../src/core/execution/FleetFormation";
import { HangarShipExecution } from "../../src/core/execution/HangarShipExecution";
import {
  Game,
  Player,
  PlayerInfo,
  PlayerType,
  Unit,
  UnitType,
} from "../../src/core/game/Game";
import { TileRef } from "../../src/core/game/GameMap";
import { setup } from "../util/Setup";
import { constructionExecution, executeTicks } from "../util/utils";

const OWNER_ID = "owner_id";

async function buildGame(): Promise<{ game: Game; player: Player }> {
  const game = await setup(
    "world",
    { instantBuild: true, startingGold: 100_000_000 },
    [new PlayerInfo("owner", PlayerType.Human, null, OWNER_ID)],
  );
  return { game, player: game.player(OWNER_ID) };
}

/** A land tile with at least one water neighbour, for a working Port. */
function findCoastalLand(game: Game): { land: TileRef; water: TileRef } {
  for (let y = 2; y < game.height() - 2; y += 3) {
    for (let x = 2; x < game.width() - 2; x += 3) {
      const land = game.ref(x, y);
      if (!game.isLand(land) || game.isImpassable(land)) continue;
      for (const neighbor of game.neighbors(land)) {
        if (game.isWater(neighbor)) return { land, water: neighbor };
      }
    }
  }
  throw new Error("no coastal land found");
}

/** A tile with plenty of open water around it. */
function findOpenWaterAnchor(game: Game, span = 40): TileRef {
  for (let y = span; y < game.height() - span; y += 37) {
    for (let x = span; x < game.width() - span; x += 37) {
      const tile = game.ref(x, y);
      if (!game.isWater(tile)) continue;
      let open = true;
      for (let dy = -span; dy <= span && open; dy += 11) {
        for (let dx = -span; dx <= span; dx += 11) {
          if (!game.isWater(game.ref(x + dx, y + dy))) {
            open = false;
            break;
          }
        }
      }
      if (open) return tile;
    }
  }
  throw new Error("no open water found");
}

function buildHangar(
  player: Player,
  tile: TileRef,
  level = 1,
  fleetId?: number,
): Unit {
  const hangar = player.buildUnit(UnitType.HangarShip, tile, {
    patrolTile: tile,
  });
  for (let i = 1; i < level; i++) hangar.increaseLevel();
  if (fleetId !== undefined) hangar.setFleetId(fleetId);
  return hangar;
}

function buildWarship(player: Player, tile: TileRef): Unit {
  return player.buildUnit(UnitType.Warship, tile, { patrolTile: tile });
}

function damage(ship: Unit, remainingHealth: number): void {
  ship.modifyHealth(remainingHealth - ship.health());
}

describe("Hangar Ship", () => {
  test("builds from a Port for a flat 3M gold and stops upgrading at level 4", async () => {
    const { game, player } = await buildGame();
    const info = game.unitInfo(UnitType.HangarShip);
    expect(info.maxHealth).toBe(1000);
    expect(info.upgradable).toBe(true);
    expect(info.maxLevel).toBe(4);

    const { land, water } = findCoastalLand(game);
    player.conquer(land);
    const port = player.buildUnit(UnitType.Port, land, {});
    expect(player.canBuild(UnitType.HangarShip, water)).not.toBe(false);

    // Flat price: the same for the first ship and for every later level.
    expect(info.cost(game, player)).toBe(3_000_000n);
    expect(info.cost(game, player, 3)).toBe(3_000_000n);
    expect(info.cost(game, player, 3)).toBe(info.cost(game, player));

    const hangar = player.buildUnit(UnitType.HangarShip, water, {
      patrolTile: water,
    });
    expect(hangar.maxHealth()).toBe(1000);
    expect(hangar.info().damage).toBeUndefined();
    expect(player.canBuild(UnitType.HangarShip, water)).toBe(port.tile());

    expect(player.canUpgradeUnit(hangar)).toBe(true);
    player.upgradeUnit(hangar);
    player.upgradeUnit(hangar);
    player.upgradeUnit(hangar);
    expect(hangar.level()).toBe(4);
    expect(player.canUpgradeUnit(hangar)).toBe(false);
  });

  test("spawns from a Port through ConstructionExecution", async () => {
    const { game, player } = await buildGame();
    const { land, water } = findCoastalLand(game);
    player.conquer(land);
    player.buildUnit(UnitType.Port, land, {});

    constructionExecution(
      game,
      player,
      game.x(water),
      game.y(water),
      UnitType.HangarShip,
    );

    const hangars = player.units(UnitType.HangarShip);
    expect(hangars).toHaveLength(1);
    expect(hangars[0].health()).toBe(1000);
    expect(hangars[0].isActive()).toBe(true);
  });

  test("heals the lowest-HP ships first, one per level, at 5 HP/tick", async () => {
    const { game, player } = await buildGame();
    const anchor = findOpenWaterAnchor(game);
    const hangar = buildHangar(player, anchor, 1, 1);
    game.addExecution(new HangarShipExecution(hangar));

    const low = buildWarship(
      player,
      game.ref(game.x(anchor) + 1, game.y(anchor)),
    );
    const high = buildWarship(
      player,
      game.ref(game.x(anchor), game.y(anchor) + 1),
    );
    damage(low, 400);
    damage(high, 500);

    executeTicks(game, 1); // initialize the Hangar execution
    const lowStart = low.health();
    const highStart = high.health();
    executeTicks(game, 10);

    expect(low.health() - lowStart).toBe(50);
    expect(high.health()).toBe(highStart);
  });

  test("level 2 heals exactly two ships per tick", async () => {
    const { game, player } = await buildGame();
    const anchor = findOpenWaterAnchor(game);
    const hangar = buildHangar(player, anchor, 2, 1);
    game.addExecution(new HangarShipExecution(hangar));

    const first = buildWarship(
      player,
      game.ref(game.x(anchor) + 1, game.y(anchor)),
    );
    const second = buildWarship(
      player,
      game.ref(game.x(anchor), game.y(anchor) + 1),
    );
    const third = buildWarship(
      player,
      game.ref(game.x(anchor) + 1, game.y(anchor) + 1),
    );
    damage(first, 400);
    damage(second, 500);
    damage(third, 600);

    executeTicks(game, 1);
    const before = [first, second, third].map((ship) => ship.health());
    executeTicks(game, 10);

    expect(first.health() - before[0]).toBe(50);
    expect(second.health() - before[1]).toBe(50);
    expect(third.health()).toBe(before[2]);
  });

  test("fleet healers leave formation and the fleet re-packs without them", async () => {
    const { game, player } = await buildGame();
    const anchor = findOpenWaterAnchor(game);
    const hangar = buildHangar(player, anchor, 1);
    const low = buildWarship(
      player,
      game.ref(game.x(anchor) + 2, game.y(anchor)),
    );
    const mid = buildWarship(
      player,
      game.ref(game.x(anchor), game.y(anchor) + 2),
    );
    const high = buildWarship(
      player,
      game.ref(game.x(anchor) + 2, game.y(anchor) + 2),
    );
    const fleet = [hangar, low, mid, high];
    for (const ship of fleet) ship.setFleetId(7);
    assignFleetFormation(game, fleet, anchor);

    damage(low, 300);
    damage(mid, 500);
    damage(high, 700);
    game.addExecution(new HangarShipExecution(hangar));
    executeTicks(game, 1); // init
    executeTicks(game, 1); // first heal tick

    // The lowest-HP ship is detached and paths to the Hangar tile.
    expect(low.warshipState().healingHangarId).toBe(hangar.id());
    expect(low.warshipState().formationBaseTile).toBeUndefined();
    expect(low.warshipState().patrolTile).toBe(hangar.tile());

    // The three remaining fleet ships are re-packed into distinct slots.
    const remaining = [hangar, mid, high];
    const slots = remaining.map(
      (ship) => ship.warshipState().formationBaseTile,
    );
    expect(slots.every((slot) => slot !== undefined)).toBe(true);
    expect(new Set(slots).size).toBe(remaining.length);

    // Once repaired the ship rejoins, and the next-lowest is detached.
    low.modifyHealth(low.maxHealth() - low.health());
    executeTicks(game, 1);

    expect(low.warshipState().healingHangarId).toBeUndefined();
    expect(low.warshipState().formationBaseTile).toBeDefined();
    expect(mid.warshipState().healingHangarId).toBe(hangar.id());
    expect(mid.warshipState().formationBaseTile).toBeUndefined();
    expect(high.warshipState().healingHangarId).toBeUndefined();
  });

  test("the Hangar takes the centre formation slot", async () => {
    const { game, player } = await buildGame();
    const anchor = findOpenWaterAnchor(game);
    const hangar = buildHangar(player, anchor);
    const sam = player.buildUnit(UnitType.MissileDefenseShip, anchor, {
      patrolTile: anchor,
    });
    const missile = player.buildUnit(UnitType.MissileShip, anchor, {
      patrolTile: anchor,
    });
    const warship = buildWarship(player, anchor);
    const ships = [warship, missile, sam, hangar];
    assignFleetFormation(game, ships, anchor);

    expect(fleetShipPriority(UnitType.HangarShip)).toBe(0);
    const distance = (ship: Unit): number =>
      game.manhattanDist(ship.warshipState().formationBaseTile!, anchor);
    const hangarDistance = distance(hangar);
    for (const ship of [warship, missile, sam]) {
      expect(hangarDistance).toBeLessThanOrEqual(distance(ship));
    }
    expect(hangarDistance).toBe(0);
  });
});
