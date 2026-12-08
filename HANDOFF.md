# Handoff — club membership gate on local sign-in

> Future sessions: this file holds the current handoff. Overwrite it rather than
> appending; keep only the latest handoff. Write one only when the session leaves
> open items or partially verified work.

Companion notes: `testnotes.md` (no section for this work yet), and the club
spreadsheet `Medlemslista Off.xlsx` in the owner's school OneDrive.

## 1. Where things are

- Repo `C:\Users\ai51940\OpenFrontIO`, branch `defense-post-priority`.
- Token `H:\Documents\Hexfront-token.txt` has **expired** (GitHub 401 since
  ~6 Dec). `H:\Documents\norrasoff-token.txt` is valid for the same account and
  is used for pushes and PRs.
- Ship target: `origin` = `hexfront-dev/NorraRealFront-Remus-`, branch `main`
  (`git push origin HEAD:main`; use a credential-in-URL remote because the
  credential-manager prompts fail in this shell).
- Live app: Fly app `openfrontio`, built from `NorrasOFF/NorraRealFront` `main`.
  **Deployed 2026-12-07** (v204, image
  `deployment-01M98CHE52TD3WXKQYSW1Q6A50`) with PR #44 and PR #45. The club gate
  is **on** (`CLUB_MEMBERS_ONLY=1`) and `AUTH_SESSIONS_VALID_AFTER=1796655064`
  forced every session through it.
- The member list lives only in the private Google Sheet (link in
  `auth-data/club-sheet.txt`, gitignored). `auth-data/club-verify.txt` holds the
  Apps Script `/exec` URL and token. Both are gitignored and must never be
  committed: the repo is public and the list is minors' school email addresses.

## 2. What landed

1. **Server-side roster** (`src/server/ClubRoster.ts`). Reads a CSV/JSON roster
   from `CLUB_ROSTER_PATH` (default `AUTH_DIR/club-roster.csv`) or
   `CLUB_ROSTER_URL`, caches it for `CLUB_ROSTER_TTL_MS` (default 5 min), and
   keeps the last good snapshot if a refresh fails. A roster that loads zero
   addresses is treated as unavailable, not as an empty club. Emails are
   normalized (trim + lowercase), never logged, never returned to clients. A
   `docs.google.com/spreadsheets/d/<id>/edit` URL is rewritten to its CSV
   export; the sheet must be link-viewable (or published).
2. **Gate** (`src/server/LocalAuth.ts`). `CLUB_MEMBERS_ONLY=1` makes
   `/api/auth/register` and `/api/auth/login` require `email`. Registration
   checks the roster before creating the account. Login verifies the password
   first, then the roster, and only then creates a session (so no refresh token
   is issued to a non-member and the roster cannot be probed without a valid
   password). Codes: `invalid_email` 400, `club_membership_required` 403 with
   `{ formUrl }`, `club_roster_unavailable` 503.
3. **Client** (`src/client/Auth.ts`, `AccountModal.ts`). Sign-in/registration
   has a "School email (club members)" field; a 403 renders the message plus an
   "Open the membership form" link from the response. `en.json` gained
   `local_club_join`, `local_club_membership_required`,
   `local_club_roster_unavailable`, `local_email_placeholder`,
   `local_invalid_email` (sorted).
4. **Config docs** in `example.env`; `club-roster.*` added to `.gitignore`
   (defence in depth; `auth-data/` was already ignored).
5. **Seed**: the 12 Excel rows were exported by the owner into the Google
   Sheet (the workbook is 12 members + a header row, not 13 members).
6. **Private-sheet verifier** (`CLUB_VERIFY_URL` + `CLUB_VERIFY_TOKEN`). When
   set, this mode wins over the file/CSV roster: `check()` POSTs
   `{ token, email }` to a Google Apps Script Web App that reads the private
   sheet and answers `{ member: boolean }`. Nothing is cached, the address is
   never logged, and the game never receives the list. An HTTP/JSON error
   returns `unavailable` (503). The token travels in the body because Apps
   Script web apps do not expose request headers.
7. **Forced re-login** (`AUTH_SESSIONS_VALID_AFTER`). A Unix timestamp (seconds;
   milliseconds and ISO 8601 are also accepted). `verifyToken` rejects a JWT
   whose `iat` is before it and `refresh` rejects a session whose `createdAt`
   is before it; unset/0 disables. Set it to now and restart to force every
   existing session to sign in again. Local auth only, one-way in practice.

## 3. Verification

- `npx tsc --noEmit`, `npm run lint`, Prettier clean.
- New tests pass (31 across 5 files): `tests/server/ClubRoster.test.ts`,
  `tests/server/LocalAuthClubGate.test.ts`,
  `tests/client/AccountModalClubGate.test.ts`, plus the existing
  `LocalAuthRoutes` and `AccountModalReset` suites.
- `tests/server`: 823 passed, only the three documented pre-existing failures
  (`GameServerPhase`, `GameServerWire` golden, `HostedLobbyListing`).
- `TranslationSystem` still fails only on the four documented unused keys;
  `EnJsonSorted` passes.
- Not browser-tested: the component test covers the modal, the route test covers
  the wire. A real local-auth + gate run needs `LOCAL_AUTH=1`,
  `CLUB_MEMBERS_ONLY=1` and the dev server.
- **Live end-to-end (2026-12-07)**: all 12 Excel addresses return
  `member: true`, a probe returns `false`; `POST /api/auth/register` with an
  unlisted address returns 403 + `formUrl`, and with a listed address + a short
  password returns 400 `invalid_password` (gate passed, no account created).
  The live client bundle contains `local_club_join` and “School email (club
  members)”.

## 4. Open items (blocking the feature, not the code)

- **Verifier is live.** The Apps Script Web App (Execute as me, access anyone)
  reads the sheet and answers one boolean; the token travels in the POST body.
  `CLUB_VERIFY_URL`, `CLUB_VERIFY_TOKEN` and `CLUB_MEMBERS_ONLY=1` are Fly
  secrets. The URL/token are in `auth-data/club-verify.txt` (gitignored). The
  script selects the tab by `getSheetId() === 2001471094` and the email column
  by `/mail|e-?post/i`.
- **Contents**: all 12 Excel members were verified present on 2026-12-07.
- **Anyone can submit the form.** The form asks for an email as free text and
  the server trusts every row, so a fake submission becomes a login. Recommend
  an `approved`/`godkänd` column that the script requires, or manual review.
  Not implemented.
- **No email is bound to an account** (by design: "not stored anywhere"). Two
  accounts can use the same listed address, and removing a member does not end
  their session — refresh tokens live 30 days and `/api/auth/refresh` does not
  re-check. Revocation needs a stored email hash or account deletion.
- **Forgot-password bypass**: `POST /api/auth/reset` does not check the roster,
  so an existing account can reset with its recovery code and receive a session
  without the email. Not fixed.
- **Accounts not on the list are locked out** of both login and registration
  while the gate is on.
- **Token**: the current value is human-readable and contains non-ASCII. It
  works, but rotate to a 64-hex token if it was shared: change `TOKEN` in the
  script, deploy a new version (URL stays the same), then update the Fly secret.
- **Current deploy**: v204 from `a5467d0` plus the secret change. Cutoffs used:
  `1796651940`, then `1796655064`. Set a later value to force re-login again.
  `fly.toml` keeps `min_machines_running = 0`.
- 13th-member discrepancy resolved: the sheet is header + 12 rows.

## 5. Security notes (carried into the answer to the owner)

- Verifier mode keeps the list in Google; Fly holds only the URL and token and
  receives one boolean per login. A leaked URL without the token is inert; URL +
  token is a membership oracle (one guessed address at a time), not a download.
  Volume snapshots and `auth-data` never contain the list.
- The app exposes no endpoint that returns roster contents — only a boolean and
  the public form URL. Emails are not in `accounts.json`, the JWT, the client
  bundle or the logs.
- This is a membership gate, not authentication: school addresses are
  predictable, so a valid account holder can type someone else's address. Do
  not treat it as proof of identity.
- `LOCAL_AUTH` still reports `usernameStatus: "indefinite"` for every account
  (see the previous handoff caveat); do not change that without the owner.
- `fly.toml` keeps `min_machines_running = 0`; `AUTH_DIR` must stay on the
  `openfront_auth` volume.
