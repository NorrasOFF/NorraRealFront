import { DonateGoldExecution } from "../src/core/execution/DonateGoldExecution";
import { DonateTroopsExecution } from "../src/core/execution/DonateTroopExecution";
import { SpawnExecution } from "../src/core/execution/SpawnExecution";
import { PlayerInfo, PlayerType, Relation } from "../src/core/game/Game";
import { GameID } from "../src/core/Schemas";
import { setup } from "./util/Setup";

describe("Donation relation uses the transferred balance", () => {
  it("does not buy relation with an unaffordable request", async () => {
    const game = await setup("ocean_and_land", {
      infiniteGold: false,
      infiniteTroops: false,
      donateGold: true,
      donateTroops: true,
    });
    const senderInfo = new PlayerInfo(
      "sender",
      PlayerType.Human,
      null,
      "sender_id",
    );
    const goldInfo = new PlayerInfo(
      "gold_recipient",
      PlayerType.Human,
      null,
      "gold_id",
    );
    const troopInfo = new PlayerInfo(
      "troop_recipient",
      PlayerType.Human,
      null,
      "troop_id",
    );
    game.addPlayer(senderInfo);
    game.addPlayer(goldInfo);
    game.addPlayer(troopInfo);
    const sender = game.player(senderInfo.id);
    const goldRecipient = game.player(goldInfo.id);
    const troopRecipient = game.player(troopInfo.id);

    sender.conquer(game.ref(0, 10));
    goldRecipient.conquer(game.ref(0, 12));
    troopRecipient.conquer(game.ref(0, 15));
    sender.createAllianceRequest(goldRecipient)?.accept();
    sender.createAllianceRequest(troopRecipient)?.accept();

    sender.addGold(1n);
    sender.setTroops(10_000);
    game.addExecution(
      new DonateGoldExecution(sender, goldRecipient.id(), 1_000_000),
      new DonateTroopsExecution(sender, troopRecipient.id(), 10_000),
    );
    game.executeNextTick(); // init
    sender.setTroops(1); // drain before tick() runs
    game.executeNextTick();

    expect(goldRecipient.gold()).toBe(1n);
    expect(troopRecipient.troops()).toBeGreaterThan(0);
    expect(goldRecipient.relation(sender)).toBe(Relation.Neutral);
    expect(troopRecipient.relation(sender)).toBe(Relation.Neutral);
  });
});

describe("Donate troops to an ally", () => {
  it("Troops should be successfully donated", async () => {
    const gameID: GameID = "game_id";
    const game = await setup("ocean_and_land", {
      infiniteTroops: false,
      donateTroops: true,
    });

    const donorInfo = new PlayerInfo(
      "donor",
      PlayerType.Human,
      null,
      "donor_id",
    );
    const recipientInfo = new PlayerInfo(
      "recipient",
      PlayerType.Human,
      null,
      "recipient_id",
    );

    game.addPlayer(donorInfo);
    game.addPlayer(recipientInfo);

    const donor = game.player(donorInfo.id);
    const recipient = game.player(recipientInfo.id);

    // Spawn both players
    const spawnA = game.ref(0, 10);
    const spawnB = game.ref(0, 15);

    game.addExecution(
      new SpawnExecution(gameID, donorInfo, spawnA),
      new SpawnExecution(gameID, recipientInfo, spawnB),
    );

    // donor sends alliance request to recipient
    const allianceRequest = donor.createAllianceRequest(recipient);
    expect(allianceRequest).not.toBeNull();

    // recipient accepts the alliance request
    if (allianceRequest) {
      allianceRequest.accept();
    }

    // Ensure donor can actually donate the requested amount
    donor.addTroops(6000);
    const donorTroopsBefore = donor.troops();
    const recipientTroopsBefore = recipient.troops();
    game.addExecution(new DonateTroopsExecution(donor, recipientInfo.id, 5000));

    for (let i = 0; i < 5; i++) {
      game.executeNextTick();
    }

    expect(donor.troops() < donorTroopsBefore).toBe(true);
    expect(recipient.troops() > recipientTroopsBefore).toBe(true);
  });
});

describe("Donate gold to an ally", () => {
  it("Gold should be successfully donated", async () => {
    const game = await setup("ocean_and_land", {
      infiniteGold: false,
      donateGold: true,
    });
    const gameID: GameID = "game_id";

    const donorInfo = new PlayerInfo(
      "donor",
      PlayerType.Human,
      null,
      "donor_id",
    );
    const recipientInfo = new PlayerInfo(
      "recipient",
      PlayerType.Human,
      null,
      "recipient_id",
    );

    game.addPlayer(donorInfo);
    game.addPlayer(recipientInfo);

    const donor = game.player(donorInfo.id);
    const recipient = game.player(recipientInfo.id);

    // Spawn both players
    const spawnA = game.ref(0, 10);
    const spawnB = game.ref(0, 15);

    game.addExecution(
      new SpawnExecution(gameID, donorInfo, spawnA),
      new SpawnExecution(gameID, recipientInfo, spawnB),
    );

    // donor sends alliance request to recipient
    const allianceRequest = donor.createAllianceRequest(recipient);
    expect(allianceRequest).not.toBeNull();

    // recipient accepts the alliance request
    if (allianceRequest) {
      allianceRequest.accept();
    }
    game.executeNextTick();

    // Ensure donor can actually donate the requested amount
    donor.addGold(6000n);
    const donorGoldBefore = donor.gold();
    const recipientGoldBefore = recipient.gold();
    game.addExecution(new DonateGoldExecution(donor, recipientInfo.id, 5000));

    game.executeNextTick();
    game.executeNextTick();

    // 1 tick elapsed; PlayerExecution adds 100n passive income from workers
    const passiveIncome = 100n;
    expect(donor.gold()).toBe(donorGoldBefore - 5000n + passiveIncome);
    expect(recipient.gold()).toBe(recipientGoldBefore + 5000n + passiveIncome);
  });

  it("Gold should default to 1/3 when null is passed", async () => {
    const game = await setup("ocean_and_land", {
      infiniteGold: false,
      donateGold: true,
    });
    const dInfo = new PlayerInfo("d", PlayerType.Human, null, "d_id");
    const rInfo = new PlayerInfo("r", PlayerType.Human, null, "r_id");
    game.addPlayer(dInfo);
    game.addPlayer(rInfo);
    const donor = game.player(dInfo.id),
      recipient = game.player(rInfo.id);
    game.addExecution(
      new SpawnExecution("g", dInfo, game.ref(0, 10)),
      new SpawnExecution("g", rInfo, game.ref(0, 15)),
    );
    donor.createAllianceRequest(recipient)?.accept();
    game.executeNextTick();
    const donation = new DonateGoldExecution(donor, rInfo.id, null);
    donor.addGold(9000n);
    const goldBefore = donor.gold(),
      recBefore = recipient.gold();
    game.addExecution(donation);
    game.executeNextTick();
    game.executeNextTick();
    // 1 tick elapsed for donation transfer; PlayerExecution adds 100n passive income from workers
    const passiveIncome = 100n;
    const expectedDonation = goldBefore / 3n;
    expect(donor.gold()).toBe(goldBefore - expectedDonation + passiveIncome);
    expect(recipient.gold()).toBe(recBefore + expectedDonation + passiveIncome);
  });
});

describe("Donate troops to a non ally", () => {
  it("Troops should not be donated", async () => {
    const game = await setup("ocean_and_land", {
      infiniteTroops: false,
      donateTroops: true,
    });
    const gameID: GameID = "game_id";

    const donorInfo = new PlayerInfo(
      "donor",
      PlayerType.Human,
      null,
      "donor_id",
    );
    const recipientInfo = new PlayerInfo(
      "recipient",
      PlayerType.Human,
      null,
      "recipient_id",
    );

    game.addPlayer(donorInfo);
    game.addPlayer(recipientInfo);

    const donor = game.player(donorInfo.id);
    const recipient = game.player(recipientInfo.id);

    // Spawn both players
    const spawnA = game.ref(0, 10);
    const spawnB = game.ref(0, 15);

    game.addExecution(
      new SpawnExecution(gameID, donorInfo, spawnA),
      new SpawnExecution(gameID, recipientInfo, spawnB),
    );

    // Donor sends alliance request to Recipient
    const allianceRequest = donor.createAllianceRequest(recipient);
    expect(allianceRequest).not.toBeNull();

    // Donor rejects the Recipient
    if (allianceRequest) {
      allianceRequest.reject();
    }

    const donorTroopsBefore = donor.troops();
    const recipientTroopsBefore = recipient.troops();

    game.addExecution(new DonateTroopsExecution(donor, recipientInfo.id, 5000));
    game.executeNextTick();

    // Troops should not be donated since they are not allies
    expect(donor.troops() >= donorTroopsBefore).toBe(true);
    expect(recipient.troops() >= recipientTroopsBefore).toBe(true);
  });
});

describe("Donate Gold to a non ally", () => {
  it("Gold should not be donated", async () => {
    const game = await setup("ocean_and_land", {
      infiniteGold: false,
      donateGold: true,
    });
    const gameID: GameID = "game_id";

    const donorInfo = new PlayerInfo(
      "donor",
      PlayerType.Human,
      null,
      "donor_id",
    );
    const recipientInfo = new PlayerInfo(
      "recipient",
      PlayerType.Human,
      null,
      "recipient_id",
    );

    game.addPlayer(donorInfo);
    game.addPlayer(recipientInfo);

    const donor = game.player(donorInfo.id);
    const recipient = game.player(recipientInfo.id);

    // Spawn both players
    const spawnA = game.ref(0, 10);
    const spawnB = game.ref(0, 15);

    game.addExecution(
      new SpawnExecution(gameID, donorInfo, spawnA),
      new SpawnExecution(gameID, recipientInfo, spawnB),
    );

    // Donor sends alliance request to Recipient
    const allianceRequest = donor.createAllianceRequest(recipient);
    expect(allianceRequest).not.toBeNull();

    // Donor rejects the Recipient
    if (allianceRequest) {
      allianceRequest.reject();
    }

    const donorGoldBefore = donor.gold();
    const recipientGoldBefore = donor.gold();

    game.addExecution(new DonateGoldExecution(donor, recipientInfo.id, 5000));
    game.executeNextTick();

    // Gold should not be donated since they are not allies
    expect(donor.gold() >= donorGoldBefore).toBe(true);
    expect(recipient.gold() >= recipientGoldBefore).toBe(true);
  });
});

describe("Self donation prevention", () => {
  it("Should evaluate isFriendly(this) to true but disallow donating to self", async () => {
    const game = await setup("ocean_and_land", {
      infiniteGold: false,
      infiniteTroops: false,
      donateGold: true,
      donateTroops: true,
    });
    const gameID: GameID = "game_id";

    // Create a player with team=0/null (default/FFA)
    const playerInfo = new PlayerInfo(
      "player_self",
      PlayerType.Human,
      null,
      "self_id",
    );
    game.addPlayer(playerInfo);

    const player = game.player(playerInfo.id);
    const spawnA = game.ref(0, 10);

    game.addExecution(new SpawnExecution(gameID, playerInfo, spawnA));
    game.executeNextTick();

    // Assert player.isFriendly(player) === true
    expect(player.isFriendly(player)).toBe(true);

    // Assert canDonateGold and canDonateTroops return false for self
    expect(player.canDonateGold(player)).toBe(false);
    expect(player.canDonateTroops(player)).toBe(false);

    // Try executing DonateGoldExecution and DonateTroopsExecution on self
    player.addGold(1000n);
    player.addTroops(1000);
    const goldBefore = player.gold();
    const troopsBefore = player.troops();

    game.addExecution(new DonateGoldExecution(player, player.id(), 500));
    game.addExecution(new DonateTroopsExecution(player, player.id(), 500));
    game.executeNextTick();

    // Verify no changes occurred to gold or troops (execution failed/aborted)
    expect(player.gold()).toBeGreaterThanOrEqual(goldBefore);
    expect(player.troops()).toBeGreaterThanOrEqual(troopsBefore);
  });
});
