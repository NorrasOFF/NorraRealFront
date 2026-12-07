import {
  createHash,
  randomBytes,
  randomUUID,
  scrypt as scryptCallback,
  timingSafeEqual,
} from "crypto";
import type { Express, Request, Response } from "express";
import rateLimit from "express-rate-limit";
import { promises as fs } from "fs";
import type { JWK } from "jose";
import {
  exportJWK,
  generateKeyPair,
  importJWK,
  jwtVerify,
  SignJWT,
} from "jose";
import path from "path";
import { z } from "zod";
import {
  TokenPayloadSchema,
  type TokenPayload,
  type UserMeResponse,
} from "../core/ApiSchemas";
import { uuidToBase64url } from "../core/Base64";
import { authDataDir } from "./AuthPaths";
import {
  clubFormUrl,
  clubMembersOnly,
  getClubRoster,
  isEmailShaped,
} from "./ClubRoster";

export const LOCAL_REFRESH_COOKIE = "hexfront_refresh";
export const LOCAL_JWT_TTL_SECONDS = 15 * 60;
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_SESSIONS_PER_ACCOUNT = 10;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;
const USERNAME_PATTERN = /^[a-zA-Z0-9_-]+( [a-zA-Z0-9_-]+)*$/;
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 } as const;

// Self-service password reset uses a high-entropy recovery code instead of
// email: local auth has no email address on file and no mail transport. The
// code is shown exactly once (at registration, or when regenerated while
// signed in) and only its hash is stored. 20 chars of a 32-symbol alphabet is
// 100 bits, so a plain SHA-256 is enough — there is nothing to brute force
// off-line, exactly like the refresh tokens.
const RECOVERY_CODE_GROUPS = 5;
const RECOVERY_CODE_GROUP_SIZE = 4;
const RECOVERY_CODE_LENGTH = RECOVERY_CODE_GROUPS * RECOVERY_CODE_GROUP_SIZE;
// Ambiguous glyphs (I, O, 0, 1) are omitted so the code can be read from paper
// and typed back reliably.
const RECOVERY_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
// Per-account throttle for password checks. The IP limiter on the routes
// cannot see an attack spread over many IPs, and this keeps a stolen JWT (or a
// guessed username) from being used to brute-force a recovery code.
const PASSWORD_FAILURE_LIMIT = 5;
const PASSWORD_FAILURE_WINDOW_MS = 15 * 60 * 1000;

const SessionRecordSchema = z.object({
  tokenHash: z.string(),
  createdAt: z.number(),
  expiresAt: z.number(),
});

// Optional so accounts created before this feature still load; they have no
// recovery code until one is generated from the account settings.
const RecoveryCodeSchema = z.object({
  hash: z.string(),
  createdAt: z.number(),
});

export const AccountTierSchema = z.enum(["player", "host", "admin"]);
export type AccountTier = z.infer<typeof AccountTierSchema>;

// Ranked hosting is tiered. `player` cannot list a ranked lobby; `host` can;
// `admin` can also grant/revoke tiers. Missing on disk means `player`, so old
// accounts files stay valid.
const AccountRecordSchema = z.object({
  id: z.string(),
  username: z.string(),
  passwordHash: z.string(),
  createdAt: z.number(),
  sessions: z.array(SessionRecordSchema),
  tier: AccountTierSchema.optional(),
  recovery: RecoveryCodeSchema.optional(),
});

const AccountsFileSchema = z.object({
  version: z.literal(1),
  accounts: z.array(AccountRecordSchema),
});

const KeyFileSchema = z.object({
  privateJwk: z.object({}).passthrough(),
  publicJwk: z.object({}).passthrough(),
});

type AccountRecord = z.infer<typeof AccountRecordSchema>;
type SigningKey = Awaited<ReturnType<typeof importJWK>>;

export function tierCanHostRanked(tier: AccountTier): boolean {
  return tier === "host" || tier === "admin";
}

export function tierCanManageTiers(tier: AccountTier): boolean {
  return tier === "admin";
}

// Bootstrap owner accounts from an env secret instead of committing a
// username. Both singular and plural are accepted so a deployment can promote
// one owner or a short list. The match is case-insensitive like login.
function ownerUsernameSet(): Set<string> {
  const raw = `${process.env.OWNER_USERNAME ?? ""},${process.env.OWNER_USERNAMES ?? ""}`;
  return new Set(
    raw
      .split(",")
      .map((name) => normalizeUsername(name))
      .filter((name) => name.length > 0),
  );
}

export type AccountTierInfo = {
  publicId: string;
  username: string;
  tier: AccountTier;
  canHostRanked: boolean;
  canManageTiers: boolean;
};

export type LocalAuthTokens = {
  jwt: string;
  expiresIn: number;
  refreshToken: string;
  account: { id: string; username: string };
};

// A fresh recovery code is returned alongside the tokens exactly once: at
// registration, after a recovery-code reset, and when regenerated on demand.
export type LocalAuthRegistration = LocalAuthTokens & { recoveryCode: string };

export type LocalAuthFailure = {
  code:
    | "invalid_username"
    | "invalid_password"
    | "username_taken"
    | "invalid_credentials"
    | "invalid_current_password"
    | "invalid_recovery_code"
    | "invalid_email"
    | "club_membership_required"
    | "club_roster_unavailable"
    | "rate_limited"
    | "failed";
};

export type LocalAuthResult =
  | { ok: true; tokens: LocalAuthTokens }
  | ({ ok: false } & LocalAuthFailure);

export class LocalAuthError extends Error {
  constructor(
    readonly code: LocalAuthFailure["code"],
    readonly status: number,
    // Extra public fields for the client (never credentials or roster data).
    readonly details?: Record<string, string>,
  ) {
    super(code);
  }
}

function isEnabledValue(value: string | undefined): boolean {
  return value === "1" || value?.toLowerCase() === "true";
}

export function isLocalAuthEnabled(): boolean {
  return isEnabledValue(process.env.LOCAL_AUTH);
}

export function localAuthBase(): string {
  const explicit = process.env.LOCAL_AUTH_BASE?.trim();
  if (explicit) return explicit.replace(/\/+$/, "");
  const domain = process.env.DOMAIN;
  if (!domain || domain === "localhost") {
    return "http://localhost:9000/api";
  }
  return `https://${domain}/api`;
}

/**
 * One-way "sign everyone out" switch. Any JWT issued before this instant and
 * any refresh session created before it are rejected. Set it to a Unix
 * timestamp in seconds (or an ISO 8601 date); unset/0 disables. Read per
 * request, so a restart with a new value applies on every worker.
 *
 * Set it to the current time to force every existing session to sign in again
 * (a token/session created in the same second survives; that is harmless).
 */
export function sessionsValidAfterMs(): number {
  const raw = process.env.AUTH_SESSIONS_VALID_AFTER?.trim() ?? "";
  if (raw.length === 0) return 0;
  const value = Number(raw);
  if (Number.isFinite(value)) {
    if (value <= 0) return 0;
    // Unix seconds are ~1.7e9; a JavaScript-style millisecond timestamp is
    // ~1.7e12. Accept both rather than locking everyone out over a unit slip.
    return value > 1e11 ? Math.floor(value) : Math.floor(value * 1000);
  }
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

type ScryptOptions = { N: number; r: number; p: number };

function scrypt(
  password: string,
  salt: Buffer,
  keylen: number,
  options: ScryptOptions,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, keylen, options, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, SCRYPT.keylen, SCRYPT);
  return [
    "scrypt",
    SCRYPT.N,
    SCRYPT.r,
    SCRYPT.p,
    salt.toString("base64"),
    hash.toString("base64"),
  ].join("$");
}

async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (
    !Number.isInteger(n) ||
    !Number.isInteger(r) ||
    !Number.isInteger(p) ||
    n <= 0 ||
    r <= 0 ||
    p <= 0
  ) {
    return false;
  }
  const salt = Buffer.from(parts[4], "base64");
  const expected = Buffer.from(parts[5], "base64");
  const actual = await scrypt(password, salt, expected.length, { N: n, r, p });
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

function validateUsername(username: string): string {
  const value = username.trim();
  if (value.length < 3 || value.length > 20 || !USERNAME_PATTERN.test(value)) {
    throw new LocalAuthError("invalid_username", 400);
  }
  return value;
}

function validatePassword(password: string): void {
  if (
    password.length < MIN_PASSWORD_LENGTH ||
    password.length > MAX_PASSWORD_LENGTH
  ) {
    throw new LocalAuthError("invalid_password", 400);
  }
}

function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function normalizeUsername(username: string): string {
  return username.trim().toLowerCase();
}

// Users may type the code with or without the separating dashes and in any
// case. Everything that is not a symbol of the alphabet is ignored, so pasting
// "ABCD-EFGH-..." and "abcdefgh..." both work.
export function normalizeRecoveryCode(code: string): string {
  return code
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .split("")
    .filter((char) => RECOVERY_CODE_ALPHABET.includes(char))
    .join("");
}

function generateRecoveryCode(): string {
  const bytes = randomBytes(RECOVERY_CODE_LENGTH);
  let code = "";
  for (let i = 0; i < RECOVERY_CODE_LENGTH; i++) {
    // 256 % 32 === 0, so the modulo is unbiased.
    code += RECOVERY_CODE_ALPHABET[bytes[i] % RECOVERY_CODE_ALPHABET.length];
    if (
      (i + 1) % RECOVERY_CODE_GROUP_SIZE === 0 &&
      i + 1 < RECOVERY_CODE_LENGTH
    ) {
      code += "-";
    }
  }
  return code;
}

function recoveryCodeHash(code: string): string {
  const normalized = normalizeRecoveryCode(code);
  return createHash("sha256").update(normalized).digest("hex");
}

function verifyRecoveryCode(code: string, storedHash: string): boolean {
  const actual = Buffer.from(recoveryCodeHash(code), "hex");
  const expected = Buffer.from(storedHash, "hex");
  if (actual.length !== 32 || expected.length !== 32) return false;
  return timingSafeEqual(actual, expected);
}

// Failed current-password / recovery-code checks, keyed by normalized username
// (recovery) or publicId (change), so one abused account cannot lock out
// another. In-memory only: a restart clears it, which is acceptable because the
// code itself has 100 bits of entropy.
type PasswordFailureWindow = { count: number; expiresAt: number };
const passwordFailures = new Map<string, PasswordFailureWindow>();

function assertPasswordAttemptsRemain(key: string): void {
  const window = passwordFailures.get(key);
  if (!window) return;
  if (window.expiresAt <= Date.now()) {
    passwordFailures.delete(key);
    return;
  }
  if (window.count >= PASSWORD_FAILURE_LIMIT) {
    throw new LocalAuthError("rate_limited", 429);
  }
}

function notePasswordFailure(key: string): void {
  const now = Date.now();
  const window = passwordFailures.get(key);
  if (!window || window.expiresAt <= now) {
    passwordFailures.set(key, {
      count: 1,
      expiresAt: now + PASSWORD_FAILURE_WINDOW_MS,
    });
    return;
  }
  window.count += 1;
}

function clearPasswordFailures(key: string): void {
  passwordFailures.delete(key);
}

function readCookie(req: Request, name: string): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: localAuthBase().startsWith("https://"),
    path: "/api/auth",
  };
}

export class LocalAuthStore {
  private accounts: AccountRecord[] = [];
  private loaded = false;
  private loading: Promise<void> | null = null;
  private writeChain: Promise<void> = Promise.resolve();
  // Mtime of accounts.json as of the last read. Workers only read the file,
  // and the master is its only writer, so this is how a tier grant made in
  // the master reaches an already-running worker without a restart.
  private accountsMtimeMs = 0;
  private privateKey: SigningKey | null = null;
  private publicJwkValue: JWK | null = null;

  constructor(
    private readonly dir: string = authDataDir(),
    private readonly base: string = localAuthBase(),
    private readonly audience: string = process.env.DOMAIN ?? "localhost",
  ) {}

  async init(): Promise<void> {
    if (this.loaded) return;
    this.loading ??= this.load()
      .then(() => {
        this.loaded = true;
      })
      .finally(() => {
        this.loading = null;
      });
    await this.loading;
  }

  private async load(): Promise<void> {
    await fs.mkdir(this.dir, { recursive: true, mode: 0o700 });
    await this.loadAccounts();
    await this.loadOrCreateKey();
  }

  private get accountsFile(): string {
    return path.join(this.dir, "accounts.json");
  }

  private get keyFile(): string {
    return path.join(this.dir, "jwt-key.json");
  }

  private async loadAccounts(): Promise<void> {
    let mtimeMs = 0;
    try {
      // Capture the mtime BEFORE reading. If another process replaces the
      // file between these two calls we may read the old contents, but the
      // stale mtime makes the next ensureAccountsFresh() read again. The
      // reverse order would store the new mtime next to old contents and
      // silently miss the update.
      mtimeMs = (await fs.stat(this.accountsFile)).mtimeMs;
      const raw = await fs.readFile(this.accountsFile, "utf8");
      const parsed = AccountsFileSchema.safeParse(JSON.parse(raw));
      if (!parsed.success) {
        throw new Error("invalid accounts file");
      }
      this.accounts = parsed.data.accounts;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      this.accounts = [];
    }
    this.accountsMtimeMs = mtimeMs;
    this.pruneSessions();
  }

  // The master owns writes; worker processes call this before reading so a
  // tier grant or new account is visible on the next request rather than only
  // after a restart.
  private async ensureAccountsFresh(): Promise<void> {
    let mtimeMs = 0;
    try {
      mtimeMs = (await fs.stat(this.accountsFile)).mtimeMs;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    if (mtimeMs === this.accountsMtimeMs) return;
    await this.loadAccounts();
  }

  private async loadOrCreateKey(): Promise<void> {
    try {
      const raw = await fs.readFile(this.keyFile, "utf8");
      const parsed = KeyFileSchema.safeParse(JSON.parse(raw));
      if (!parsed.success) throw new Error("invalid jwt key file");
      this.publicJwkValue = parsed.data.publicJwk as JWK;
      this.privateKey = await importJWK(parsed.data.privateJwk, "EdDSA");
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }

    const { publicKey, privateKey } = await generateKeyPair("EdDSA", {
      crv: "Ed25519",
      extractable: true,
    });
    const publicJwk: JWK = {
      ...(await exportJWK(publicKey)),
      alg: "EdDSA",
      kid: "local-1",
    };
    const privateJwk: JWK = {
      ...(await exportJWK(privateKey)),
      alg: "EdDSA",
      kid: "local-1",
    };
    const tmp = `${this.keyFile}.${process.pid}.tmp`;
    await fs.writeFile(
      tmp,
      JSON.stringify({ privateJwk, publicJwk }, null, 2),
      { mode: 0o600 },
    );
    await fs.rename(tmp, this.keyFile);
    this.publicJwkValue = publicJwk;
    this.privateKey = await importJWK(privateJwk, "EdDSA");
  }

  private pruneSessions(): void {
    const now = Date.now();
    for (const account of this.accounts) {
      account.sessions = account.sessions.filter((s) => s.expiresAt > now);
    }
  }

  private async persist(): Promise<void> {
    const snapshot: z.infer<typeof AccountsFileSchema> = {
      version: 1,
      accounts: this.accounts,
    };
    const data = JSON.stringify(snapshot, null, 2);
    const tmp = `${this.accountsFile}.${process.pid}.${Date.now()}.tmp`;
    const run = this.writeChain.then(async () => {
      await fs.writeFile(tmp, data, { mode: 0o600 });
      await fs.rename(tmp, this.accountsFile);
    });
    this.writeChain = run.catch(() => undefined);
    await run;
    try {
      this.accountsMtimeMs = (await fs.stat(this.accountsFile)).mtimeMs;
    } catch {
      // A stat failure only costs an extra reload on the next read.
    }
  }

  private findById(id: string): AccountRecord | undefined {
    return this.accounts.find((a) => a.id === id);
  }

  private findByUsername(username: string): AccountRecord | undefined {
    const normalized = normalizeUsername(username);
    return this.accounts.find(
      (a) => normalizeUsername(a.username) === normalized,
    );
  }

  private findByIdentifier(identifier: string): AccountRecord | undefined {
    return this.findById(identifier) ?? this.findByUsername(identifier);
  }

  private effectiveTier(account: AccountRecord | undefined): AccountTier {
    if (!account) return "player";
    if (ownerUsernameSet().has(normalizeUsername(account.username))) {
      return "admin";
    }
    return account.tier ?? "player";
  }

  private tierInfo(account: AccountRecord): AccountTierInfo {
    const tier = this.effectiveTier(account);
    return {
      publicId: account.id,
      username: account.username,
      tier,
      canHostRanked: tierCanHostRanked(tier),
      canManageTiers: tierCanManageTiers(tier),
    };
  }

  async accountTier(publicId: string): Promise<AccountTier> {
    await this.init();
    await this.ensureAccountsFresh();
    return this.effectiveTier(this.findById(publicId));
  }

  async canHostRanked(publicId: string): Promise<boolean> {
    return tierCanHostRanked(await this.accountTier(publicId));
  }

  async canManageTiers(publicId: string): Promise<boolean> {
    return tierCanManageTiers(await this.accountTier(publicId));
  }

  async accountTierInfo(identifier: string): Promise<AccountTierInfo | null> {
    await this.init();
    await this.ensureAccountsFresh();
    const account = this.findByIdentifier(identifier);
    return account ? this.tierInfo(account) : null;
  }

  // Admin-panel search. Matches username substrings and publicId prefixes;
  // an empty query lists the first accounts alphabetically. Never returns
  // password hashes or sessions.
  async searchAccounts(query: string, limit = 25): Promise<AccountTierInfo[]> {
    await this.init();
    await this.ensureAccountsFresh();
    const needle = normalizeUsername(query);
    const matches = this.accounts
      .filter(
        (account) =>
          needle.length === 0 ||
          normalizeUsername(account.username).includes(needle) ||
          account.id.toLowerCase().startsWith(needle),
      )
      .sort((a, b) => a.username.localeCompare(b.username));
    return matches
      .slice(0, Math.max(1, Math.min(limit, 100)))
      .map((account) => this.tierInfo(account));
  }

  // Admin password reset. No old password is required (the admin is the
  // authority), every refresh session for the account is cleared so other
  // devices are logged out, and the new hash is persisted. Access JWTs already
  // issued stay valid until they expire (<=15 minutes).
  async resetAccountPassword(
    identifier: string,
    newPassword: string,
  ): Promise<AccountTierInfo | null> {
    await this.init();
    await this.ensureAccountsFresh();
    validatePassword(newPassword);
    const account = this.findByIdentifier(identifier);
    if (!account) return null;
    account.passwordHash = await hashPassword(newPassword);
    account.sessions = [];
    // An admin reset is the recovery path for an account that lost both its
    // password and its code (or whose code may be compromised), so the old
    // code is retired. The owner can issue a new one after signing in.
    delete account.recovery;
    await this.persist();
    return this.tierInfo(account);
  }

  // Master-only write path: workers never call this, so accounts.json keeps a
  // single writer. Returns the effective tier (an owner stays admin even if a
  // stored value says otherwise).
  async setAccountTier(
    identifier: string,
    tier: AccountTier,
  ): Promise<AccountTierInfo | null> {
    await this.init();
    await this.ensureAccountsFresh();
    const account = this.findByIdentifier(identifier);
    if (!account) return null;
    if (tier === "player") delete account.tier;
    else account.tier = tier;
    await this.persist();
    return this.tierInfo(account);
  }

  private async signJwt(account: AccountRecord): Promise<string> {
    if (!this.privateKey) throw new LocalAuthError("failed", 500);
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({
      provider: "local",
      username: account.username,
    })
      .setProtectedHeader({ alg: "EdDSA", typ: "JWT" })
      .setSubject(uuidToBase64url(account.id))
      .setIssuer(this.base)
      .setAudience(this.audience)
      .setIssuedAt(now)
      .setExpirationTime(now + LOCAL_JWT_TTL_SECONDS)
      .setJti(randomUUID())
      .sign(this.privateKey);
  }

  private async createSession(
    account: AccountRecord,
  ): Promise<LocalAuthTokens> {
    const refreshToken = randomBytes(32).toString("base64url");
    const now = Date.now();
    account.sessions.push({
      tokenHash: tokenHash(refreshToken),
      createdAt: now,
      expiresAt: now + REFRESH_TTL_MS,
    });
    account.sessions.sort((a, b) => b.createdAt - a.createdAt);
    account.sessions = account.sessions.slice(0, MAX_SESSIONS_PER_ACCOUNT);
    await this.persist();
    return {
      jwt: await this.signJwt(account),
      expiresIn: LOCAL_JWT_TTL_SECONDS,
      refreshToken,
      account: { id: account.id, username: account.username },
    };
  }

  async register(
    username: string,
    password: string,
  ): Promise<LocalAuthRegistration> {
    await this.init();
    await this.ensureAccountsFresh();
    const displayName = validateUsername(username);
    validatePassword(password);
    if (this.findByUsername(displayName)) {
      throw new LocalAuthError("username_taken", 409);
    }
    const passwordHash = await hashPassword(password);
    if (this.findByUsername(displayName)) {
      throw new LocalAuthError("username_taken", 409);
    }
    const recoveryCode = generateRecoveryCode();
    const account: AccountRecord = {
      id: randomUUID(),
      username: displayName,
      passwordHash,
      createdAt: Date.now(),
      sessions: [],
      recovery: { hash: recoveryCodeHash(recoveryCode), createdAt: Date.now() },
    };
    this.accounts.push(account);
    return { ...(await this.createSession(account)), recoveryCode };
  }

  /**
   * `authorize` runs after the password has been verified but before a session
   * is created. The club-membership gate uses it so a non-member is refused
   * without a refresh token ever being issued, and a caller cannot probe the
   * roster without a valid password.
   */
  async login(
    username: string,
    password: string,
    authorize?: () => Promise<void>,
  ): Promise<LocalAuthTokens> {
    await this.init();
    await this.ensureAccountsFresh();
    const account = this.findByUsername(username.trim());
    if (!account) {
      throw new LocalAuthError("invalid_credentials", 401);
    }
    if (!(await verifyPassword(password, account.passwordHash))) {
      throw new LocalAuthError("invalid_credentials", 401);
    }
    if (authorize) await authorize();
    return this.createSession(account);
  }

  /**
   * Self-service password change for a signed-in account. Requires the current
   * password, so a stolen JWT alone cannot take the account over. Every other
   * refresh session is revoked; the session that made the request is kept so
   * the user is not logged out of the device they just used.
   */
  async changePassword(
    publicId: string,
    currentPassword: string,
    newPassword: string,
    keepRefreshToken?: string,
  ): Promise<void> {
    await this.init();
    await this.ensureAccountsFresh();
    const account = this.findById(publicId);
    assertPasswordAttemptsRemain(`change:${publicId}`);
    if (!account) {
      throw new LocalAuthError("invalid_current_password", 401);
    }
    validatePassword(newPassword);
    if (!(await verifyPassword(currentPassword, account.passwordHash))) {
      notePasswordFailure(`change:${publicId}`);
      throw new LocalAuthError("invalid_current_password", 401);
    }
    const keepHash = keepRefreshToken ? tokenHash(keepRefreshToken) : null;
    account.passwordHash = await hashPassword(newPassword);
    account.sessions = keepHash
      ? account.sessions.filter((session) => session.tokenHash === keepHash)
      : [];
    await this.persist();
    clearPasswordFailures(`change:${publicId}`);
  }

  /**
   * Forgot-password reset. Proves account ownership with the recovery code
   * issued at registration/regeneration, then sets a new password, revokes
   * every session and rotates the recovery code (so a leaked code cannot be
   * replayed). Returns a fresh session so the user is signed in straight away.
   */
  async resetPasswordWithRecoveryCode(
    username: string,
    recoveryCode: string,
    newPassword: string,
  ): Promise<LocalAuthRegistration> {
    await this.init();
    await this.ensureAccountsFresh();
    const key = `reset:${normalizeUsername(username)}`;
    assertPasswordAttemptsRemain(key);
    validatePassword(newPassword);
    const account = this.findByUsername(username);

    // Hash even when the account (or its code) is missing so a caller cannot
    // tell "unknown user" from "wrong code" by response timing.
    const storedHash = account?.recovery?.hash ?? "";
    const matches = storedHash
      ? verifyRecoveryCode(recoveryCode, storedHash)
      : false;
    if (!storedHash) recoveryCodeHash(recoveryCode);

    if (!account || !matches) {
      notePasswordFailure(key);
      throw new LocalAuthError("invalid_recovery_code", 401);
    }

    const nextRecoveryCode = generateRecoveryCode();
    account.passwordHash = await hashPassword(newPassword);
    account.sessions = [];
    account.recovery = {
      hash: recoveryCodeHash(nextRecoveryCode),
      createdAt: Date.now(),
    };
    const tokens = await this.createSession(account);
    clearPasswordFailures(key);
    return { ...tokens, recoveryCode: nextRecoveryCode };
  }

  /**
   * Issue a new recovery code for a signed-in account (the only way an account
   * created before this feature can get one). The previous code stops working
   * immediately. Requires the current password because the code is a takeover
   * credential.
   */
  async regenerateRecoveryCode(
    publicId: string,
    currentPassword: string,
  ): Promise<string> {
    await this.init();
    await this.ensureAccountsFresh();
    const account = this.findById(publicId);
    assertPasswordAttemptsRemain(`change:${publicId}`);
    if (!account) {
      throw new LocalAuthError("invalid_current_password", 401);
    }
    if (!(await verifyPassword(currentPassword, account.passwordHash))) {
      notePasswordFailure(`change:${publicId}`);
      throw new LocalAuthError("invalid_current_password", 401);
    }
    const recoveryCode = generateRecoveryCode();
    account.recovery = {
      hash: recoveryCodeHash(recoveryCode),
      createdAt: Date.now(),
    };
    await this.persist();
    clearPasswordFailures(`change:${publicId}`);
    return recoveryCode;
  }

  async hasRecoveryCode(publicId: string): Promise<boolean> {
    await this.init();
    await this.ensureAccountsFresh();
    return this.findById(publicId)?.recovery !== undefined;
  }

  async refresh(refreshToken: string): Promise<LocalAuthTokens> {
    await this.init();
    await this.ensureAccountsFresh();
    const hash = tokenHash(refreshToken);
    const now = Date.now();
    const cutoff = sessionsValidAfterMs();
    for (const account of this.accounts) {
      const index = account.sessions.findIndex(
        (s) => s.tokenHash === hash && s.expiresAt > now,
      );
      if (index === -1) continue;
      if (cutoff > 0 && account.sessions[index].createdAt < cutoff) {
        // Forced re-login: this session predates the cutoff.
        throw new LocalAuthError("invalid_credentials", 401);
      }
      account.sessions.splice(index, 1);
      return this.createSession(account);
    }
    throw new LocalAuthError("invalid_credentials", 401);
  }

  async logout(refreshToken: string): Promise<void> {
    await this.init();
    await this.ensureAccountsFresh();
    const hash = tokenHash(refreshToken);
    let changed = false;
    for (const account of this.accounts) {
      const before = account.sessions.length;
      account.sessions = account.sessions.filter((s) => s.tokenHash !== hash);
      if (account.sessions.length !== before) changed = true;
    }
    if (changed) await this.persist();
  }

  async verifyToken(
    token: string,
  ): Promise<
    { ok: true; claims: TokenPayload } | { ok: false; error: string }
  > {
    await this.init();
    if (!this.publicJwkValue) {
      return { ok: false, error: "local auth key unavailable" };
    }
    try {
      const key = await importJWK(this.publicJwkValue, "EdDSA");
      const { payload } = await jwtVerify(token, key, {
        algorithms: ["EdDSA"],
        issuer: this.base,
        audience: this.audience,
      });
      const parsed = TokenPayloadSchema.safeParse(payload);
      if (!parsed.success) {
        return { ok: false, error: "invalid token payload" };
      }
      const cutoff = sessionsValidAfterMs();
      if (cutoff > 0 && parsed.data.iat * 1000 < cutoff) {
        return { ok: false, error: "session revoked" };
      }
      return { ok: true, claims: parsed.data };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : "invalid token",
      };
    }
  }

  async userMeFromToken(
    token: string,
  ): Promise<
    { ok: true; response: UserMeResponse } | { ok: false; error: string }
  > {
    const result = await this.verifyToken(token);
    if (!result.ok) return result;
    await this.ensureAccountsFresh();
    const account = this.findById(result.claims.sub);
    const tier = this.effectiveTier(account);
    const username = result.claims.username ?? account?.username;
    if (!username) {
      return { ok: false, error: "account not found" };
    }
    return {
      ok: true,
      response: {
        user: { email: username },
        player: {
          publicId: result.claims.sub,
          adfree: true,
          unlimitedRanked: true,
          canCreatePublicLobbies: tierCanHostRanked(tier),
          canManageAccountTiers: tierCanManageTiers(tier),
          trustTier: "trusted",
          username,
          usernameBase: username,
          usernameStatus: "indefinite",
          usernameClaimExpiresAt: null,
          nextUsernameChangeAt: null,
          flares: [],
          achievements: { singleplayerMap: [] },
          friends: [],
          subscription: null,
          currency: { soft: 0, hard: 0 },
        },
      },
    };
  }

  async publicJwk(): Promise<JWK> {
    await this.init();
    if (!this.publicJwkValue) {
      throw new Error("local auth key unavailable");
    }
    return this.publicJwkValue;
  }
}

let singleton: LocalAuthStore | null = null;

export function getLocalAuth(): LocalAuthStore {
  singleton ??= new LocalAuthStore();
  return singleton;
}

export function resetLocalAuthForTests(): void {
  singleton = null;
  passwordFailures.clear();
}

export async function initLocalAuth(): Promise<void> {
  if (isLocalAuthEnabled()) await getLocalAuth().init();
}

function sendAuthError(res: Response, error: unknown): void {
  if (error instanceof LocalAuthError) {
    res.status(error.status).json({ error: error.code, ...error.details });
    return;
  }
  console.error("local auth request failed", error);
  res.status(500).json({ error: "failed" });
}

// Enforced only when CLUB_MEMBERS_ONLY is on. The password must already have
// been verified; the address is checked transiently and never stored.
async function assertClubMembership(email: string | undefined): Promise<void> {
  if (!clubMembersOnly()) return;
  const value = email?.trim() ?? "";
  if (!isEmailShaped(value)) {
    throw new LocalAuthError("invalid_email", 400);
  }
  const membership = await getClubRoster().check(value);
  if (membership === "unavailable") {
    throw new LocalAuthError("club_roster_unavailable", 503);
  }
  if (membership === "not_member") {
    throw new LocalAuthError("club_membership_required", 403, {
      formUrl: clubFormUrl(),
    });
  }
}

function credentialsFromBody(
  req: Request,
  res: Response,
): { username: string; password: string; email?: string } | null {
  const body = req.body as {
    username?: unknown;
    password?: unknown;
    email?: unknown;
  } | null;
  if (
    typeof body?.username !== "string" ||
    typeof body?.password !== "string"
  ) {
    res.status(400).json({ error: "invalid_request" });
    return null;
  }
  if (body.email !== undefined && typeof body.email !== "string") {
    res.status(400).json({ error: "invalid_request" });
    return null;
  }
  return {
    username: body.username,
    password: body.password,
    email: typeof body.email === "string" ? body.email : undefined,
  };
}

function setRefreshCookie(res: Response, tokens: LocalAuthTokens): void {
  res.cookie(LOCAL_REFRESH_COOKIE, tokens.refreshToken, {
    ...cookieOptions(),
    maxAge: REFRESH_TTL_MS,
  });
}

// Authenticated routes take the public id (the JWT subject), never a username
// from the body, so a caller cannot act on someone else's account.
async function authenticatedSubject(
  req: Request,
  res: Response,
  store: LocalAuthStore,
): Promise<string | null> {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    res.status(401).json({ error: "unauthorized" });
    return null;
  }
  const result = await store.verifyToken(header.slice("Bearer ".length));
  if (!result.ok) {
    res.status(401).json({ error: "unauthorized" });
    return null;
  }
  return result.claims.sub;
}

export function registerLocalAuthRoutes(app: Express): void {
  if (!isLocalAuthEnabled()) return;
  const store = getLocalAuth();
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "rate_limited" },
  });
  // Resets are unauthenticated, so they get a tighter per-IP budget on top of
  // the store's per-account failure window.
  const resetLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "rate_limited" },
  });
  const jsonBody = (
    req: Request,
    fields: string[],
  ): Record<string, string> | null => {
    const body = req.body as Record<string, unknown> | null;
    const values: Record<string, string> = {};
    for (const field of fields) {
      const value = body?.[field];
      if (typeof value !== "string") return null;
      values[field] = value;
    }
    return values;
  };

  app.post("/api/auth/register", limiter, async (req, res) => {
    const credentials = credentialsFromBody(req, res);
    if (!credentials) return;
    try {
      await assertClubMembership(credentials.email);
      const tokens = await store.register(
        credentials.username,
        credentials.password,
      );
      setRefreshCookie(res, tokens);
      res.json({
        jwt: tokens.jwt,
        expiresIn: tokens.expiresIn,
        recoveryCode: tokens.recoveryCode,
      });
    } catch (error) {
      sendAuthError(res, error);
    }
  });

  app.post("/api/auth/login", limiter, async (req, res) => {
    const credentials = credentialsFromBody(req, res);
    if (!credentials) return;
    try {
      const tokens = await store.login(
        credentials.username,
        credentials.password,
        () => assertClubMembership(credentials.email),
      );
      setRefreshCookie(res, tokens);
      res.json({ jwt: tokens.jwt, expiresIn: tokens.expiresIn });
    } catch (error) {
      sendAuthError(res, error);
    }
  });

  app.post("/api/auth/refresh", async (req, res) => {
    const refreshToken = readCookie(req, LOCAL_REFRESH_COOKIE);
    if (!refreshToken) {
      res.status(401).json({ error: "invalid_credentials" });
      return;
    }
    try {
      const tokens = await store.refresh(refreshToken);
      setRefreshCookie(res, tokens);
      res.json({ jwt: tokens.jwt, expiresIn: tokens.expiresIn });
    } catch (error) {
      res.clearCookie(LOCAL_REFRESH_COOKIE, cookieOptions());
      sendAuthError(res, error);
    }
  });

  // Forgot-password reset: username + the recovery code shown at signup, then a
  // new password. On success the account is signed in and gets a fresh code.
  app.post("/api/auth/reset", resetLimiter, async (req, res) => {
    const body = jsonBody(req, ["username", "recoveryCode", "newPassword"]);
    if (!body) {
      res.status(400).json({ error: "invalid_request" });
      return;
    }
    try {
      const tokens = await store.resetPasswordWithRecoveryCode(
        body.username,
        body.recoveryCode,
        body.newPassword,
      );
      setRefreshCookie(res, tokens);
      res.json({
        jwt: tokens.jwt,
        expiresIn: tokens.expiresIn,
        recoveryCode: tokens.recoveryCode,
      });
    } catch (error) {
      sendAuthError(res, error);
    }
  });

  // Change the password of the signed-in account. The current password is
  // required; the refresh session that made the request survives, every other
  // device is logged out.
  app.post("/api/auth/password", limiter, async (req, res) => {
    const subject = await authenticatedSubject(req, res, store);
    if (!subject) return;
    const body = jsonBody(req, ["currentPassword", "newPassword"]);
    if (!body) {
      res.status(400).json({ error: "invalid_request" });
      return;
    }
    try {
      await store.changePassword(
        subject,
        body.currentPassword,
        body.newPassword,
        readCookie(req, LOCAL_REFRESH_COOKIE) ?? undefined,
      );
      res.json({ ok: true });
    } catch (error) {
      sendAuthError(res, error);
    }
  });

  app.get("/api/auth/recovery", async (req, res) => {
    const subject = await authenticatedSubject(req, res, store);
    if (!subject) return;
    res.json({ enabled: await store.hasRecoveryCode(subject) });
  });

  // Generate a replacement recovery code for the signed-in account. The old
  // code stops working; the new one is returned once and never again.
  app.post("/api/auth/recovery", limiter, async (req, res) => {
    const subject = await authenticatedSubject(req, res, store);
    if (!subject) return;
    const body = jsonBody(req, ["currentPassword"]);
    if (!body) {
      res.status(400).json({ error: "invalid_request" });
      return;
    }
    try {
      const recoveryCode = await store.regenerateRecoveryCode(
        subject,
        body.currentPassword,
      );
      res.json({ recoveryCode });
    } catch (error) {
      sendAuthError(res, error);
    }
  });

  app.post("/api/auth/logout", async (req, res) => {
    const refreshToken = readCookie(req, LOCAL_REFRESH_COOKIE);
    if (refreshToken) {
      try {
        await store.logout(refreshToken);
      } catch (error) {
        console.error("local auth logout failed", error);
      }
    }
    res.clearCookie(LOCAL_REFRESH_COOKIE, cookieOptions());
    res.status(204).end();
  });

  app.get("/api/users/@me", async (req, res) => {
    const header = req.headers.authorization;
    if (!header?.startsWith("Bearer ")) {
      res.status(401).json({ error: "unauthorized" });
      return;
    }
    const result = await store.userMeFromToken(header.slice("Bearer ".length));
    if (!result.ok) {
      res.status(401).json({ error: "unauthorized" });
      return;
    }
    res.json(result.response);
  });

  const jwks = async (_req: Request, res: Response) => {
    res.json({ keys: [await store.publicJwk()] });
  };
  app.get("/api/.well-known/jwks.json", jwks);
  app.get("/.well-known/jwks.json", jwks);
}
