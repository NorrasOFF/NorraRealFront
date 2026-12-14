import {
  TradeShipExecution,
  TradeShipExecutionCheckpoint,
} from "../../src/core/execution/TradeShipExecution";
import { Game, Player, Unit } from "../../src/core/game/Game";
import { PathStatus } from "../../src/core/pathfinding/types";
import { setup } from "../util/Setup";

describe("TradeShipExecution speed", () => {
  let game: Game;
  let origOwner: Player;
  let dstOwner: Player;
  let srcPort: Unit;
  let dstPort: Unit;
  let tradeShip: Unit;
  let execution: TradeShipExecution;

  beforeEach(async () => {
    game = await setup("ocean_and_land", {
      infiniteGold: true,
      instantBuild: true,
    });
    game.displayMessage = vi.fn();

    origOwner = {
      canBuild: vi.fn(() => true),
      buildUnit: vi.fn(() => tradeShip),
      displayName: vi.fn(() => "Origin"),
      addGold: vi.fn(),
      addTradeGold: vi.fn(),
      addPiracyGold: vi.fn(),
      units: vi.fn(() => [dstPort]),
      unitCount: vi.fn(() => 1),
      id: vi.fn(() => 1),
      clientID: vi.fn(() => 1),
      canTrade: vi.fn(() => true),
    } as any;

    dstOwner = {
      id: vi.fn(() => 2),
      addGold: vi.fn(),
      addTradeGold: vi.fn(),
      addPiracyGold: vi.fn(),
      displayName: vi.fn(() => "Destination"),
      units: vi.fn(() => [dstPort]),
      unitCount: vi.fn(() => 1),
      clientID: vi.fn(() => 2),
      canTrade: vi.fn(() => true),
    } as any;

    srcPort = {
      id: vi.fn(() => 101),
      tile: vi.fn(() => 10),
      owner: vi.fn(() => origOwner),
      isActive: vi.fn(() => true),
      isUnderConstruction: vi.fn(() => false),
      isMarkedForDeletion: vi.fn(() => false),
    } as any;

    dstPort = {
      id: vi.fn(() => 102),
      tile: vi.fn(() => 100),
      owner: vi.fn(() => dstOwner),
      isActive: vi.fn(() => true),
      isUnderConstruction: vi.fn(() => false),
      isMarkedForDeletion: vi.fn(() => false),
    } as any;

    tradeShip = {
      isActive: vi.fn(() => true),
      owner: vi.fn(() => origOwner),
      id: vi.fn(() => 123),
      move: vi.fn(),
      setTargetUnit: vi.fn(),
      setSafeFromPirates: vi.fn(),
      touch: vi.fn(),
      delete: vi.fn(),
      tile: vi.fn(() => 32),
      tolls: vi.fn(() => []),
      hasTollFrom: vi.fn(() => false),
      addToll: vi.fn(),
    } as any;

    execution = new TradeShipExecution(origOwner, srcPort, dstPort);
    execution.init(game, 0);
    execution["pathFinder"] = {
      next: vi.fn(() => ({ status: PathStatus.NEXT, node: 32 })),
      findPath: vi.fn((from: number) => [from]),
      pathForTraversal: vi.fn(() => [32]),
      snapshot: vi.fn(() => ({})),
    } as any;
    execution["tradeShip"] = tradeShip;
  });

  test("moves 3 tiles per 2 ticks", () => {
    const movesPerTick: number[] = [];
    let previous = 0;
    for (let tick = 1; tick <= 6; tick++) {
      execution.tick(tick);
      const moves = (tradeShip.move as any).mock.calls.length;
      movesPerTick.push(moves - previous);
      previous = moves;
    }

    expect(movesPerTick).toEqual([1, 2, 1, 2, 1, 2]);
    // 3 tiles in every 2 ticks = 1.5 tiles/tick.
    expect(movesPerTick[0] + movesPerTick[1]).toBe(3);
  });

  test("checkpoint round-trips the fractional speed accumulator", () => {
    execution.tick(1); // one step taken, remainder 1/2 cycle
    const checkpoint = execution.checkpoint()
      .data as TradeShipExecutionCheckpoint;
    expect(checkpoint.speedAccumulator).toBe(1);

    const restored = new TradeShipExecution(origOwner, srcPort, dstPort);
    restored.init(game, 0);
    expect(
      restored.restoreCheckpoint(game, {
        ...checkpoint,
        tradeShipId: null,
        pathFinder: null,
      }),
    ).toBe(true);
    expect(restored["speedAccumulator"]).toBe(1);

    // The carried remainder makes the next tick take 2 steps, not 1.
    restored["tradeShip"] = tradeShip;
    restored["pathFinder"] = execution["pathFinder"];
    (tradeShip.move as any).mockClear();
    restored.tick(2);
    expect((tradeShip.move as any).mock.calls.length).toBe(2);
  });

  test("old checkpoints without the accumulator start settled", () => {
    const restored = new TradeShipExecution(origOwner, srcPort, dstPort);
    restored.init(game, 0);
    const checkpoint = execution.checkpoint()
      .data as TradeShipExecutionCheckpoint;
    const legacy = { ...checkpoint };
    delete legacy.speedAccumulator;
    expect(
      restored.restoreCheckpoint(game, {
        ...legacy,
        tradeShipId: null,
        pathFinder: null,
      }),
    ).toBe(true);
    expect(restored["speedAccumulator"]).toBe(0);
  });
});
