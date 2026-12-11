# Day 6 — Online Exam Authentication

A standalone Express/MongoDB API for an online exam platform. It implements student registration, JWT login, protected question delivery and exam attempts, admin-only exam management, and student-owned attempt access. Public question responses never include answer keys.

## Architecture and login flow

```mermaid
sequenceDiagram
    participant Client
    participant API as Express API
    participant DB as MongoDB
    Client->>API: POST /api/auth/login (email, password)
    API->>DB: Find user and password hash
    DB-->>API: User record (hash selected privately)
    API->>API: bcrypt compare; sign JWT (sub, role, expiry)
    API-->>Client: User summary + JWT (no password)
    Client->>API: Protected request + Bearer JWT
    API->>API: Verify signature/expiry; apply role and ownership checks
    API->>DB: Read/write exam or owned attempt
    API-->>Client: Authorized resource or safe error
```

Public registration only creates `student` accounts. A JWT contains the user's database ID in `sub` and their role, is signed using `JWT_SECRET`, and expires after `JWT_EXPIRES_IN` (default one hour). Password hashes are selected out of ordinary user queries and omitted from JSON.

## API endpoints

All protected routes require `Authorization: Bearer <token>`.

| Method and path | Access | Purpose |
|---|---|---|
| `POST /api/auth/register` | Public | Register a student; `role` and other unsupported fields are rejected |
| `POST /api/auth/login` | Public | Verify credentials and return an expiring JWT |
| `GET /api/exams/:examId/questions` | Student | Get published exam questions and options, never answer keys |
| `POST /api/exams/:examId/attempts` | Student | Submit answers; server derives student ID from the token and creates an audit record |
| `GET /api/attempts/:attemptId` | Student owner or admin | View an attempt; students are queried by both attempt ID and authenticated student ID |
| `GET /api/admin/exams` | Admin | List/manage exams, including answer keys |
| `POST /api/admin/exams` | Admin | Create an exam and its question keys |
| `PUT /api/admin/exams/:examId` | Admin | Update exam title, publication state, or questions |

Authentication failures return **401**. Authenticated users without the required role return **403**. A student requesting another student's attempt gets **404**, avoiding disclosure that the record exists.

### Register and login examples

Register:

```json
{
  "name": "Sam Student",
  "email": "sam@example.test",
  "password": "choose-a-long-password"
}
```

Registration returns **201** and a student summary only. `password` and `role` are not returned; role is assigned as `student`.

Login:

```json
{
  "email": "sam@example.test",
  "password": "choose-a-long-password"
}
```

Login returns `data.user` and `data.token`. Invalid credentials use the same **401** message for an unknown email and a wrong password.

### Admin exam creation

After authenticating as an admin, `POST /api/admin/exams` accepts:

```json
{
  "title": "HTTP Basics",
  "published": true,
  "questions": [
    {
      "prompt": "Which protocol is used for secure web traffic?",
      "options": [
        { "key": "A", "text": "HTTP" },
        { "key": "B", "text": "HTTPS" }
      ],
      "correctOption": "B"
    }
  ]
}
```

The admin API may see the answer key. `GET /api/exams/:examId/questions` projects only question IDs, prompts, and option keys/text. `POST /api/exams/:examId/attempts` accepts only `{ "answers": [{ "questionId": "<question ObjectId>", "selectedOption": "B" }] }`; score is computed server-side. The client cannot supply `studentId`, score, or exam ID in the body.

## Models and audit trail

- **User:** name, normalized unique email, bcrypt password hash, and `student`/`admin` role. Passwords require at least 12 characters and are limited to bcrypt's 72-byte input limit.
- **Exam:** title, published flag, questions/options and a `correctOption` key configured `select: false`. Admin endpoints explicitly select keys; student question delivery does not.
- **Attempt:** immutable student reference, exam reference, submission timestamp, selected answers, score, and total question count. Student identity comes only from the verified JWT. Attempts have no update route.

Question correctness keys are needed only to calculate a score at submission. They are never included in the question delivery response or attempt response.

## Install and configure

Requirements: Node.js 18+ and MongoDB local or hosted.

```powershell
Set-Location .\day6
npm install
Copy-Item .env.example .env
```

Set values in `.env` locally:

```env
PORT=3000
MONGODB_URI=mongodb://127.0.0.1:27017/online_exam_platform
JWT_SECRET=<random-secret-at-least-32-characters>
JWT_EXPIRES_IN=1h
ADMIN_NAME=Platform Admin
ADMIN_EMAIL=admin@example.test
ADMIN_PASSWORD=<unique-password-at-least-12-characters>
```

Generate a production secret with a password manager or a cryptographically secure random generator. Never commit `.env` or use the example placeholder in production.

Start the API:

```powershell
npm start
```

Create an initial admin using the environment variables above. This script creates an admin directly in MongoDB; there is no public admin-registration endpoint:

```powershell
npm run create-admin
```

## Tests and verification

Run the local unit tests:

```powershell
npm test
```

Run MongoDB-backed API integration tests:

```powershell
npm run test:integration
```

Integration tests use `mongodb-memory-server`, including user registration/hash verification, login, invalid credentials and tokens, student/admin authorization, answer-key exclusion, scoring, and attempt ownership. The in-memory MongoDB requires the environment to permit downloading/starting MongoDB and local socket connections. Do not treat integration tests as passed unless that command reports success.

Verification in the current restricted environment: `npm test` passed 15 unit tests across 3 suites; `npm audit` reported zero vulnerabilities. The integration command was attempted, but MongoDB could not connect to its local ephemeral socket (`EACCES 127.0.0.1:<port>`). The eight database-backed integration cases are therefore unverified here.

## Day 13 — Real-time exam attempt tracking

Socket.IO now lets an authenticated student join an active exam, receive question content, save answers, navigate questions, and submit an attempt. The existing JWT middleware rules are reused: the handshake token is verified with the configured `JWT_SECRET`, only `student` tokens are accepted, and the student ID always comes from the signed token. Question payloads project only prompts and options; `correctOption` is never sent over Socket.IO.

### Architecture

```mermaid
flowchart LR
    Browser[Student Browser] --> Client[Socket.IO Client]
    Client --> Auth[Socket JWT Authentication Middleware]
    Auth --> SocketServer[Socket.IO Server]
    SocketServer --> Service[Exam Attempt Event Handlers]
    Service --> DB[(MongoDB)]
    DB --> Service
    Service -->|exam:joined, question:deliver, answer:saved, exam:updated, exam:error| SocketServer
    SocketServer --> Client
```

The existing Express app remains the HTTP API. `src/server.js` now attaches Socket.IO to the same HTTP server/port, and `src/realtime/attemptRealtime.js` owns the authenticated socket events.

### Events

Every client event requires an `eventId` (1–128 characters) and the required fields below. The server ignores no extra client data: unsupported fields such as `studentId`, `timestamp`, or `correctOption` are rejected. The server generates trusted student IDs, timestamps, audit records, and event IDs for server-side events.

| Direction | Event | Required payload | Result |
|---|---|---|---|
| Client → server | `exam:join` | `{ "examId": "...", "eventId": "join-uuid" }`; include `attemptId` when resuming | `exam:joined`, then `question:deliver` for an in-progress attempt |
| Client → server | `answer:submit` | `{ "examId": "...", "attemptId": "...", "questionId": "...", "answer": "B", "eventId": "answer-uuid", "sequenceNumber": 1 }` | `answer:saved` and `exam:updated` |
| Client → server | `question:navigate` | `{ "examId": "...", "attemptId": "...", "questionId": "...", "eventId": "navigate-uuid", "sequenceNumber": 2 }` | `question:deliver` and `exam:updated` |
| Client → server | `exam:submit` | `{ "examId": "...", "attemptId": "...", "eventId": "submit-uuid", "sequenceNumber": 3 }` | `exam:updated` with submitted status; completed result is saved to the existing `Attempt` collection |
| Server → client | `exam:joined` | Exam/attempt/student IDs, status, saved answers, current question, last sequence, timestamp | Confirms join or restores the current session |
| Server → client | `question:deliver` | Exam/attempt IDs, question ID, prompt, option keys/text, sequence, timestamp | Contains no answer key |
| Server → client | `answer:saved` | Event/exam/attempt/student/question IDs, selected option, sequence, timestamp | Confirms persistence; duplicate retries are marked `duplicate: true` |
| Server → client | `exam:updated` | Event type, status, current question, sequence and IDs | Synchronizes this student's other connected tabs/devices in the private attempt room |
| Server → client | `exam:error` | Safe message, code, timestamp | Reports authentication, ownership, validation, duplicate, or stale-event errors |

Socket.IO acknowledgement callbacks are also supported; an accepted event acknowledges with `{ "success": true }`, and a rejected event receives `{ "success": false, "code": "...", "message": "..." }`.

### Reconnection, authorization, duplicate and stale events

- The reusable `src/realtime/client.js` client enables Socket.IO automatic reconnection. On each connection it emits `exam:join`; after receiving `exam:joined` it retains the `attemptId` and server sequence number. The server returns the saved answer state, so the client restores the in-progress attempt instead of starting another one.
- Socket.IO buffers events emitted during a temporary disconnect. Event IDs make retries idempotent. The MongoDB update checks both the event ID and sequence number atomically with the answer/audit update, so retrying the same ID does not add another audit record.
- Every answer, navigation, and submission needs a strictly increasing positive `sequenceNumber`. An update with a sequence at or below the stored sequence is rejected as stale and cannot overwrite a newer answer.
- Attempts are queried by `_id`, `examId`, and the JWT's `studentId`; students receive the same `Attempt not found` response for missing or another student's attempt. Room names include both attempt and student IDs, and a socket joins only after the ownership check.
- Reconnection with a supplied attempt ID is ownership-checked and audited as `student_reconnected`; socket disconnects are recorded server-side as `student_disconnected`.
- Admin JWTs are not accepted by the student exam socket. Admin exam management continues over the existing protected HTTP endpoints.

Example Node client usage (after logging in through the existing API):

```js
const { createExamSocket } = require('./src/realtime/client');

const examSocket = createExamSocket({
  url: 'http://localhost:3000',
  token: studentJwt,
  examId: publishedExamId,
  onEvent: (name, payload) => console.log(name, payload)
});

// After exam:joined supplies the attempt ID:
examSocket.submitAnswer(questionId, 'B');
examSocket.navigate(nextQuestionId);
examSocket.submitExam();
```

Do not print or share real JWTs. Production clients should protect token storage, use HTTPS/WSS, and use an explicit origin allowlist if hosted on another origin.

### Database changes and audit trail

- New `RealtimeAttempt` documents store the active status, owner, exam, current question, saved answers, last accepted sequence, final result reference, and an embedded audit trail.
- Each audit entry is created by the server and includes `eventType`, `studentId`, `examId`, `attemptId`, `eventId`, server timestamp, sequence number, and server-constructed metadata. Events include exam start, join/rejoin, question view, answer submission, disconnect, and final submission.
- A partial unique index allows only one in-progress attempt for the same student and exam. Completed real-time attempts are converted into the existing immutable `Attempt` record; `realtimeAttemptId` has a unique sparse index to make finalization idempotent.
- This assignment stores the audit trail inside the attempt document so answer/state/audit updates are atomic. For long-running production exams, consider a separate append-only audit collection with retention controls and transactions.

### Setup and run

Install dependencies and configure the existing `.env`:

```powershell
Set-Location .\day6
npm install
```

The existing `.env.example` already provides the `PORT`, `MONGODB_URI`, and `JWT_SECRET` settings. Keep the JWT secret private. Start MongoDB, then run:

```powershell
npm start
```

The Express API and Socket.IO server share the configured `PORT` (default `3000`). A client connects to that same URL with the login token in the Socket.IO `auth.token` handshake field. The `socket.io-client` dependency and reconnection helper are included for the student client.

### Tests and verification

```powershell
npm test
npm run test:integration
```

The unit suite mocks the socket and Mongo models to check JWT authorization, safe question projection, persisted audit update payloads, duplicate event suppression, stale sequence rejection, cross-student attempt denial, final Attempt creation, and client reconnection behavior. The integration suite uses a real Socket.IO client/server and MongoDB Memory Server to exercise join, question delivery, answer save/deduplication, stale event rejection, disconnect/reconnect restoration, final submission, audit entries, and another student's denial.

**Verification in the current environment:** `npm test` passed 25 tests across 5 suites. `npm audit --omit=dev` reported zero production vulnerabilities. JavaScript syntax, package JSON parsing, and `git diff --check` passed. `npm run test:integration` was attempted, but MongoDB Memory Server could not connect to its local ephemeral port (`EACCES 127.0.0.1:<port>`). Both the pre-existing API integration suite and the new live Socket.IO suite are therefore unverified here; rerun the integration command on a machine that permits local MongoDB and Socket.IO sockets.

## Security notes and production limitations

- **Password storage:** bcrypt hashing limits damage if the user collection is exposed. Passwords are never returned by API responses.
- **JWT expiry:** short-lived tokens (one hour by default) limit the usefulness of stolen tokens. This stateless implementation does not revoke a token before expiry; production may add refresh-token rotation and revocation.
- **Transport:** use HTTPS end-to-end to protect bearer tokens in transit. Do not store tokens in insecure browser storage.
- **Authorization:** server-side role checks prevent students from using admin exam-management routes. Public registration cannot select a role.
- **IDOR:** the attempt lookup includes both the URL attempt ID and authenticated student ID for student requests; client-supplied user IDs are ignored.
- **Secret management:** JWT secret is configured via an ignored `.env` file locally or a managed secret store in deployment, never committed.
- **Answer keys:** hidden by default in normal exam queries and excluded from student-facing response mapping.

For production, also add rate limits for registration/login, email verification, password reset and breached-password checks, monitoring/alerting, key rotation, CORS policy, secure deployment secrets, backups, audit retention controls, and security review. HTTPS, safe token storage, account recovery, and JWT revocation are deployment/application responsibilities not implemented here.

## Assumptions

- This is a learning project, not a complete exam scheduling system.
- Admins are bootstrapped from trusted environment variables, not public registration.
- Students may submit a subset of questions; duplicate/unknown question IDs and invalid options are rejected.
- Scores are returned after submission; answer keys are never sent to students.
- A student cannot distinguish a nonexistent attempt from another student's attempt (both return 404).

## Day 16 — Asynchronous quiz result processing

### Why a queue is used

Quiz submission only stores the student's answers and a PENDING attempt immediately. Score calculation and feedback generation run afterward in a separate worker. This keeps the HTTP submission endpoint quick and prevents a temporary Redis or worker problem from deleting the saved attempt. Redis and BullMQ add infrastructure, but they provide retries, separate worker processes, visibility, and a durable local queue for a longer-running or failure-prone operation.

### Architecture

```mermaid
flowchart LR
  Student[Student HTTP or Socket.IO client] --> API[Express submission endpoint]
  API -->|Save immutable answers| Mongo[(MongoDB Attempt)]
  API -->|Job add| Redis[(Redis + BullMQ)]
  Redis --> Worker[BullMQ worker]
  Worker --> Exam[(MongoDB Exam answer keys)]
  Worker --> Mongo
  Worker -->|Permanent failure| DLQ[(quiz-result-dead-letter)]
  Student -->|GET attempt status| API
  API --> Mongo
```

The HTTP API and Socket.IO submission paths both create a PENDING Attempt and add the same job shape. The worker is the only component that calculates score and creates feedback.

### Job payload and queue configuration

The job name is `process-quiz-result`. BullMQ uses `quizAttemptId` as the deduplication/job ID:

```json
{
  "quizAttemptId": "attempt-object-id",
  "studentId": "student-object-id",
  "quizId": "exam-object-id",
  "submittedAt": "2026-01-01T00:00:00.000Z"
}
```

- Main queue: `quiz-result-processing`
- Dead-letter queue: `quiz-result-dead-letter`
- Maximum attempts: **3** (initial attempt plus two retries)
- Backoff: **exponential**
- Initial delay: **2 seconds**
- Completed jobs retain the newest 100 records; failed jobs remain so they can be inspected.

BullMQ retry delays follow the exponential strategy (approximately 2 seconds, then 4 seconds for the two retry attempts). The worker logs a structured failure event containing the job ID, attempt ID, attempt number, and failure reason, without student content or answer keys.

### Status and API behavior

Each Attempt exposes these processing states:

| Status | Student response |
|---|---|
| `PENDING` | The quiz is waiting for result processing |
| `PROCESSING` | The quiz is being evaluated |
| `COMPLETED` | The score and feedback are returned |
| `FAILED` | Processing failed after retries |

`GET /api/attempts/:attemptId` remains student-owner/admin protected and now returns:

```json
{
  "success": true,
  "data": {
    "quizAttemptId": "attempt-id",
    "status": "PROCESSING",
    "message": "Your quiz is being evaluated. Please wait.",
    "score": null,
    "feedback": null,
    "totalQuestions": 10,
    "submittedAt": "2026-01-01T00:00:00.000Z"
  }
}
```

Completed responses include the calculated score and feedback. A failed response does not disclose the internal worker exception.

If Redis cannot accept a newly submitted job, the HTTP submission still returns **201** because the Attempt was saved. The response marks `processing.queued: false` and instructs the student to use the reprocessing endpoint. `POST /api/attempts/:attemptId/requeue` is protected and resets a non-completed attempt to PENDING before re-enqueueing it.

### Idempotency and partial failure

The `quizAttemptId` is both the BullMQ job ID and the unique processing key. `processQuizResult`:

1. Verifies that the attempt belongs to the payload's exam and student.
2. Returns without database updates if the attempt is already `COMPLETED`.
3. Atomically marks the attempt `PROCESSING` and increments `processingAttempts`.
4. Reads the server answer key and calculates the score.
5. Performs an update only if the attempt is not already completed.

This makes a retry or duplicate delivery a no-op after completion and prevents duplicate feedback/score updates. If a worker fails after the processing marker but before completion, BullMQ retries; the failure listener restores non-completed attempts to PENDING between retries.

### Dead-letter handling

After the third attempt fails, the worker:

- Sets the Attempt status to `FAILED`.
- Stores a safe processing error.
- Adds a job to `quiz-result-dead-letter`.
- Includes the original job ID, original payload, failure reason, timestamp, and `attemptsMade`.

Inspect the dead-letter queue using BullMQ/Redis tools or a small queue inspector. Because the record contains only IDs and operational metadata, it can be manually reprocessed through `POST /api/attempts/:attemptId/requeue`.

### Run Redis, API, and worker

Set `REDIS_URL` in `.env`, for example:

```env
REDIS_URL=redis://127.0.0.1:6379
```

Start Redis locally with Docker:

```powershell
docker run --name learning-redis -p 6379:6379 -d redis:7-alpine
```

In separate terminals:

```powershell
Set-Location .\day6
npm start
```

```powershell
Set-Location .\day6
npm run worker
```

The API requires MongoDB and `JWT_SECRET`. Redis is needed only when a submission is queued or a worker processes jobs; a queue outage must not remove the saved submission.

### Tests

```powershell
npm test
```

The queue test suite verifies:

- HTTP submission creates a BullMQ job payload.
- A PENDING Attempt becomes completed by the processor.
- Score and feedback are generated.
- The first failed attempt remains retryable.
- A third failed attempt becomes `FAILED` and enters the dead-letter queue.
- A duplicate call for an already completed attempt performs no score update.

The actual unit-test run completed in this environment:

```text
Test Suites: 6 passed, 6 total
Tests:       29 passed, 29 total
Snapshots:   0 total
```

This is unit-level evidence for queue payload, result processing, retry-state transitions, duplicate processing, and dead-letter data. A live Redis, BullMQ retry timer, and MongoDB integration test requires running Redis and MongoDB and is not claimed here. Run `npm run test:integration` only in an environment that permits local MongoDB/HTTP sockets.

### Trade-offs

Asynchronous processing avoids blocking the submission response while the system calculates results and generates feedback. BullMQ provides retries, backoff, job IDs, worker concurrency, and a clean Redis-backed processing model. The trade-offs are Redis infrastructure, eventual consistency between submission and result, worker monitoring, and operational handling of failed/dead-letter jobs. This assignment does not add course progress or feedback tables; feedback is intentionally stored directly on the Attempt as a single generated summary.
