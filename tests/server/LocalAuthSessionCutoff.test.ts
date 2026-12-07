// @vitest-environment node
import { promises as fs } from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  LocalAuthStore,
  resetLocalAuthForTests,
  sessionsValidAfterMs,
} from "../../src/server/LocalAuth";

const BASE = "http://localhost:9000/api";
const AUDIENCE = "localhost";

let dir: string;
let store: LocalAuthStore;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "local-auth-cutoff-"));
  store = new LocalAuthStore(dir, BASE, AUDIENCE);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  resetLocalAuthForTests();
  await fs.rm(dir, { recursive: true, force: true });
});

function secondsFromNow(offset: number): string {
  return String(Math.floor(Date.now() / 1000) + offset);
}

describe("AUTH_SESSIONS_VALID_AFTER", () => {
  test("rejects JWTs issued before the cutoff", async () => {
    const tokens = await store.register("Alice", "correct horse");
    await expect(store.verifyToken(tokens.jwt)).resolves.toMatchObject({
      ok: true,
    });

    vi.stubEnv("AUTH_SESSIONS_VALID_AFTER", secondsFromNow(60));
    const revoked = await store.verifyToken(tokens.jwt);
    expect(revoked).toMatchObject({ ok: false, error: "session revoked" });

    vi.stubEnv("AUTH_SESSIONS_VALID_AFTER", secondsFromNow(-60));
    await expect(store.verifyToken(tokens.jwt)).resolves.toMatchObject({
      ok: true,
    });
  });

  test("rejects refresh sessions created before the cutoff", async () => {
    const tokens = await store.register("Alice", "correct horse");
    vi.stubEnv("AUTH_SESSIONS_VALID_AFTER", secondsFromNow(60));
    await expect(store.refresh(tokens.refreshToken)).rejects.toMatchObject({
      code: "invalid_credentials",
      status: 401,
    });
  });

  test("accepts sessions created after the cutoff", async () => {
    vi.stubEnv("AUTH_SESSIONS_VALID_AFTER", secondsFromNow(-60));
    const tokens = await store.register("Alice", "correct horse");
    const rotated = await store.refresh(tokens.refreshToken);
    expect(rotated.account.username).toBe("Alice");
    await expect(store.verifyToken(rotated.jwt)).resolves.toMatchObject({
      ok: true,
    });
  });

  test("parses seconds, milliseconds, ISO dates and disables on junk", () => {
    vi.stubEnv("AUTH_SESSIONS_VALID_AFTER", "1765000000");
    expect(sessionsValidAfterMs()).toBe(1765000000000);

    vi.stubEnv("AUTH_SESSIONS_VALID_AFTER", "1765000000000");
    expect(sessionsValidAfterMs()).toBe(1765000000000);

    vi.stubEnv("AUTH_SESSIONS_VALID_AFTER", "2026-12-07T13:00:00Z");
    expect(sessionsValidAfterMs()).toBe(Date.parse("2026-12-07T13:00:00Z"));

    for (const raw of ["", "0", "-1", "not a date"]) {
      vi.stubEnv("AUTH_SESSIONS_VALID_AFTER", raw);
      expect(sessionsValidAfterMs()).toBe(0);
    }
  });
});
