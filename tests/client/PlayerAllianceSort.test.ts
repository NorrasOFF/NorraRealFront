import { sortAlliesByExpiry } from "../../src/client/hud/layers/PlayerAllianceSort";
import { PlayerView } from "../../src/client/view";

function ally(name: string): PlayerView {
  return { displayName: () => name } as unknown as PlayerView;
}

describe("sortAlliesByExpiry", () => {
  test("orders soonest-expiring allies first", () => {
    const a = ally("alpha");
    const b = ally("bravo");
    const c = ally("charlie");
    const remaining = new Map([
      [a, 300],
      [b, 10],
      [c, 100],
    ]);
    const sorted = sortAlliesByExpiry(
      [a, b, c],
      (p) => remaining.get(p) ?? null,
    );
    expect(sorted).toEqual([b, c, a]);
  });

  test("allies without expiry info sort last, even if named first", () => {
    const a = ally("alpha");
    const z = ally("zulu");
    const noExpiry = ally("bravo");
    const remaining = new Map([
      [a, 50],
      [z, 20],
    ]);
    const sorted = sortAlliesByExpiry(
      [a, noExpiry, z],
      (p) => remaining.get(p) ?? null,
    );
    expect(sorted).toEqual([z, a, noExpiry]);
  });

  test("equal remaining time falls back to a name comparison", () => {
    const b = ally("bravo");
    const a = ally("Alpha");
    const sorted = sortAlliesByExpiry([b, a], () => 30);
    expect(sorted).toEqual([a, b]);
  });
});
