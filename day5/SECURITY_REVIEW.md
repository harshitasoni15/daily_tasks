# Day 12 — Job Application Tracker Security Review

## Project overview

Before this change, `day5` was a React 19/Vite frontend only. It kept sample and newly entered records in component state, so refreshing the page discarded changes. There was no backend, database, login, or API ownership check. As a result, the frontend could not safely support private, multi-user application records.

This change adds a small Express API beside the existing frontend. It provides registration, login, and authenticated application CRUD routes. The API uses an in-memory store for this assignment; it is a learning implementation, not production persistence. The existing React dashboard remains a local demo and is not yet connected to this API.

## Five important assets

1. **Account credentials** — email addresses and password material.
2. **Authentication tokens** — signed bearer tokens that authorize API requests.
3. **Application history** — company names, roles, stages, and application dates.
4. **Private notes** — interview preparation and personal reminders attached to applications.
5. **Follow-up schedules** — follow-up dates that reveal a user's job-search activity.

## Three realistic threats

| Threat | How it could happen | Possible harm | Mitigation |
|---|---|---|---|
| Unauthorized record access (IDOR) | A signed-in user changes an application ID in a request. | Exposure or modification/deletion of another user's job-search history and notes. | Require a signed token and scope every read/write/delete lookup by the authenticated owner. Return the same 404 for missing and non-owned IDs. |
| Credential or token compromise | A weak/reused password is guessed or a token is exposed through browser storage, logs, or an insecure connection. | An attacker can act as the user and access their applications. | Hash passwords with bcrypt, use a long environment-provided JWT secret and expiring HS256 tokens, avoid logging secrets, use HTTPS and safe token handling in a real deployment. Rate limiting and token revocation remain future work. |
| Injection or malicious input | Unexpected object values, unsupported fields, or oversized notes are sent instead of the expected form values. | Invalid data, attempted privilege assignment, excessive resource use, or unsafe rendering if a future view treats notes as HTML. | Validate exact fields and types, enforce lengths and stage/date allowlists, derive owner ID from the token rather than the body, cap JSON request size, and render user text as text rather than HTML. |

## Security checks

### A. Injection and input validation

- The API accepts only explicitly supported JSON fields. Client-supplied `ownerId`, role, and other unknown properties are rejected.
- Company, role, notes, stage, and date values are type/length/format checked; stages use a fixed allowlist.
- JSON request bodies are capped at 16 KB. The current store is an in-memory `Map`, not a database query, so MongoDB/SQL query injection is not applicable.
- React renders the existing dashboard's values as text nodes. Do not change this to `dangerouslySetInnerHTML` for notes.

### B. Broken access control

- **Before:** no server/API existed, so there was no authentication or server-side ownership boundary. Frontend-only controls cannot protect records.
- **After:** private application routes require a verified bearer token. The API obtains the owner ID from the token and filters list, get, update, and delete operations by that owner. The request body cannot choose the owner.
- A non-owner receives `404 Application not found`; the API does not reveal whether the ID belongs to another account.

### C. Sensitive data exposure

- Passwords are hashed with bcrypt (12 rounds); password hashes are never serialized to responses.
- Login returns the same error for an unknown email and a wrong password.
- Application responses omit the internal owner ID. API responses set `Cache-Control: no-store`; errors do not echo submitted notes or credentials.
- The API does not log credentials, tokens, or application data. The existing frontend still stores demo records in component memory only.

### D. Secrets handling

- `JWT_SECRET` is read from the environment and startup fails unless it has at least 32 characters. No insecure default secret is used.
- `.env.example` contains placeholders only. The repository `.gitignore` excludes `.env` and other `.env.*` files while allowing `.env.example`.
- Do not commit the real `.env`. Use HTTPS and a secret manager in a deployed environment.

## Vulnerability fixed: insecure record access

The original React-only implementation had no account identity or API ownership check. A browser-side check would not fix this because a user can directly issue requests or modify client code.

The new API verifies a signed JWT before accessing `/api/applications` and uses only `req.user.id` from the verified token when reading or changing the in-memory store. Every individual-record lookup uses `(ownerId, applicationId)`. If the ID belongs to another user, the lookup behaves as not found and no mutation occurs.

## Edge case: another user changes the application ID

First, User A creates an application and receives its `id`. User B signs in and substitutes that ID in their request:

```http
GET /api/applications/<USER_A_APPLICATION_ID>
Authorization: Bearer <USER_B_TOKEN>
```

Expected response:

```http
HTTP/1.1 404 Not Found
Cache-Control: no-store
Content-Type: application/json
```

```json
{
  "success": false,
  "message": "Application not found"
}
```

The same owner-scoped lookup is used for `PATCH` and `DELETE`, so changing the ID cannot update or remove User A's record. Automated handler tests simulate an authenticated principal from another account, verify the safe 404 error, and confirm the stored application remains unchanged. Separate tests verify that the bearer-token middleware extracts the ID from a valid signed token. This handler-level edge case was tested without opening a network listener; a live HTTP request has not been claimed.

## API routes and local setup

| Method | Route | Authentication | Result |
|---|---|---|---|
| `POST` | `/api/auth/register` | Public | Create an account with `{ "email": "...", "password": "12+ characters" }` |
| `POST` | `/api/auth/login` | Public | Return an expiring bearer token |
| `GET` | `/api/applications` | Required | List only the caller's applications |
| `POST` | `/api/applications` | Required | Create an application owned by the caller |
| `GET` | `/api/applications/:id` | Required | Get an owned application only |
| `PATCH` | `/api/applications/:id` | Required | Update an owned application only |
| `DELETE` | `/api/applications/:id` | Required | Delete an owned application only |

From `day5`, configure and start the API and frontend in separate terminals:

```powershell
Copy-Item .env.example .env
# Set JWT_SECRET in .env to a unique random value of at least 32 characters.
npm.cmd run api
```

```powershell
npm.cmd run dev
```

Vite proxies `/api` requests to the API on `127.0.0.1:3001`. The in-memory accounts and applications disappear when the API process restarts. The frontend demo remains independent; connecting its UI to authenticated API calls is a future integration step. Do not use the in-memory store as production persistence.

Example ownership request (replace placeholders with values from two local test accounts):

```powershell
curl.exe -i http://localhost:5173/api/applications/USER_A_APPLICATION_ID `
  -H "Authorization: Bearer USER_B_TOKEN"
```

Expected result is HTTP 404 with `{"success":false,"message":"Application not found"}`.

## Automated checks

Run the existing Vitest suite from `day5`:

```powershell
npm.cmd test
```

Security-specific tests cover invalid fields and stage values, JWT secret requirements, hashed passwords/no password exposure, invalid or missing bearer tokens, owner-scoped lists, attempted cross-user get/update/delete, unchanged records after denied writes, and successful owner update/delete.

**Verified here:** `npm.cmd test` passed all 15 tests across 3 files, and `npm.cmd run build` successfully built the Vite frontend. `npm.cmd audit --omit=dev` reported zero production vulnerabilities. JavaScript syntax, package JSON parsing, and `git diff --check` also passed. The API handler and security unit tests run without a database or network listener. A local HTTP smoke test was attempted, but the sandbox proxy returned an upstream connection error; a live HTTP/network integration test and production deployment review remain outstanding.

The API's in-memory store is not persistent, and there is no rate limiter, password reset, account deletion, token revocation, or production HTTPS termination in this assignment.
