import "../../src/client/components/map/AtlasMap";
import type { AtlasMap } from "../../src/client/components/map/AtlasMap";
import {
  ATLAS_MAP_HEIGHT,
  ATLAS_MAP_WIDTH,
  projectToAtlas,
} from "../../src/client/components/map/AtlasProjection";
import { mapLocations } from "../../src/client/components/map/MapLocations";
import { GameMapType, maps } from "../../src/core/game/Game";

describe("Atlas projection", () => {
  it("puts the equator and prime meridian in the centre", () => {
    const [x, y] = projectToAtlas(0, 0);
    expect(x).toBeCloseTo(ATLAS_MAP_WIDTH / 2, 6);
    expect(y).toBeCloseTo(ATLAS_MAP_HEIGHT / 2, 6);
  });

  it("puts the map corners at the viewBox edges", () => {
    expect(projectToAtlas(90, 0)[1]).toBeCloseTo(0, 0);
    expect(projectToAtlas(-90, 0)[1]).toBeCloseTo(ATLAS_MAP_HEIGHT, 0);
    expect(projectToAtlas(0, -180)[0]).toBeCloseTo(0, 0);
    expect(projectToAtlas(0, 180)[0]).toBeCloseTo(ATLAS_MAP_WIDTH, 0);
  });
});

describe("Atlas location data", () => {
  it("only names maps that exist, with valid coordinates", () => {
    const ids = new Set<string>(maps.map((map) => map.id));
    for (const [id, location] of Object.entries(mapLocations)) {
      expect(ids.has(id), `${id} is not a known map`).toBe(true);
      expect(location.lat).toBeGreaterThanOrEqual(-90);
      expect(location.lat).toBeLessThanOrEqual(90);
      expect(location.lon).toBeGreaterThanOrEqual(-180);
      expect(location.lon).toBeLessThanOrEqual(180);
    }
  });
});

describe("<atlas-map>", () => {
  let atlas: AtlasMap;
  let selected: GameMapType[];

  beforeEach(async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            '<svg><path id="sphere" d="M0 0h10v10H0z"/><path id="land" d="M0 0l10 0 0 10z"/></svg>',
          ),
      ),
    );
    selected = [];
    atlas = document.createElement("atlas-map") as AtlasMap;
    atlas.onSelectMap = (map) => selected.push(map);
    document.body.appendChild(atlas);
    await atlas.updateComplete;
  });

  afterEach(() => {
    atlas.remove();
    vi.unstubAllGlobals();
  });

  const pin = (id: string) =>
    atlas.querySelector<HTMLElement>(`[data-atlas-pin="${id}"]`);

  it("pins every map that has an Atlas location", () => {
    const pinned = [...atlas.querySelectorAll("[data-atlas-pin]")]
      .map((p) => p.getAttribute("data-atlas-pin"))
      .sort();
    expect(pinned).toEqual(
      maps
        .filter((m) => mapLocations[m.id] !== undefined)
        .map((m) => m.id)
        .sort(),
    );
    // World and non-Earth maps have no location, so they get no pin.
    expect(pin("World")).toBeNull();
    expect(pin("Benelux")).not.toBeNull();
  });

  it("selects the clicked pin's map and marks it selected", async () => {
    pin("Japan")!.click();
    expect(selected).toEqual([GameMapType.Japan]);

    atlas.selectedMap = GameMapType.Japan;
    await atlas.updateComplete;
    expect(pin("Japan")!.getAttribute("aria-pressed")).toBe("true");
    expect(pin("Korea")!.getAttribute("aria-pressed")).toBe("false");
  });
});
