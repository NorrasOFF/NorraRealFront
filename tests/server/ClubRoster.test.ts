// @vitest-environment node
import { promises as fs } from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  ClubRoster,
  clubFormUrl,
  clubRosterUrl,
  emailsFromCsv,
  emailsFromJson,
  isEmailShaped,
  normalizeClubEmail,
} from "../../src/server/ClubRoster";

let dir: string;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "club-roster-test-"));
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await fs.rm(dir, { recursive: true, force: true });
});

describe("roster parsing", () => {
  test("finds the email column under a Swedish form header", () => {
    const csv = [
      "Vad är ditt namn?,Vilken klass går du i?,Vad är din skolmail?,Discordnamn",
      'Alice,Na25C,Alice@Example.com,"ali,ce"',
      "Bob,Na25C,bob@example.com,",
      "",
    ].join("\r\n");
    const emails = emailsFromCsv(csv);
    expect([...emails].sort()).toEqual([
      "alice@example.com",
      "bob@example.com",
    ]);
  });

  test("falls back to the column with the most email-shaped values", () => {
    const csv = [
      "Alice,Na25C,alice@example.com,not-an-email",
      "Bob,Na25C,bob@example.com,also-not",
    ].join("\n");
    expect([...emailsFromCsv(csv)].sort()).toEqual([
      "alice@example.com",
      "bob@example.com",
    ]);
  });

  test("accepts quoted fields, blank lines and leading spaces", () => {
    const csv =
      'email\n  alice@example.com  \n\n"bob@example.com"\nnot an email\n';
    expect([...emailsFromCsv(csv)].sort()).toEqual([
      "alice@example.com",
      "bob@example.com",
    ]);
  });

  test("reads JSON as strings, objects or a members array", () => {
    expect([...emailsFromJson('["A@example.com"]')]).toEqual(["a@example.com"]);
    expect([
      ...emailsFromJson('[{"email":"b@example.com"},{"name":"ignored"}]'),
    ]).toEqual(["b@example.com"]);
    expect([
      ...emailsFromJson('{"members":[{"mail":"c@example.com"}]}'),
    ]).toEqual(["c@example.com"]);
  });

  test("normalizes and validates addresses", () => {
    expect(normalizeClubEmail("  Alice@Example.COM ")).toBe(
      "alice@example.com",
    );
    expect(isEmailShaped("alice@example.com")).toBe(true);
    expect(isEmailShaped("elevmail.stockholm.se")).toBe(false);
    expect(isEmailShaped("")).toBe(false);
  });
});

describe("ClubRoster", () => {
  test("answers member and not_member from a file", async () => {
    const rosterPath = path.join(dir, "roster.csv");
    await fs.writeFile(rosterPath, "email\nalice@example.com\n");
    const roster = new ClubRoster({ filePath: rosterPath });
    await expect(roster.check("ALICE@example.com")).resolves.toBe("member");
    await expect(roster.check("bob@example.com")).resolves.toBe("not_member");
  });

  test("refreshes after the TTL and keeps the old list on a failed refresh", async () => {
    const rosterPath = path.join(dir, "roster.csv");
    await fs.writeFile(rosterPath, "email\nalice@example.com\n");
    let now = 0;
    const roster = new ClubRoster({
      filePath: rosterPath,
      ttlMs: 100,
      now: () => now,
    });

    await expect(roster.check("alice@example.com")).resolves.toBe("member");

    await fs.writeFile(rosterPath, "email\nbob@example.com\n");
    now = 99;
    await expect(roster.check("alice@example.com")).resolves.toBe("member");
    now = 100;
    await expect(roster.check("alice@example.com")).resolves.toBe("not_member");
    await expect(roster.check("bob@example.com")).resolves.toBe("member");

    // A broken source after a good load keeps serving the last snapshot.
    await fs.writeFile(rosterPath, "email\n");
    now = 300;
    await expect(roster.check("bob@example.com")).resolves.toBe("member");
    expect(roster.error).toContain("no email addresses");
  });

  test("is unavailable when no snapshot could ever be loaded", async () => {
    const roster = new ClubRoster({ filePath: path.join(dir, "missing.csv") });
    await expect(roster.check("alice@example.com")).resolves.toBe(
      "unavailable",
    );
    expect(roster.error).toBeTruthy();
  });

  test("treats an empty roster file as unavailable, not as an empty club", async () => {
    const rosterPath = path.join(dir, "empty.csv");
    await fs.writeFile(rosterPath, "email\n");
    const roster = new ClubRoster({ filePath: rosterPath });
    await expect(roster.check("alice@example.com")).resolves.toBe(
      "unavailable",
    );
  });

  test("can read a CSV URL", async () => {
    const fetchImpl = vi.fn(
      async () => new Response("email\nalice@example.com\n", { status: 200 }),
    );
    const roster = new ClubRoster({
      url: "https://example.com/roster.csv",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await expect(roster.check("alice@example.com")).resolves.toBe("member");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  test("reports a URL error as unavailable", async () => {
    const fetchImpl = vi.fn(async () => new Response("nope", { status: 500 }));
    const roster = new ClubRoster({
      url: "https://example.com/roster.csv",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await expect(roster.check("alice@example.com")).resolves.toBe(
      "unavailable",
    );
    expect(roster.error).toContain("HTTP 500");
  });
});

describe("remote verifier", () => {
  test("posts the normalized address and token instead of reading a file", async () => {
    const fetchImpl = vi.fn(
      async (_url: string, _init: RequestInit) =>
        new Response(JSON.stringify({ member: true }), { status: 200 }),
    );
    const roster = new ClubRoster({
      verifyUrl: "https://script.example/exec",
      verifyToken: "s3cret",
      filePath: path.join(dir, "never-read.csv"),
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await expect(roster.check(" Alice@Example.COM ")).resolves.toBe("member");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://script.example/exec");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({
      token: "s3cret",
      email: "alice@example.com",
    });
  });

  test("maps member:false to not_member", async () => {
    const roster = new ClubRoster({
      verifyUrl: "https://script.example/exec",
      verifyToken: "s3cret",
      fetchImpl: (async () =>
        new Response(JSON.stringify({ member: false }), {
          status: 200,
        })) as unknown as typeof fetch,
    });
    await expect(roster.check("bob@example.com")).resolves.toBe("not_member");
  });

  test("reports an unavailable verifier on HTTP or payload errors", async () => {
    for (const response of [
      new Response("nope", { status: 500 }),
      new Response("not json", { status: 200 }),
      new Response(JSON.stringify({ member: "yes" }), { status: 200 }),
    ]) {
      const roster = new ClubRoster({
        verifyUrl: "https://script.example/exec",
        verifyToken: "s3cret",
        fetchImpl: (async () => response) as unknown as typeof fetch,
      });
      await expect(roster.check("bob@example.com")).resolves.toBe(
        "unavailable",
      );
      expect(roster.error).toBeTruthy();
    }
  });
});

describe("club env", () => {
  test("rewrites a link-viewable Google Sheets URL to its CSV export", () => {
    vi.stubEnv(
      "CLUB_ROSTER_URL",
      "https://docs.google.com/spreadsheets/d/ABC123/edit#gid=0",
    );
    expect(clubRosterUrl()).toBe(
      "https://docs.google.com/spreadsheets/d/ABC123/export?format=csv",
    );
    vi.stubEnv("CLUB_ROSTER_URL", "https://example.com/roster.csv");
    expect(clubRosterUrl()).toBe("https://example.com/roster.csv");
  });

  test("uses the built-in membership form unless overridden", () => {
    expect(clubFormUrl()).toContain("docs.google.com/forms");
    vi.stubEnv("CLUB_FORM_URL", "https://example.com/join");
    expect(clubFormUrl()).toBe("https://example.com/join");
  });
});
