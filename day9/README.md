# Day 9 – Networking & HTTP Debugging

## Project overview

A small Express API for an online exam. It serves one seeded exam, accepts answers, and stores attempt/audit records in memory. It is an isolated Day 9 exercise; the existing Day 6 MongoDB exam API is unchanged.

**Technology:** Node.js 20+, Express 4, Node's built-in test runner, and `fetch`/`curl`. No database is required. The server defaults to port `3000`; the existing Day 5 Vite frontend defaults to `5173`.

## Request flow

```mermaid
flowchart TD
  Browser[Student browser] --> DNS[DNS resolves exam.example.test to an IP]
  DNS --> TCP[TCP connection to server IP and port]
  TCP --> TLS[TLS handshake for HTTPS]
  TLS --> HTTP[HTTP request: method, path, headers, optional JSON body]
  HTTP --> Express[Express API and CORS middleware]
  Express --> Questions[Exam and question data]
  Express --> Audit[In-memory attempt and audit trail]
  Questions --> Response[HTTP response: status, headers, JSON]
  Audit --> Response
  Response --> Browser
```

- **DNS** finds the IP address for a hostname. On local development (`localhost`), the machine resolves its own loopback address.
- **TCP** establishes a reliable connection between the browser and the server's IP/port.
- **TLS/HTTPS** encrypts traffic and authenticates a public server. Local HTTP on `localhost` in this demo has no TLS; production should use HTTPS.
- **HTTP** describes the request method/path/headers/body and the response status/headers/body. `GET` reads; `POST` submits.
- **CORS** is a browser rule for cross-origin requests. This API allows the configured `FRONTEND_ORIGIN`. A blocked browser request can still reach the API; the browser refuses to expose its response to JavaScript.

### Status code examples

| Code | Meaning | Exam example |
|---|---|---|
| 200 | OK | Exam questions or a saved attempt were returned. |
| 201 | Created | An answer submission created an attempt and audit record. |
| 400 | Bad Request | Malformed exam ID or missing/invalid answer fields. |
| 401 | Unauthorized | A protected exam API request has no valid login token (authentication is not implemented in this small demo). |
| 403 | Forbidden | This API rejects a request whose browser `Origin` is not configured. |
| 404 | Not Found | The requested exam or attempt does not exist. |
| 500 | Internal Server Error | An unexpected server failure; the response hides internal details. |
| 503 | Service Unavailable | A production API is temporarily down or overloaded; this demo has no maintenance/overload mode. |

## API endpoints

Seed exam ID: `64f000000000000000000001`  
Seed question ID: `64f000000000000000000101`

| Method and URL | Success | Purpose |
|---|---:|---|
| `GET /api/exams/:examId/questions` | 200 | Return questions and choices, never the answer key. |
| `POST /api/exams/:examId/attempts` | 201 | Accept `{ "studentId": "...", "answers": [{ "questionId": "...", "answer": "..." }] }`; validate it and create an attempt. |
| `GET /api/exams/:examId/attempts/:attemptId` | 200 | Return the attempt and its audit entries. |

IDs must be 24-character hexadecimal strings. Unknown valid IDs return 404; malformed IDs and invalid submissions return 400. Each audit entry records action, student ID, exam ID, question ID, submitted answer, and ISO timestamp. The server logs question requests, submissions (not the submitted answer), audit reads, rejected origins, and safe error names. A catch-all error handler returns generic 500 JSON.

## Install and run

From `day9`:

```powershell
Copy-Item .env.example .env
npm ci
npm start
```

The sample `.env` defaults are `PORT=3000` and `FRONTEND_ORIGIN=http://localhost:5173`. Edit `.env` to change them. The file is ignored by Git. To run without `.env`, the same defaults are used.

For browser testing, start the Day 5 Vite UI separately if desired:

```powershell
Set-Location ..\day5
npm ci
npm run dev
```

This backend is an API-only exercise and is not wired into the Day 5 tracker interface. Use the browser console to issue `fetch()` requests from the Vite origin for the CORS demonstration.

## Test locally

Run the automated API tests from `day9`:

```powershell
npm test
```

The automated suite directly exercises the Express route handlers and CORS middleware without opening a network socket. It verifies response status/body behavior and records required audit fields. A separate live HTTP/browser request could not be completed in this sandbox: loopback connections fail with `EACCES`, so do not treat these unit tests as browser-level or live-server verification.

Test the endpoints with curl (run in a terminal while the API is running):

```bash
curl -i http://localhost:3000/api/exams/64f000000000000000000001/questions

curl -i -X POST http://localhost:3000/api/exams/64f000000000000000000001/attempts \
  -H 'Content-Type: application/json' \
  -d '{"studentId":"student-42","answers":[{"questionId":"64f000000000000000000101","answer":"HTTPS"}]}'

# Copy the attemptId from the 201 response.
curl -i http://localhost:3000/api/exams/64f000000000000000000001/attempts/PASTE_ATTEMPT_ID

curl -i http://localhost:3000/api/exams/not-an-id/questions

curl -i -X POST http://localhost:3000/api/exams/64f000000000000000000001/attempts \
  -H 'Content-Type: application/json' \
  -d '{"studentId":"student-42","answers":[{"questionId":"64f000000000000000000101","answer":" " }]}'

curl -i http://localhost:3000/api/exams/64f000000000000000000099/questions
```

Expected statuses in order: **200, 201, 200, 400, 400, 404**. The answer submission response contains an `attemptId`, `submittedAt`, and an `auditTrail`; the final GET returns the same saved-in-process attempt. PowerShell users can invoke `curl.exe` explicitly. The response JSON is illustrative: generated attempt UUIDs and timestamps vary.

## Reproduce and fix a CORS failure

CORS is enforced by browsers, so use Chrome rather than relying only on curl:

1. Start the API with an intentionally incorrect allow-origin value. In PowerShell from `day9`:

   ```powershell
   $env:FRONTEND_ORIGIN = "http://localhost:5174"
   npm start
   ```

2. Start the Day 5 frontend on `http://localhost:5173`. Open Chrome DevTools (**F12**) → **Console**, and run:

   ```js
   fetch("http://localhost:3000/api/exams/64f000000000000000000001/questions")
     .then((response) => response.json())
     .then(console.log)
     .catch(console.error);
   ```

3. Before the fix, the API rejects the `localhost:5173` Origin with HTTP **403** and no `Access-Control-Allow-Origin` header. The browser console reports a CORS access-control error and JavaScript cannot read the response. In Network, inspect the request's `Origin`, status, and missing response header. The terminal prints a `cors_origin_rejected` JSON log.
4. Stop the API with Ctrl+C. Set `FRONTEND_ORIGIN=http://localhost:5173` in `.env`, restart with `npm start`, and repeat the fetch. It should return HTTP **200** and questions. A browser screenshot and curl output cannot be pre-supplied; capture these yourself to prove the before/after behavior.

The middleware-level CORS test was executed: `http://localhost:5174` is rejected with 403 and no allow-origin header; `http://localhost:5173` is accepted (204 for preflight, with the allow-origin header). The browser/DevTools failure and post-fix fetch were **not** executed here because the sandbox denies loopback connections. The Chrome error described above is the expected result to reproduce locally, not captured evidence.

Failure cause: the server's configured allowed origin did not exactly match the browser's scheme, hostname, and port. Fixing the allowlist resolves the browser policy error. Do not solve CORS by allowing every origin in production.

## Chrome DevTools evidence

1. Open the frontend at `http://localhost:5173`, then open DevTools with **F12**.
2. Select **Network**, enable **Preserve log**, and filter to **Fetch/XHR**.
3. Issue the `fetch()` request above (or send a request using a connected UI).
4. Select the request and capture **Headers** (Request URL/Method, Origin, response status and CORS headers), **Preview/Response** (question or error JSON), and **Timing**.
5. Capture one screenshot with the incorrect CORS origin and the Console error, then another after correction showing status 200 and the response.
6. Submit an answer and capture the 201 response with the attempt ID. Fetch that attempt and capture its audit trail. Avoid exposing real student information; the demo uses fictional IDs.

## Design decisions and limitations

- In-memory maps keep the exercise small and make it database-free. Restarting Node clears all attempts and audit records.
- The frontend and API are separate local origins/ports; explicit CORS configuration demonstrates browser cross-origin rules.
- The demo intentionally does not implement login, score calculation, persistent storage, TLS certificates, rate limiting, or production auditing. Never use it to store real student records.
- `PORT` allows an alternate port if another authorized service owns 3000. Diagnose the existing listener before stopping anything.

## Verification actually performed

- `npm ci` — passed; installed 69 packages and reported zero vulnerabilities.
- `npm test` — passed: 6 tests, 6 passed, 0 failed.
- `npm audit` — passed: zero vulnerabilities.
- `node --check src/app.js`, `node --check src/server.js`, and `node --check test/api.test.js` — passed.
- `npm start` — started successfully and printed `Exam debugging API listening on http://localhost:3000` and `Allowed frontend origin: http://localhost:5173`; the process was then stopped. This confirms startup, not successful HTTP connectivity.
- Live HTTP test attempt — blocked. Node fetch first routed loopback through the configured proxy and received a 502; after setting `NO_PROXY=127.0.0.1,localhost`, direct requests failed with `connect EACCES 127.0.0.1:<port>`. No successful curl response, Chrome DevTools capture, or live server restart is claimed.

## Suggested Git commands

From the repository root, stage only this assignment and commit after reviewing:

```powershell
git status --short
git add day9
git diff --cached --check
git commit -m "feat: add exam API networking and HTTP debugging demo"
```
