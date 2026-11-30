// @vitest-environment node
import express from "express";
import { promises as fs } from "fs";
import type { Server } from "http";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { resetClubRosterForTests } from "../../src/server/ClubRoster";
import {
  registerLocalAuthRoutes,
  resetLocalAuthForTests,
} from "../../src/server/LocalAuth";

let dir: string;
let rosterPath: string;
let server: Server;
let base: string;

async function post(pathName: string, body: unknown): Promise<Response> {
  return fetch(`${base}${pathName}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "local-auth-club-"));
  rosterPath = path.join(dir, "club-roster.csv");
  await fs.writeFile(
    rosterPath,
    "Namn,Klass,Skolmail,Discord\nAlice,Na25C,alice@example.com,ali\n",
  );
  vi.stubEnv("LOCAL_AUTH", "1");
  vi.stubEnv("AUTH_DIR", dir);
  vi.stubEnv("DOMAIN", "localhost");
  vi.stubEnv("LOCAL_AUTH_BASE", "http://localhost:9000/api");
  vi.stubEnv("CLUB_MEMBERS_ONLY", "1");
  vi.stubEnv("CLUB_ROSTER_PATH", rosterPath);
  vi.stubEnv("CLUB_FORM_URL", "https://forms.example/join");
  resetLocalAuthForTests();
  resetClubRosterForTests();
  const app = express();
  app.use(express.json());
  registerLocalAuthRoutes(app);
  await new Promise<void>((resolve, reject) => {
    server = app.listen(0, "127.0.0.1", (error?: Error) =>
      error ? reject(error) : resolve(),
    );
  });
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("missing server address");
  }
  base = `http://127.0.0.1:${address.port}`;
});

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  resetLocalAuthForTests();
  resetClubRosterForTests();
  vi.unstubAllEnvs();
  await fs.rm(dir, { recursive: true, force: true });
});

describe("club membership gate", () => {
  test("registers and signs in with a listed email", async () => {
    const register = await post("/api/auth/register", {
      username: "Alice",
      password: "correct horse",
      email: "alice@example.com",
    });
    expect(register.status).toBe(200);

    const login = await post("/api/auth/login", {
      username: "alice",
      password: "correct horse",
      email: " ALICE@Example.com ",
    });
    expect(login.status).toBe(200);
    expect(login.headers.get("set-cookie")).toContain("hexfront_refresh=");
  });

  test("refuses an unlisted email and returns the membership form", async () => {
    const register = await post("/api/auth/register", {
      username: "Mallory",
      password: "correct horse",
      email: "mallory@example.com",
    });
    expect(register.status).toBe(403);
    expect(await register.json()).toEqual({
      error: "club_membership_required",
      formUrl: "https://forms.example/join",
    });
    expect(register.headers.get("set-cookie")).toBeNull();
  });

  test("checks the password before the roster", async () => {
    vi.stubEnv("CLUB_MEMBERS_ONLY", "0");
    await post("/api/auth/register", {
      username: "Alice",
      password: "correct horse",
    });
    vi.stubEnv("CLUB_MEMBERS_ONLY", "1");

    const wrong = await post("/api/auth/login", {
      username: "Alice",
      password: "wrong password",
      email: "mallory@example.com",
    });
    expect(wrong.status).toBe(401);
    expect(wrong.headers.get("set-cookie")).toBeNull();

    const unlisted = await post("/api/auth/login", {
      username: "Alice",
      password: "correct horse",
      email: "mallory@example.com",
    });
    expect(unlisted.status).toBe(403);
    expect(unlisted.headers.get("set-cookie")).toBeNull();
  });

  test("requires an email-shaped address when the gate is on", async () => {
    vi.stubEnv("CLUB_MEMBERS_ONLY", "0");
    await post("/api/auth/register", {
      username: "Alice",
      password: "correct horse",
    });
    vi.stubEnv("CLUB_MEMBERS_ONLY", "1");

    const missing = await post("/api/auth/login", {
      username: "Alice",
      password: "correct horse",
    });
    expect(missing.status).toBe(400);
    expect(await missing.json()).toEqual({ error: "invalid_email" });

    const malformed = await post("/api/auth/login", {
      username: "Alice",
      password: "correct horse",
      email: "not-an-email",
    });
    expect(malformed.status).toBe(400);
  });

  test("never writes the email to accounts.json", async () => {
    await post("/api/auth/register", {
      username: "Alice",
      password: "correct horse",
      email: "alice@example.com",
    });
    const raw = await fs.readFile(path.join(dir, "accounts.json"), "utf8");
    expect(raw).not.toContain("alice@example.com");
  });

  test("reports an unavailable roster instead of denying everyone", async () => {
    vi.stubEnv("CLUB_MEMBERS_ONLY", "0");
    await post("/api/auth/register", {
      username: "Alice",
      password: "correct horse",
    });
    vi.stubEnv("CLUB_MEMBERS_ONLY", "1");
    vi.stubEnv("CLUB_ROSTER_PATH", path.join(dir, "missing.csv"));
    resetClubRosterForTests();
    const login = await post("/api/auth/login", {
      username: "Alice",
      password: "correct horse",
      email: "alice@example.com",
    });
    expect(login.status).toBe(503);
    expect(await login.json()).toEqual({ error: "club_roster_unavailable" });
  });

  test("does nothing when the gate is off", async () => {
    vi.stubEnv("CLUB_MEMBERS_ONLY", "0");
    const register = await post("/api/auth/register", {
      username: "Alice",
      password: "correct horse",
    });
    expect(register.status).toBe(200);
    const login = await post("/api/auth/login", {
      username: "Alice",
      password: "correct horse",
    });
    expect(login.status).toBe(200);
  });
});
