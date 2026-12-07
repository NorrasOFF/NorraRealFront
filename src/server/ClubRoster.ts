// Club membership roster (server-side only).
//
// The roster is a list of member email addresses. It is read from a local file
// (a copy of the club spreadsheet on the server's data volume) or from a URL (a
// Google Sheet published/exported as CSV). It is never committed to the repo,
// never sent to the client, and never written to accounts.json or the logs: the
// only thing a caller learns is member / not member / roster unavailable, plus
// the public membership form link on a miss.

import { promises as fs } from "fs";
import path from "path";

const DEFAULT_FORM_URL =
  "https://docs.google.com/forms/d/e/1FAIpQLScITCMeXqfqHYq_-U7AiL4T1wa0NjEG86DidqTuZBrxW51tzQ/viewform";
const DEFAULT_TTL_MS = 5 * 60 * 1000;
const MIN_TTL_MS = 10 * 1000;
const RETRY_WITHOUT_DATA_MS = 30 * 1000;
const FETCH_TIMEOUT_MS = 10 * 1000;
const MAX_ROSTER_CHARS = 5_000_000;

export type ClubMembership = "member" | "not_member" | "unavailable";

export type ClubRosterSource = {
  filePath?: string;
  url?: string;
  verifyUrl?: string;
  verifyToken?: string;
  ttlMs?: number;
  fetchImpl?: typeof fetch;
  now?: () => number;
};

function isEnabledValue(value: string | undefined): boolean {
  return value === "1" || value?.toLowerCase() === "true";
}

export function clubMembersOnly(): boolean {
  return isEnabledValue(process.env.CLUB_MEMBERS_ONLY);
}

export function clubRosterFile(): string | undefined {
  const value = process.env.CLUB_ROSTER_PATH?.trim();
  if (value) return value;
  // Default: a CSV dropped next to accounts.json on the data volume.
  const configured = process.env.AUTH_DIR?.trim() ?? "";
  const authDir =
    configured.length > 0 ? configured : path.join(process.cwd(), "auth-data");
  return path.join(authDir, "club-roster.csv");
}

// A published Google Sheet URL (or a link-viewable /edit URL, which is rewritten
// to its CSV export) is enough; no Google credentials are stored in the app.
export function clubRosterUrl(): string | undefined {
  const raw = process.env.CLUB_ROSTER_URL?.trim();
  if (!raw) return undefined;
  const match = raw.match(
    /^https:\/\/docs\.google\.com\/spreadsheets\/d\/([^/]+)\/(?:edit|view)(?:[?#].*)?$/,
  );
  if (match) {
    return `https://docs.google.com/spreadsheets/d/${match[1]}/export?format=csv`;
  }
  return raw;
}

export function clubFormUrl(): string {
  const configured = process.env.CLUB_FORM_URL?.trim() ?? "";
  return configured.length > 0 ? configured : DEFAULT_FORM_URL;
}

// Preferred mode for a private Google Sheet: ask a Web App (Apps Script bound to
// the sheet) whether one address is listed. The game never receives the list.
export function clubVerifyUrl(): string | undefined {
  const value = process.env.CLUB_VERIFY_URL?.trim() ?? "";
  return value.length > 0 ? value : undefined;
}

export function clubVerifyToken(): string {
  return process.env.CLUB_VERIFY_TOKEN?.trim() ?? "";
}

export function clubRosterTtlMs(): number {
  const raw = Number.parseInt(process.env.CLUB_ROSTER_TTL_MS ?? "", 10);
  if (!Number.isFinite(raw)) return DEFAULT_TTL_MS;
  return Math.max(MIN_TTL_MS, raw);
}

export function normalizeClubEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function isEmailShaped(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        cell += char;
      }
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (char !== "\r") {
      cell += char;
    }
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((value) => value.trim() !== ""));
}

const EMAIL_HEADER = /(e-?post|e-?mail|mail)/i;

function pickEmailColumn(rows: string[][]): {
  column: number;
  firstDataRow: number;
} {
  const header = rows[0] ?? [];
  // Only treat row 1 as a header when it contains no address itself; otherwise
  // a headerless roster's first member would be skipped.
  if (!header.some((value) => isEmailShaped(value))) {
    const named = header.findIndex((value) => EMAIL_HEADER.test(value));
    if (named >= 0) return { column: named, firstDataRow: 1 };
  }

  let bestColumn = 0;
  let bestCount = -1;
  const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
  for (let column = 0; column < width; column++) {
    let count = 0;
    for (const row of rows) {
      if (isEmailShaped(row[column] ?? "")) count++;
    }
    if (count > bestCount) {
      bestCount = count;
      bestColumn = column;
    }
  }
  return { column: bestColumn, firstDataRow: 0 };
}

export function emailsFromCsv(text: string): Set<string> {
  const rows = parseCsvRows(text);
  if (rows.length === 0) return new Set();
  const { column, firstDataRow } = pickEmailColumn(rows);
  const emails = new Set<string>();
  for (let i = firstDataRow; i < rows.length; i++) {
    const value = normalizeClubEmail(rows[i][column] ?? "");
    if (isEmailShaped(value)) emails.add(value);
  }
  return emails;
}

export function emailsFromJson(text: string): Set<string> {
  const emails = new Set<string>();
  const visit = (value: unknown): void => {
    if (typeof value === "string") {
      const email = normalizeClubEmail(value);
      if (isEmailShaped(email)) emails.add(email);
      return;
    }
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (value && typeof value === "object") {
      Object.values(value as Record<string, unknown>).forEach(visit);
    }
  };
  visit(JSON.parse(text));
  return emails;
}

export function parseClubRoster(
  text: string,
  kind: "csv" | "json",
): Set<string> {
  return kind === "json" ? emailsFromJson(text) : emailsFromCsv(text);
}

function kindFor(source: string): "csv" | "json" {
  return source.split("?")[0].toLowerCase().endsWith(".json") ? "json" : "csv";
}

export class ClubRoster {
  private members: ReadonlySet<string> = new Set();
  private loadedAt: number | null = null;
  private lastAttemptAt: number | null = null;
  private lastError: string | null = null;
  private inflight: Promise<void> | null = null;

  constructor(private readonly options: ClubRosterSource = {}) {}

  get size(): number {
    return this.members.size;
  }

  get loadedAtMs(): number {
    return this.loadedAt ?? 0;
  }

  get error(): string | null {
    return this.lastError;
  }

  private now(): number {
    return this.options.now ? this.options.now() : Date.now();
  }

  private ttl(): number {
    return this.options.ttlMs ?? DEFAULT_TTL_MS;
  }

  private async readSource(): Promise<{ text: string; kind: "csv" | "json" }> {
    const filePath = this.options.filePath;
    let fileError: unknown = null;
    if (filePath) {
      try {
        return {
          text: await fs.readFile(filePath, "utf8"),
          kind: kindFor(filePath),
        };
      } catch (error) {
        fileError = error;
      }
    }

    const url = this.options.url;
    if (url) {
      const fetchImpl = this.options.fetchImpl ?? fetch;
      const response = await fetchImpl(url, {
        redirect: "follow",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!response.ok) {
        throw new Error(`roster URL returned HTTP ${response.status}`);
      }
      const text = await response.text();
      if (text.length > MAX_ROSTER_CHARS) {
        throw new Error("roster response is too large");
      }
      return { text, kind: kindFor(url) };
    }

    throw fileError ?? new Error("no club roster source configured");
  }

  private async load(): Promise<void> {
    try {
      const { text, kind } = await this.readSource();
      const members = parseClubRoster(text, kind);
      if (members.size === 0) {
        throw new Error("roster contains no email addresses");
      }
      this.members = members;
      this.loadedAt = this.now();
      this.lastError = null;
      // Count only. The addresses themselves must never reach the logs.
      console.log(`club roster loaded: ${members.size} member(s)`);
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      console.warn("club roster refresh failed:", this.lastError);
      // Keep the previous snapshot: a transient outage must not lock the club
      // out. With no snapshot at all, check() reports "unavailable".
    } finally {
      this.lastAttemptAt = this.now();
    }
  }

  async reload(): Promise<void> {
    if (this.inflight) return this.inflight;
    this.inflight = this.load().finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  private async ensureFresh(): Promise<void> {
    const now = this.now();
    if (this.loadedAt !== null && now - this.loadedAt < this.ttl()) {
      return;
    }
    if (
      this.loadedAt === null &&
      this.lastAttemptAt !== null &&
      now - this.lastAttemptAt < RETRY_WITHOUT_DATA_MS
    ) {
      return;
    }
    await this.reload();
  }

  async check(email: string): Promise<ClubMembership> {
    if (this.options.verifyUrl) return this.verify(email);
    await this.ensureFresh();
    if (this.loadedAt === null) return "unavailable";
    return this.members.has(normalizeClubEmail(email))
      ? "member"
      : "not_member";
  }

  /**
   * Sends one address to the Apps Script verifier. The script runs as the sheet
   * owner, so the sheet can stay private; the token travels in the body (Apps
   * Script web apps do not expose request headers) and is the only secret.
   */
  private async verify(email: string): Promise<ClubMembership> {
    const url = this.options.verifyUrl;
    if (!url) return "unavailable";
    try {
      const fetchImpl = this.options.fetchImpl ?? fetch;
      const response = await fetchImpl(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: this.options.verifyToken ?? "",
          email: normalizeClubEmail(email),
        }),
        redirect: "follow",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!response.ok) {
        throw new Error(`verifier returned HTTP ${response.status}`);
      }
      const text = await response.text();
      if (text.length > MAX_ROSTER_CHARS) {
        throw new Error("verifier response is too large");
      }
      const payload = JSON.parse(text) as { member?: unknown };
      if (typeof payload.member !== "boolean") {
        throw new Error("verifier returned an invalid response");
      }
      return payload.member ? "member" : "not_member";
    } catch (error) {
      // Never include the address in the message.
      this.lastError = error instanceof Error ? error.message : String(error);
      console.warn("club membership check failed:", this.lastError);
      return "unavailable";
    }
  }
}

let singleton: ClubRoster | null = null;

export function getClubRoster(): ClubRoster {
  singleton ??= new ClubRoster({
    filePath: clubRosterFile(),
    url: clubRosterUrl(),
    verifyUrl: clubVerifyUrl(),
    verifyToken: clubVerifyToken(),
    ttlMs: clubRosterTtlMs(),
  });
  return singleton;
}

export function resetClubRosterForTests(): void {
  singleton = null;
}
