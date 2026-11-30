# Handoff — club membership gate on local sign-in

> Future sessions: this file holds the current handoff. Overwrite it rather than
> appending; keep only the latest handoff. Write one only when the session leaves
> open items or partially verified work.

Companion notes: `testnotes.md` (no section for this work yet), and the club
spreadsheet `Medlemslista Off.xlsx` in the owner's school OneDrive.

## 1. Where things are

- Repo `C:\Users\ai51940\OpenFrontIO`, branch `defense-post-priority`.
- Token `H:\Documents\Hexfront-token.txt` authenticates as `hexfront-dev`.
- Ship target: `origin` = `hexfront-dev/NorraRealFront-Remus-`, branch `main`
  (`git push origin HEAD:main`; use a credential-in-URL remote because the
  credential-manager prompts fail in this shell).
- Live app: Fly app `openfrontio`, built from `NorrasOFF/NorraRealFront` `main`.
  This work is **not** there and **not** live.
- The real member list lives only in `auth-data/club-roster.csv` (gitignored)
  and on the Fly volume. It must never be committed: the repo is public and the
  list is minors' school email addresses.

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
5. **Seed**: `auth-data/club-roster.csv` was generated from the live Excel
   (12 addresses: 10 × elevmail.stockholm.se, 1 Gmail, 1 iCloud). The workbook
   is 12 members + a header row, not 13 members.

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

## 4. Open items (blocking the feature, not the code)

- **The form is not linked to a sheet yet.** In the form: Responses → Link to
  Sheets. Google Forms writes to Google Sheets, never to the `.xlsx` on the
  owner's PC. Either (a) publish that sheet as CSV and set `CLUB_ROSTER_URL`, or
  (b) keep it private and add a service-account reader (not implemented — the
  current code has no Google auth, so a private sheet will not work yet).
- **Anyone can submit the form.** The form asks for an email as free text and
  the server trusts every row, so a fake submission becomes a login within one
  TTL. Recommend an `approved`/`godkänd` column that the parser requires, or
  manual review before the sheet is published. Not implemented.
- **No email is bound to an account** (by design: "not stored anywhere"). Two
  accounts can use the same listed address, and removing a member does not end
  their session — refresh tokens live 30 days and `/api/auth/refresh` does not
  re-check the roster. Revocation needs a stored email hash or account deletion.
- **Deploy**: copy `club-roster.csv` to the Fly volume (or set the URL), set
  `CLUB_MEMBERS_ONLY=1` and `CLUB_FORM_URL`, then verify a member and a
  non-member on the live site.
- 13th-member discrepancy resolved: the sheet is header + 12 rows.

## 5. Security notes (carried into the answer to the owner)

- The roster file is plaintext on the machine/volume; anyone with `flyctl`
  access (`H:\Documents\fly-token.txt`) can read it via `fly ssh console`.
  Volume snapshots retain old copies.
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
