import { migrateLegacyKeybinds } from "../src/core/game/UserSettings";

describe("legacy keybind migration", () => {
  test("shifts the old nuke defaults when Hangar was never saved", () => {
    expect(
      migrateLegacyKeybinds({
        buildAtomBomb: "CapsLock+Digit4",
        buildHydrogenBomb: "CapsLock+Digit5",
        buildMIRV: "CapsLock+Digit6",
      }),
    ).toEqual({
      buildAtomBomb: "CapsLock+Digit5",
      buildHydrogenBomb: "CapsLock+Digit6",
      buildMIRV: "CapsLock+Digit7",
    });
  });

  test("leaves custom nuke binds alone", () => {
    const custom = {
      buildAtomBomb: "KeyN",
      buildHydrogenBomb: "KeyH",
      buildMIRV: "KeyM",
    };
    expect(migrateLegacyKeybinds(custom)).toEqual(custom);
  });

  test("does nothing once BuildHangar is present", () => {
    const saved = {
      BuildHangar: "CapsLock+Digit4",
      buildAtomBomb: "CapsLock+Digit4",
    };
    expect(migrateLegacyKeybinds(saved)).toBe(saved);
  });
});
