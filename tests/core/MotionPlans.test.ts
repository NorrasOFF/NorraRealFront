import {
  GRID_SPEED_SCALE,
  GridPathPlan,
  PackedMotionPlanKind,
  packMotionPlans,
  unpackMotionPlans,
} from "../../src/core/game/MotionPlans";

describe("MotionPlans fractional grid speed", () => {
  test("packs and unpacks a fractional grid speed", () => {
    const path = Uint32Array.from([10, 11, 12, 13, 14]);
    const record: GridPathPlan = {
      kind: "grid",
      unitId: 7,
      planId: 3,
      startTick: 50,
      ticksPerStep: 1,
      speed: 1.5,
      path,
    };

    const packed = packMotionPlans([record]);

    // Header: count, kind, wordCount, then the speed-scaled word.
    expect(packed[1]).toBe(PackedMotionPlanKind.GridPathSetSpeed);
    expect(packed[7]).toBe(1.5 * GRID_SPEED_SCALE);

    const [unpacked] = unpackMotionPlans(packed);
    expect(unpacked.kind).toBe("grid");
    if (unpacked.kind !== "grid") return;
    expect(unpacked.unitId).toBe(7);
    expect(unpacked.planId).toBe(3);
    expect(unpacked.startTick).toBe(50);
    expect(unpacked.ticksPerStep).toBe(1);
    expect(unpacked.speed).toBe(1.5);
    expect(Array.from(unpacked.path as Uint32Array)).toEqual([
      10, 11, 12, 13, 14,
    ]);
  });

  test("keeps legacy integer-ticksPerStep plans readable", () => {
    const record: GridPathPlan = {
      kind: "grid",
      unitId: 1,
      planId: 2,
      startTick: 4,
      ticksPerStep: 2,
      path: Uint32Array.from([5, 6, 7]),
    };

    const packed = packMotionPlans([record]);
    expect(packed[1]).toBe(PackedMotionPlanKind.GridPathSet);

    const [unpacked] = unpackMotionPlans(packed);
    expect(unpacked.kind).toBe("grid");
    if (unpacked.kind !== "grid") return;
    expect(unpacked.speed).toBeUndefined();
    expect(unpacked.ticksPerStep).toBe(2);
    expect(Array.from(unpacked.path as Uint32Array)).toEqual([5, 6, 7]);
  });
});
