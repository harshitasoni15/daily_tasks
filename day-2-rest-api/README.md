# Course Project Portfolio REST API

A beginner-friendly Express and MongoDB REST API for students to publish course projects and for students/instructors to browse projects and submit feedback.

## Technologies

- Node.js and Express.js
- MongoDB and Mongoose
- Jest and Supertest for integration testing
- `mongodb-memory-server` for isolated test data
- Postman collection for manual/API Runner testing

## Project structure

```text
day-2-rest-api/
├── src/
│   ├── config/db.js
│   ├── controllers/projectController.js
│   ├── middleware/errorHandler.js
│   ├── models/Feedback.js
│   ├── models/Project.js
│   ├── routes/projectRoutes.js
│   ├── app.js
│   └── server.js
├── screenshots/
├── tests/projects.test.js
├── postman/collection.json
├── .env.example
├── .gitignore
└── package.json
```

## Requirements and installation

- Node.js 18 or later
- npm
- MongoDB Community Server running locally, or a MongoDB Atlas connection string

From this directory, install dependencies:

```bash
npm install
```

Create a local `.env` file from the example. Do not commit `.env`:

```bash
cp .env.example .env
```

On Windows PowerShell, use:

```powershell
Copy-Item .env.example .env
```

## Environment variables and MongoDB

Set `MONGODB_URI` in `.env` to the connection URI for your MongoDB server, for example:

```env
PORT=3000
MONGODB_URI=mongodb://127.0.0.1:27017/course_project_portfolio
```

For Atlas, use the connection string supplied by your cluster and keep credentials private. Ensure the database user and network access rules are configured in Atlas. The application connects before it starts listening; a failed connection is reported and the server does not start.

## Start the server

```bash
npm start
```

For development with automatic restarts:

```bash
npm run dev
```

The API base URL is `http://localhost:3000` unless `PORT` is changed.

## Data models and validation

**Project** stores `title`, `description`, `technologies`, `githubUrl`, `liveUrl`, display `owner`, `ownerId`, `published`, and `createdAt`. Projects default to published; set `published: false` to keep a project out of the public listing.

**Feedback** stores a MongoDB `project` reference, `userId`, `feedbackText`, `rating`, optional visitor `name`/`email` and legacy `comment`, and `createdAt`. Feedback is kept in its own collection and related to its project by ObjectId. Project detail responses include a `feedback` array populated from that relationship.

Validation rules:

- Project title, description, technologies, GitHub URL, live demo URL, display owner, and owner ID are required.
- Technologies must be a non-empty array of non-empty strings.
- Both project URLs must use HTTP or HTTPS.
- Feedback user ID, non-empty feedback text, and integer rating are required. Optional email values must be valid.
- Rating must be an integer from 1 through 5.
- Feedback text/comment must be at most 500 characters.
- A project owner cannot submit feedback on their own project.
- IDs in project routes must be 24-character hexadecimal MongoDB ObjectIds.
- Invalid request data returns HTTP 400. Invalid data is rejected before creating a document.

## Endpoints

All successful responses use `{ "success": true, "data": ... }`. All errors use `{ "success": false, "message": "...", "error": { "code": "...", "details": "..." } }`.

### 1. Create a project

`POST /api/projects` — creates a published project and returns **201 Created**.

Request:

```json
{
  "title": "Portfolio API",
  "description": "A project portfolio API built for a course assignment.",
  "technologies": ["Node.js", "Express", "MongoDB"],
  "githubUrl": "https://github.com/example/portfolio-api",
  "liveUrl": "https://portfolio.example.com",
  "owner": "Student Developer",
  "ownerId": "student-owner-1"
}
```

Success response (generated values abbreviated):

```json
{
  "success": true,
  "data": {
    "_id": "MongoDB-generated ObjectId",
    "title": "Portfolio API",
    "description": "A project portfolio API built for a course assignment.",
    "technologies": ["Node.js", "Express", "MongoDB"],
    "githubUrl": "https://github.com/example/portfolio-api",
    "liveUrl": "https://portfolio.example.com",
    "owner": "Student Developer",
    "ownerId": "student-owner-1",
    "published": true,
    "createdAt": "2026-01-01T00:00:00.000Z"
  }
}
```

### 2. Get all published projects

`GET /api/projects` — returns **200 OK** and an array. The array is empty when there are no published projects.

```json
{
  "success": true,
  "data": []
}
```

Unpublished projects are excluded.

### 3. Get project details

`GET /api/projects/:id` — returns **200 OK** with project details and its feedback array. A valid ID that does not exist returns **404 Not Found**; malformed IDs return **400 Bad Request**.

```json
{
  "success": true,
  "data": {
    "_id": "MongoDB-generated ObjectId",
    "title": "Portfolio API",
    "description": "A project portfolio API built for a course assignment.",
    "technologies": ["Node.js", "Express", "MongoDB"],
    "githubUrl": "https://github.com/example/portfolio-api",
    "liveUrl": "https://portfolio.example.com",
    "owner": "Student Developer",
    "ownerId": "student-owner-1",
    "published": true,
    "createdAt": "2026-01-01T00:00:00.000Z",
    "feedback": []
  }
}
```

### 4. Submit feedback

`POST /api/projects/:id/feedback` — associates the submitted feedback with an existing project and returns **201 Created**.

Request:

```json
{
  "userId": "student-reviewer-1",
  "name": "Portfolio Visitor",
  "email": "visitor@example.com",
  "rating": 5,
  "feedbackText": "Clear presentation and a useful project."
}
```

`userId` must differ from the project's `ownerId`; a self-review returns **403 Forbidden**. For backwards compatibility, `comment` can be used instead of `feedbackText`; the API stores the canonical `feedbackText` too.

## Day 14 — Secure project file uploads

### Assumptions

Project portfolios commonly need screenshots and a PDF project report, so uploads complement an existing project showcase and feedback workflow. This backend currently has **no login/token-issuing endpoint and no frontend**. The file endpoints therefore accept a JWT from the surrounding authentication system; it must be signed with this API's `JWT_SECRET` and contain the authenticated user's ID in `sub` (or `userId`). The subject must match the project's existing `ownerId`. Do not use a client-supplied identity as authentication.

Uploads are private to the project owner. Only JPEG (`.jpg`/`.jpeg`), PNG, WEBP, and PDF are accepted, with a **5 MiB maximum**. The API checks the extension, declared MIME type, and detected file signature. Files are stored outside `src/` and are never exposed via static hosting.

### Upload flow

```mermaid
flowchart TD
    A[Owner selects a file] --> B[POST multipart request with Bearer JWT]
    B --> C{JWT authenticated?}
    C -- No --> X401[Return 401; do not parse/store file]
    C -- Yes --> D{Project exists and JWT subject owns it?}
    D -- No --> X403[Return 403 or 404; do not parse/store file]
    D -- Yes --> E[Check extension, declared MIME and 5 MiB limit]
    E --> F{File passes preliminary validation?}
    F -- No --> X415[Return 413 or 415]
    F -- Yes --> G[Detect actual file signature]
    G --> H{Detected type matches extension and MIME?}
    H -- No --> X415
    H -- Yes --> I[Generate UUID storage name]
    I --> J[Write to private storage directory]
    J --> K[Insert metadata only in MongoDB]
    K --> L[Return metadata and authenticated download URL]
    K -- Database failure --> M[Delete stored file and return generic 500]
    J -- Storage failure --> N[Return generic 500; no metadata created]
```

### Endpoints

All three endpoints require `Authorization: Bearer <JWT>`. The file form field is named `file`.

| Method | Route | Access |
|---|---|---|
| `POST` | `/api/projects/:id/files` | Project owner uploads one file; success is **201** |
| `GET` | `/api/projects/:id/files` | Project owner lists metadata for their files |
| `GET` | `/api/projects/:id/files/:fileId` | Project owner downloads the private file |

Example (run from a shell with `curl`; use a real token from the trusted authentication provider and never paste it into source control):

```bash
curl -i -X POST http://localhost:3000/api/projects/PROJECT_ID/files \
  -H "Authorization: Bearer YOUR_JWT" \
  -F "file=@./project-report.pdf;type=application/pdf"
```

Success response fields contain a generated metadata ID, sanitized original display name, detected MIME type, size, creation time, and an API `downloadUrl`. Neither the physical storage name nor server filesystem path is returned.

### Storage and failure handling

The `ProjectFile` MongoDB document holds the project and owner references, sanitized original display name, generated UUID filename, detected MIME type, and size. File bytes are written to `private-uploads/` by default (or an absolute `FILE_STORAGE_DIR` override). The directory is ignored by Git. The API does not expose it through `express.static`; downloads first verify the JWT, project ownership, file metadata association, and the generated storage-name format.

If MongoDB metadata insertion fails after bytes were written, the controller deletes the just-written file and returns the standard generic **500 Internal Server Error**. The actual error and storage path are not returned or logged. A storage write failure produces no metadata record. If cleanup itself fails, the API still returns a generic error; an orphaned file may need operator cleanup, so monitor storage health in production.

### API errors

- **401** — missing, invalid, or expired bearer token.
- **403** — valid user does not own the project.
- **404** — project or file is missing.
- **413** — upload exceeds 5 MiB.
- **415** — unsupported extension/MIME or actual file bytes do not match the claimed type.
- **500** — storage or database operation failed; no internal paths/details are returned.

### Setup and testing

Copy `.env.example` to `.env`, set `MONGODB_URI`, and set `JWT_SECRET` to a unique random secret of at least 32 characters that matches the trusted token issuer. Optionally set `FILE_STORAGE_DIR` to a private absolute directory outside the web root and source tree. Do not commit `.env` or uploaded bytes.

```powershell
Copy-Item .env.example .env
npm install
npm test
```

The upload tests use MongoDB Memory Server and a temporary storage directory. They cover a valid PDF upload and authorized download, an unsupported/mismatched file, a file over 5 MiB, unauthenticated upload, another owner's upload/download denial, and simulated MongoDB metadata failure with file cleanup. API integration tests need local MongoDB Memory Server sockets; report results only after `npm test` completes successfully.

### Day 14 verification

Verified in the current environment:

- `npm run test:unit` — **passed: 2 suites, 7 tests**, including signature validation, generated names, auth middleware, and cleanup when metadata insertion fails.
- `npm test` — attempted; the unit suites pass, but all 15 MongoDB-backed API tests stop during setup because MongoDB Memory Server cannot connect to its local ephemeral socket (`EACCES 127.0.0.1:<port>`). The valid multipart upload/download, authorization, oversized-file, and HTTP cleanup integration assertions are therefore **not verified here**. Run in an environment that permits local MongoDB and HTTP sockets.
- `node --check`, package JSON parsing, and `git diff --check` — passed.
- `npm audit --omit=dev` — **not clean**: it reports two critical advisories in the existing Mongoose/MongoDB driver chain. The installed Mongoose 8 release requires MongoDB driver `~6.20.0`; npm reports the available fix requires a breaking Mongoose 9 upgrade. I did not force a major version upgrade as part of this upload task.

No uploaded files or real user data were used. The unit test stores temporary PDF bytes in an OS temporary directory and removes them after completion.

## Error statuses and documented failure case

- **400 Bad Request** — required fields missing, invalid email/rating/comment/URL, or malformed ObjectId.
- **403 Forbidden** — the project owner attempted to submit their own feedback.
- **404 Not Found** — a valid project ID does not match an existing project.
- **500 Internal Server Error** — unexpected server/database errors; internal details are not returned.

Submitting feedback for a valid but nonexistent project ID returns exactly:

```json
{
  "success": false,
  "message": "Project not found",
  "error": {
    "code": "PROJECT_NOT_FOUND",
    "details": "No project exists with the supplied ID"
  }
}
```

The feedback lookup occurs before feedback creation, so this failure does not create a feedback document.

## Automated tests

Run the integration tests:

```bash
npm test
```

The tests start an isolated in-memory MongoDB instance, create projects with real database-generated ObjectIds, and cover project creation, published listing/empty listing, project detail, feedback creation, invalid input and ID handling, and the exact missing-project response including a no-feedback-saved assertion. No external MongoDB server or credentials are needed for this test command. Test results should be recorded only after running the command locally.

## Postman collection

Import [`postman/collection.json`](./postman/collection.json) into Postman. Start the server and run the collection in order. The create-project request stores its database-generated ID in the collection variable; subsequent requests reuse it. The collection includes the four API operations, project-not-found and feedback-not-found requests, invalid feedback, and malformed project ID checks. Pre-request scripts generate fresh, valid-looking IDs for the nonexistent-project checks.

## Screenshot evidence

No screenshots are fabricated or included as if tests had been run. Capture the actual Postman response after each request and save evidence in `screenshots/` using these suggested filenames:

1. `screenshots/01-create-project.png`
2. `screenshots/02-get-all-projects.png`
3. `screenshots/03-get-project-by-id.png`
4. `screenshots/04-submit-feedback.png`
5. `screenshots/05-project-not-found.png`

Each screenshot should show the request method/URL, response status, and response body. The folder is included in Git via `.gitkeep`; replace/add screenshots after capturing them in Postman.

## GitHub submission

From the repository root, stage and commit the assignment:

```bash
git add day-2-rest-api
git commit -m "Day 2: Design and implement REST APIs"
git push origin main
```

Confirm your intended branch and remote before pushing. `.env` is ignored; commit only `.env.example`, never real credentials.

## Day 10 — Testing Strategy

### Assumptions and business rules

- The existing Day 2 portfolio API is the application under test; its MongoDB-backed API and earlier tests are retained.
- A project has a non-empty title and description, a valid HTTP(S) GitHub URL and live demo URL, a display owner, and an `ownerId`.
- A feedback request supplies `userId`, integer `rating` 1–5, and non-empty `feedbackText`. An optional legacy `comment` is accepted as an alias for feedback text, and optional name/email metadata is retained.
- A user ID equal to the project's `ownerId` cannot submit feedback. A different user can.
- IDs are simple string identifiers in this assignment, not authenticated identities. Production must derive user ID from a verified login/token rather than trusting a request body.
- The integration test uses the existing `mongodb-memory-server` package. It does not need a real or hosted database.

### Unit versus integration tests

A **unit test** checks one small business rule directly, without HTTP or MongoDB. For example, `validateFeedbackRating(6)` must reject the rating. Assertions (`expect`) compare the actual result/error to what the rule expects. Each test is a separate case; boundaries such as 1, 5, empty values, and owner-equals-reviewer are edge cases. **Coverage** describes which code paths have tests; passing tests do not automatically mean every line or possible behavior is covered.

An **integration test** sends an HTTP request through Express with Supertest and MongoDB Memory Server. It checks routing, request validation, project lookup, ownership rules, persistence, HTTP status, and response JSON together. Unit tests isolate the rules; the API integration test checks that the pieces are connected correctly.

### Tools and project structure

- **Node.js** runs the JavaScript backend.
- **Express** maps HTTP routes to controllers.
- **Jest** runs tests and checks assertions.
- **Supertest** sends requests to the Express application and checks responses.
- **MongoDB Memory Server** supplies temporary, isolated data for API integration tests; nothing is written to a real DB.

Relevant Day 10 additions and updates:

```text
day-2-rest-api/
├── src/
│   ├── services/projectFeedbackRules.js
│   ├── controllers/projectController.js
│   └── models/{Project,Feedback}.js
├── tests/
│   ├── unit/projectFeedbackRules.test.js
│   └── projects.test.js
├── package.json
└── README.md
```

`projectFeedbackRules.js` holds the rules separately from Jest. `projects.test.js` is the existing Supertest integration suite, now extended for owner checks, request/response behavior, and persisted feedback. Jest already uses the Node test environment and finds `tests/**/*.test.js`; the timeout is set to 120 seconds for starting the in-memory MongoDB.

### Three unit test cases

| Test | Input and expected result | Assertion and bug prevented |
|---|---|---|
| Project validation | Empty title and missing description throw their validation errors; valid title/description and HTTP(S) GitHub/live URLs return `true`. Invalid URLs are rejected. | `toThrow`/`toBe(true)` prevents incomplete projects and malformed or unsafe links from being accepted. |
| Rating boundaries | Ratings 0 and 6 throw `INVALID_RATING`; 1 and 5 return `true`. | Prevents out-of-range or fractional ratings from corrupting project feedback scores. |
| Owner restriction | `projectOwnerId === userId` throws HTTP 403 rule `OWN_PROJECT_FEEDBACK_NOT_ALLOWED`; a different student succeeds. Empty text is also rejected. | Prevents self-review and empty feedback. |

### API integration test

The existing `POST /api/projects/:id/feedback` flow now accepts a `userId`, rating, and feedback text, looks up the project, checks that the submitter is not its owner, creates a Feedback document, and returns **201** with the stored feedback. The test verifies the response fields and queries MongoDB Memory Server to confirm the record was stored. Other integration cases verify that owner feedback returns **403** and is not stored, empty text returns **400**, and invalid ratings are rejected.

### Reproduced failure and fix

To demonstrate a bad change, I temporarily changed the rule from `rating > 5` to `rating > 6`, which incorrectly allowed rating 6. I ran:

```powershell
npx jest --runInBand tests/unit/projectFeedbackRules.test.js -t "rejects ratings below one and above five"
```

Jest failed on `validateFeedbackRating(6)` with:

```text
Expected asymmetric matcher: ObjectContaining {"code": "INVALID_RATING"}
Received function did not throw
```

Root cause: the upper-bound comparison mistakenly used 6 instead of 5. I restored `rating > 5`; the focused unit suite then passed all three tests. The incorrect condition is not present in the final implementation.

### Run the tests and read the results

From `day-2-rest-api`:

```powershell
npm ci
npm run test:unit
npm run test:integration
npm test
```

`PASS` means Jest ran the test and its assertions matched expected behavior. `FAIL` names the test and assertion where actual and expected values differ; read the first failure and its source line. The unit command should report **3 passing unit tests**. The integration command includes the full portfolio/Supertest suite, including feedback success, owner rejection, empty feedback, invalid rating, and persisted-record assertions. The full command runs both unit and integration test files.

### Verification evidence and limitations

- `npm run test:unit` — executed after the fix: **1 suite passed, 3 tests passed**.
- Controlled failing run — executed with the temporary rating-6 bug: failed as shown above; the correct implementation was restored and unit tests passed.
- `node --check` on the changed JavaScript and JSON parsing of the Postman collection — passed.
- `npm run test:integration` — attempted first with Jest's default 5-second hook timeout, then rerun after setting `testTimeout` to 120 seconds. MongoDB Memory Server then failed to connect because the sandbox denied its local socket (`connect EACCES 127.0.0.1:<port>`); the API integration assertions could not run here.
- `npm test` — not rerun after the focused integration run exposed the sandbox socket restriction; it includes the same blocked integration suite. Run it in a normal local environment after `npm ci`.
- `npm audit` — reports an existing critical `cross-spawn` advisory in the project's dependency tree. No broad dependency upgrade was made as part of this testing assignment.

No screenshots or successful API integration result are claimed where the environment did not produce them. To collect evidence locally, capture the Jest summary for `npm run test:unit`, the temporary failing test output above by repeating the controlled edit/run/restore steps, and the Supertest success response/test summary from `npm run test:integration` on a machine that can start the MongoDB Memory Server.

### Trade-off

Unit tests are fast and pinpoint which rule broke; integration tests give confidence that routing, validation, ownership lookup, and saving work together, but take longer and need an isolated database process. Start with the important business-rule boundaries and one end-to-end feedback flow, then add coverage as features grow. More tests improve regression detection, but increase runtime and maintenance.

### Git submission

From the repository root, review and commit only after you are satisfied with the tests:

```powershell
git status --short
git add day-2-rest-api
git diff --cached --check
git commit -m "test: add unit and integration tests for project feedback workflow"
```
