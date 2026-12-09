import { Game, Player, PlayerType } from "../src/core/game/Game";
import { GameUpdateType } from "../src/core/game/GameUpdates";
import { playerInfo, setup } from "./util/Setup";

let game: Game;
let human: Player;
let other: Player;

function embargoEvents(calls: unknown[][]): unknown[] {
  return calls
    .filter(
      ([update]) =>
        (update as { type: GameUpdateType }).type ===
        GameUpdateType.EmbargoEvent,
    )
    .map(([update]) => update);
}

describe("endTemporaryEmbargo emits only real changes", () => {
  beforeEach(async () => {
    game = await setup("plains", {}, [
      playerInfo("human", PlayerType.Human),
      playerInfo("other", PlayerType.Human),
    ]);
    human = game.player("human");
    other = game.player("other");
  });

  test("no embargo: no stop event is emitted", () => {
    const spy = vi.spyOn(game, "addUpdate");

    human.endTemporaryEmbargo(other);

    expect(embargoEvents(spy.mock.calls)).toHaveLength(0);
  });

  test("temporary embargo: lifted with a stop event", () => {
    human.addEmbargo(other, true);
    const spy = vi.spyOn(game, "addUpdate");

    human.endTemporaryEmbargo(other);

    const events = embargoEvents(spy.mock.calls);
    expect(events).toHaveLength(1);
    expect((events[0] as { event: string }).event).toBe("stop");
    expect(human.hasEmbargoAgainst(other)).toBe(false);
  });

  test("manual embargo: kept and no stop event is emitted", () => {
    human.addEmbargo(other, false);
    const spy = vi.spyOn(game, "addUpdate");

    human.endTemporaryEmbargo(other);

    expect(embargoEvents(spy.mock.calls)).toHaveLength(0);
    expect(human.hasEmbargoAgainst(other)).toBe(true);
    expect(human.canTrade(other)).toBe(false);
  });
});
