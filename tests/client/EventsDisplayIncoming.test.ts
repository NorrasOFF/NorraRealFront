/**
 * EventsDisplay incoming-unit warnings: translation keys and grouping of
 * missile warnings by sender and bomb type.
 */

vi.mock("lit", () => ({
  html: (strings: TemplateStringsArray, ...values: unknown[]) => ({
    strings,
    values,
  }),
  LitElement: class extends EventTarget {
    requestUpdate() {}
  },
}));

vi.mock("lit/decorators.js", () => ({
  customElement: () => (clazz: unknown) => clazz,
  state: () => () => {},
  property: () => () => {},
  query: () => () => {},
}));

vi.mock("lit/directive.js", () => ({}));
vi.mock("lit/directives/unsafe-html.js", () => ({
  unsafeHTML: (s: string) => s,
}));

vi.mock("../../src/client/Utils", () => ({
  // Include params in the output so descriptions are assertable.
  translateText: (key: string, params?: Record<string, unknown>) =>
    params ? `${key} ${JSON.stringify(params)}` : key,
  getMessageTypeClasses: () => "",
  renderNumber: (n: number) => String(n),
  renderTroops: (n: number) => String(n),
}));

import { beforeEach, describe, expect, it, vi } from "vitest";
import { EventsDisplay } from "../../src/client/hud/layers/EventsDisplay";
import { MessageType } from "../../src/core/game/Game";
import { GameUpdateType } from "../../src/core/game/GameUpdates";

interface Ed {
  events: { description: string; type: MessageType }[];
  game: Record<string, unknown>;
}

describe("EventsDisplay incoming warnings", () => {
  let ed: EventsDisplay;
  const myPlayer = {
    smallID: () => 1,
    id: () => "me",
    displayName: () => "Me",
    isAlive: () => true,
  };
  const stranger = {
    smallID: () => 3,
    id: () => "stranger",
    displayName: () => "Stranger",
    isAlive: () => true,
  };
  const friend = {
    smallID: () => 2,
    id: () => "friend",
    displayName: () => "Friend",
    isAlive: () => true,
  };
  const bySmallID: Record<number, unknown> = {
    1: myPlayer,
    2: friend,
    3: stranger,
  };

  let now: number;
  let units: Record<number, { active: boolean; owner: unknown }>;

  const unitView = (id: number) => ({
    id: () => id,
    isActive: () => units[id].active,
    owner: () => units[id].owner,
    troops: () => 5000,
  });

  const events = () => (ed as unknown as Ed).events;
  const descriptions = () => events().map((event) => event.description);

  const launch = (
    unitID: number,
    owner: unknown = stranger,
    message = "events_display.atom_bomb_inbound",
    messageType = MessageType.NUKE_INBOUND,
  ) => {
    units[unitID] = { active: true, owner };
    ed.onUnitIncomingEvent({
      type: GameUpdateType.UnitIncoming,
      unitID,
      message,
      messageType,
      playerID: 1,
    } as never);
  };

  beforeEach(() => {
    ed = new EventsDisplay();
    now = 0;
    units = {};
    const game = {
      myPlayer: () => myPlayer,
      playerBySmallID: (id: number) => bySmallID[id],
      unit: (id: number) => (units[id] ? unitView(id) : undefined),
      ticks: () => now,
      inSpawnPhase: () => false,
      updatesSinceLastTick: () => null,
    };
    (ed as unknown as Ed).game = game as never;
  });

  it("translates incoming-unit keys with the owner's name and troops", () => {
    launch(10, stranger, "events_display.atom_bomb_inbound");
    launch(
      11,
      stranger,
      "events_display.naval_invasion_inbound",
      MessageType.NAVAL_INVASION_INBOUND,
    );

    expect(descriptions()).toEqual([
      'events_display.atom_bomb_inbound {"name":"Stranger"}',
      'events_display.naval_invasion_inbound {"name":"Stranger","troops":"5000"}',
    ]);
  });

  it("shows one line with a count for bombs from the same sender", () => {
    launch(10);
    launch(11);
    launch(12);

    expect(descriptions()).toEqual([
      'events_display.atom_bomb_inbound_count {"name":"Stranger","count":3}',
    ]);
  });

  it("keeps different senders and bomb types on separate lines", () => {
    launch(10, stranger);
    launch(11, friend);
    launch(
      12,
      stranger,
      "events_display.hydrogen_bomb_inbound",
      MessageType.HYDROGEN_BOMB_INBOUND,
    );
    launch(
      13,
      stranger,
      "events_display.mirv_inbound",
      MessageType.MIRV_INBOUND,
    );

    expect(events().map((event) => event.type)).toEqual([
      MessageType.NUKE_INBOUND,
      MessageType.NUKE_INBOUND,
      MessageType.HYDROGEN_BOMB_INBOUND,
      MessageType.MIRV_INBOUND,
    ]);
  });

  it("lowers the count as bombs land and removes the line when none remain", () => {
    launch(10);
    launch(11);
    launch(12);

    units[10].active = false;
    ed.tick();
    expect(descriptions()).toEqual([
      'events_display.atom_bomb_inbound_count {"name":"Stranger","count":2}',
    ]);

    units[11].active = false;
    ed.tick();
    expect(descriptions()).toEqual([
      'events_display.atom_bomb_inbound {"name":"Stranger"}',
    ]);

    units[12].active = false;
    ed.tick();
    expect(events()).toHaveLength(0);
  });

  it("restarts the timer when another bomb joins the line", () => {
    launch(10);
    now = 60;
    launch(11);
    now = 100;
    ed.tick();

    expect(descriptions()).toEqual([
      'events_display.atom_bomb_inbound_count {"name":"Stranger","count":2}',
    ]);

    now = 140;
    ed.tick();
    expect(events()).toHaveLength(0);
  });

  it("counts the same bomb only once", () => {
    launch(10);
    launch(10);

    expect(descriptions()).toEqual([
      'events_display.atom_bomb_inbound {"name":"Stranger"}',
    ]);
  });

  it("notifies on trade being stopped, not on an embargo being lifted", () => {
    ed.onEmbargoEvent({
      type: GameUpdateType.EmbargoEvent,
      event: "start",
      playerID: 3,
      embargoedID: 1,
    } as never);
    expect(descriptions()).toEqual([
      'events_display.trade_broken {"name":"Stranger"}',
    ]);

    // Lifting an embargo (alliance, timeout, manual stop) must not show the
    // "stopped trading" message.
    ed.onEmbargoEvent({
      type: GameUpdateType.EmbargoEvent,
      event: "stop",
      playerID: 2,
      embargoedID: 1,
    } as never);
    expect(events()).toHaveLength(1);
  });

  it("still shows one line per naval invasion", () => {
    launch(
      10,
      stranger,
      "events_display.naval_invasion_inbound",
      MessageType.NAVAL_INVASION_INBOUND,
    );
    launch(
      11,
      stranger,
      "events_display.naval_invasion_inbound",
      MessageType.NAVAL_INVASION_INBOUND,
    );

    expect(events()).toHaveLength(2);
  });
});
