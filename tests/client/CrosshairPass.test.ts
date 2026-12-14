import { showsCrosshairForGhost } from "../../src/client/render/gl/passes/CrosshairPass";
import {
  UT_CITY,
  UT_HANGAR,
  UT_MIRV,
  UT_MISSILE_DEFENSE_SHIP,
  UT_MISSILE_SHIP,
  UT_WARSHIP,
} from "../../src/client/render/types";

describe("CrosshairPass ghost types", () => {
  test("all buildable ships use the red crosshair", () => {
    expect(showsCrosshairForGhost(UT_WARSHIP)).toBe(true);
    expect(showsCrosshairForGhost(UT_MISSILE_SHIP)).toBe(true);
    expect(showsCrosshairForGhost(UT_MISSILE_DEFENSE_SHIP)).toBe(true);
    expect(showsCrosshairForGhost(UT_HANGAR)).toBe(true);
  });

  test("MIRV keeps its existing crosshair", () => {
    expect(showsCrosshairForGhost(UT_MIRV)).toBe(true);
  });

  test("non-ship ghosts do not render a crosshair", () => {
    expect(showsCrosshairForGhost(UT_CITY)).toBe(false);
  });
});
