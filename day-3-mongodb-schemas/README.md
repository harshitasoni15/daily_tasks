# Day 3 — Clinic Appointment MongoDB Schemas

Patient and appointment persistence for a clinic appointment portal, implemented with Node.js and Mongoose. The original Day 3 scope was models, validation, indexes, and services. Day 15 adds a small Express API and patient authentication while keeping the existing service and cache architecture.

## Schemas and relationship

**Patient** stores `fullName`, `email`, `phoneNumber`, optional `dateOfBirth`, and automatic `createdAt`/`updatedAt` timestamps. Email is trimmed, lowercased, format-checked, and unique. Phone number and name are required, trimmed, and length-validated.

**Appointment** stores a required `patientId` ObjectId referencing the `Patient` model, `doctorName`, `appointmentDate`, `reason`, `status`, and timestamps. Status defaults to `pending` and is limited to `pending`, `confirmed`, `cancelled`, or `completed`. Appointments validate their patient reference against MongoDB before saving.

This is a one-to-many relationship: each appointment stores one patient reference; a patient can have any number of appointments. Referencing is preferable to embedding because appointment history can grow over time, appointments can be queried and updated independently, and patient documents stay compact. Appointment reads use `populate('patientId', 'fullName')` to return the related patient's name without selecting other patient fields.

## Validation and privacy

- Patient name, email, phone number, appointment doctor, date, reason, and patient reference are required.
- Emails must be valid and are stored lowercase; duplicate email errors become a safe `DUPLICATE_PATIENT_EMAIL` error.
- Date of birth cannot be in the future. Appointment dates must be valid dates; past dates are allowed for appointment history.
- Appointment reason is capped at 500 characters. Do not put diagnoses or unnecessary medical details in this field.
- Patient IDs must be valid ObjectIds and must refer to an existing patient.
- Mongoose validation and cast failures are normalized to a generic validation message; sensitive submitted values are not included in error messages or logs.

## Indexes

Exactly two application indexes are declared in the schemas:

1. **Unique `{ email: 1 }` on Patient**: speeds patient lookup by email during login or booking and prevents duplicate accounts. The trade-off is index storage and additional maintenance on inserts and email updates.
2. **Compound `{ patientId: 1, appointmentDate: 1 }` on Appointment**: supports filtering appointments for one patient and sorting them chronologically. The trade-off is additional storage and index maintenance on appointment inserts or changes to either indexed field.

The service query in `src/services/appointmentService.js` filters by `patientId`, sorts by `appointmentDate`, and populates only the patient's `fullName`.

## Setup

Requirements: Node.js 18+ and either a running MongoDB server or network access for `mongodb-memory-server` to download its test binary.

```bash
npm install
```

For a MongoDB server running directly on your computer, copy `.env.example` to `.env` and set `MONGODB_URI` to:

```env
MONGODB_URI=mongodb://127.0.0.1:27017/clinic_appointments
```

For hosted MongoDB, replace the example with your provider's URI locally. Never commit `.env` or credentials. The example file's Compose URI uses the internal hostname `mongo`; it is not the URI for a MongoDB server running on your host.

Create a sample patient and appointment, then retrieve the populated appointment list:

```bash
npm start
```

The script loads `.env`, connects to MongoDB, creates sample records using a generated test email, and prints appointment date/status plus the patient's name. The sample data is not automatically removed.

## Tests

Run the local schema/service validation tests (no running database required):

```bash
npm test
```

The database-backed integration suite uses `mongodb-memory-server`; its binary cache is directed to the ignored local `.cache/mongodb-binaries` folder. Run it separately:

```bash
npm run test:integration
```

The integration tests cover document creation, duplicate email enforcement, missing patient references, population, chronological queries, and compound-index usage. If your environment cannot download the memory-server binary or bind its local MongoDB port (as happened in the restricted execution sandbox), run the tests on a machine where MongoDB can run. Exact commands:

```bash
npm install
npm run test:integration
npm start
```

`npm run test:integration` uses an isolated in-memory database and does not require `MONGODB_URI`. Set `MONGODB_URI` for `npm start`. Do not claim database-backed tests passed unless that command completes successfully.

## Assumptions

- The project is a schema/service assignment, so no HTTP API or authentication flow is introduced.
- Email is the patient lookup key; email normalization is lowercase plus trim.
- Historical appointments may have dates in the past.
- A `reason` is required by the assignment but should contain only a brief, non-sensitive description.

## Day 6 — Docker Compose

Docker Compose starts the existing sample-data application and MongoDB together. This repository is a schema/service project, not an HTTP server: `npm start` creates a sample patient and appointment, prints a count, and exits. Consequently, the `app` service is a one-shot container and there is no application HTTP port to publish. MongoDB is not published to the host either; both services communicate on Compose's private default network.

### Docker files

- `Dockerfile` builds a production-only Node.js image and runs the existing `npm start` command as the unprivileged `node` user.
- `docker-compose.yml` defines the app and `mongo:7.0`, waits for MongoDB's health check before launching the app, and persists MongoDB data in the named `mongo_data` volume.
- `mongo-init.js` creates a separate app user with `readWrite` access only to the configured clinic database. The root credentials are reserved for MongoDB administration.
- `.dockerignore` keeps local dependencies, Git metadata, tests, and `.env` files out of the image build context.
- `.env.example` documents the variables; it contains placeholders, not real secrets.

### Environment setup

From this directory, copy the example and replace both placeholder passwords with strong, unique values:

```powershell
Copy-Item .env.example .env
```

`MONGODB_DATABASE` selects the database. `MONGODB_ROOT_USERNAME` and `MONGODB_ROOT_PASSWORD` initialize the MongoDB administrator. `MONGODB_APP_USERNAME` and `MONGODB_APP_PASSWORD` initialize the limited application account. `MONGODB_URI` is the application's connection string; its credentials and database must match the app-user and database values above. URI-reserved password characters must be percent-encoded in the URI. Keep `.env` private; the repository-level `.gitignore` already excludes it.

MongoDB's initialization script runs only when the data volume is empty. Changing initialization credentials later does not rotate existing MongoDB users automatically.

### Start, inspect, and stop

Run these commands from `day-3-mongodb-schemas`:

```powershell
docker compose config
docker compose up --build -d
docker compose ps
docker compose logs --no-color
docker compose logs mongo
docker compose logs app
docker compose down
```

The app container exits successfully after writing its sample records; MongoDB remains running. `docker compose ps -a` includes the one-shot app's exit status. Check database readiness with `docker compose ps` and look for the MongoDB service health status. The health check authenticates with the limited app user, so it only succeeds after MongoDB initialization has created that user. `depends_on: condition: service_healthy` gates app startup on this check, but it does not guarantee that later database operations will always succeed. The existing connection code propagates connection failures, and the sample script exits with a generic safe error rather than logging patient details or credentials.

`docker compose config` resolves environment variables and can display passwords and the connection URI. Use it locally for validation, but do not paste or share its rendered output.

### Persistence check

Count records using the limited app account, without printing patient data:

```powershell
docker compose exec mongo sh -lc 'mongosh --quiet --username "$MONGODB_APP_USERNAME" --password "$MONGODB_APP_PASSWORD" --authenticationDatabase "$MONGODB_DATABASE" "$MONGODB_DATABASE" --eval "JSON.stringify({ patients: db.patients.countDocuments(), appointments: db.appointments.countDocuments() })"'
```

Then recreate the containers and check the counts again:

```powershell
docker compose down
docker compose up --build -d
docker compose ps -a
docker compose exec mongo sh -lc 'mongosh --quiet --username "$MONGODB_APP_USERNAME" --password "$MONGODB_APP_PASSWORD" --authenticationDatabase "$MONGODB_DATABASE" "$MONGODB_DATABASE" --eval "JSON.stringify({ patients: db.patients.countDocuments(), appointments: db.appointments.countDocuments() })"'
```

The old records remain because `mongo_data` is a named volume; the one-shot sample script adds another sample on each fresh app-container creation. Do not use `docker compose down -v` for this check: `-v` deletes the persistent database volume. The sample records use fictional data only.

## Day 11 — Redis caching for patient appointments

Redis optionally caches the existing `getPatientAppointments(patientId)` service query. At the time of the Day 11 change, this project had no Express server or authentication. The Day 15 API now uses this patient-scoped service only after verifying a signed patient token; it does not accept a patient ID from the appointments-list URL.

### Cache behavior

- **Cache key:** `appointments:patient:<patient ObjectId>`. Each patient's appointment list has a separate entry; no global appointment list is cached.
- **TTL:** `REDIS_CACHE_TTL_SECONDS`, default `60` seconds. The short expiry limits how long stale data can remain if invalidation fails.
- **Read:** validate the patient ID, look up the patient-scoped Redis entry, and return a hit without querying MongoDB. On a miss or Redis error, query MongoDB, populate only the patient's `fullName`, and attempt to cache the JSON-safe result.
- **Invalidation:** successful appointment creation, update, and deletion remove the corresponding patient's list key. Redis errors during invalidation are logged without patient details; the TTL is the fallback.
- **Privacy:** Redis keys and hit/miss logs contain no patient names, email, phone, or appointment reason. Cache payloads are patient-scoped and contain appointment fields returned by the query. The API authenticates and scopes the patient before calling the service; cache keys are not an authorization mechanism. Redis should remain on a private network and use authentication/TLS in production. Never cache credentials or tokens.
- **Failure mode:** Redis is an optional cache. If unavailable, the service continues with MongoDB. Cache errors are logged without including patient data.

`src/config/redis.js` reads `REDIS_URL` and provides a reusable Redis client. `src/services/appointmentCache.js` owns the key format, TTL, and safe cache operations. `appointmentService.js` owns the cache-aside read and write invalidation behavior.

### Run Redis and tests

The Compose file starts Redis 7 alongside MongoDB. Redis has a `PING` health check and is not published to the host. The sample-data app waits for MongoDB, but does not require Redis to be healthy: Redis is optional, so a cache outage must not block database operations.

```powershell
Copy-Item .env.example .env
# Replace the MongoDB placeholder passwords in .env before starting Compose.
docker compose up -d mongo redis
docker compose ps
```

For running the Node.js example directly on your computer, configure `MONGODB_URI` for your local MongoDB and set `REDIS_URL=redis://127.0.0.1:6379` in `.env`. Start Redis separately (for example, `docker run -d --name clinic-redis -p 6379:6379 redis:7-alpine`; stop it with `docker stop clinic-redis`) or omit Redis and the service will use MongoDB directly. The Compose URL `redis://redis:6379` is only resolvable by containers on the Compose network.

Run cache/service unit tests, including the simulated Redis-unavailable case, cache expiry, patient key isolation, write invalidation, and ten-read query-count comparison:

```powershell
npm test
```

Run the existing MongoDB-backed integration suite separately:

```powershell
npm run test:integration
```

### Query-count and response-time comparison

The automated service test simulates ten requests while a cache entry remains valid and asserts **one MongoDB query**: request one misses and fills the cache; requests two through ten hit it. Without Redis, ten reads would issue ten MongoDB queries. This is a query-count test with a mocked cache, not a live Redis benchmark. No wall-clock latency measurement is claimed: cache hits avoid the MongoDB query and its network/processing cost, but the actual response-time improvement depends on deployment and data size and must be benchmarked in that environment.

### New service operations

`updateAppointment(appointmentId, updates)` accepts only `doctorName`, `appointmentDate`, `reason`, and `status`, and validates changes through Mongoose. `deleteAppointment(appointmentId)` removes an appointment. Both invalidate the associated patient's list after a successful database change. These are service functions, not new HTTP endpoints.

### Verification performed

- `npm test` — passed: 3 suites, 14 tests, including the cache hit/miss, TTL, invalidation, patient-key separation, and Redis-unavailable unit cases.
- The ten-read service test asserted one database query using a mocked cache; it is not a live Redis or latency benchmark.
- `npm run test:integration` — attempted, but MongoDB Memory Server could not connect because the sandbox denied its local socket (`EACCES 127.0.0.1:<port>`). The database-backed suite is not verified here.
- `docker compose config --quiet` — not verified because this environment reports that `docker compose` is an unknown command and cannot read the user's Docker CLI config. Redis container startup and its health check must be verified on a machine with Docker Compose available.
- No live Redis response-time measurement is claimed.

## Day 15 — Component-level system design and API

### Project status and scope

This repository contains the Clinic Portal's Node.js/Mongoose patient and appointment models, appointment services, MongoDB persistence, and an optional Redis cache. There is **no existing frontend, doctor account/role model, or reminder/notification workflow**. This task adds a small patient-facing REST API rather than a new UI, doctor subsystem, or queue. A doctor interface is shown as a future client in the diagram; staff authentication and doctor management still need product requirements before implementation.

### Component architecture

```mermaid
flowchart LR
  PatientUI[Patient web or mobile client]
  DoctorUI[Doctor interface - future]
  API[Express REST API]
  Auth[JWT authentication and patient ownership checks]
  PatientService[Patient registration and profile endpoints]
  AppointmentService[Appointment booking, listing, cancellation]
  Cache[(Optional Redis cache)]
  Mongo[(MongoDB: patients and appointments)]
  Queue[Reminder queue - not added]
  Mail[Email or SMS provider - not added]

  PatientUI -->|HTTPS JSON + bearer token| API
  DoctorUI -. future staff API and role checks .-> API
  API --> Auth
  Auth --> PatientService
  Auth --> AppointmentService
  PatientService --> Mongo
  AppointmentService --> Mongo
  AppointmentService -. patient-scoped cache-aside .-> Cache
  AppointmentService -. future asynchronous reminders .-> Queue
  Queue -. future worker .-> Mail

  subgraph ApiFailureBoundary[API request failure boundary]
    API
    Auth
    PatientService
    AppointmentService
  end
  Cache -. Redis failure: continue with MongoDB .-> AppointmentService
  Mongo -. database failure: return generic service error .-> API
```

### REST API responsibilities

| Method and route | Access | Responsibility |
|---|---|---|
| `POST /api/auth/register` | Public | Create a patient account, hash the password, return profile and short-lived token |
| `POST /api/auth/login` | Public | Verify credentials and return a token with generic invalid-credential errors |
| `GET /api/patients/me` | Patient JWT | Return only the authenticated patient's selected profile fields |
| `POST /api/appointments` | Patient JWT | Book for the authenticated patient; ignores/rejects client-supplied patient IDs |
| `GET /api/appointments/me` | Patient JWT | List only the authenticated patient's appointments |
| `PATCH /api/appointments/:appointmentId/cancel` | Patient JWT | Cancel only that patient's pending or confirmed appointment |
| `GET /health` | Public | Basic process health response; does not expose database details |

Use the token returned by registration/login as `Authorization: Bearer <token>`. Example booking body:

```json
{
  "doctorName": "Dr. Jordan Example",
  "appointmentDate": "2035-06-15T10:00:00.000Z",
  "reason": "Routine consultation"
}
```

Success returns **201 Created**. A conflicting active booking returns **409 Conflict**. Missing/invalid credentials return **401**. An attempt to access a missing or another patient's appointment returns the same **404** response to avoid confirming another patient's record exists. Invalid fields return **400**; database connectivity failures during requests return a generic **503**. Passwords are hashed with bcrypt; the stored `passwordHash` is excluded from normal patient queries and JSON output. JWTs use HS256, a one-hour expiry, issuer/audience checks, and a `JWT_SECRET` of at least 32 characters. Production must use HTTPS, a strong secret held by a secret manager, and shared rate limits on registration/login.

### Database design and booking safety

- `Patient` stores name, normalized unique email, phone, optional birth date, and an optional password hash. The password hash is populated for registered accounts only; existing sample patients remain compatible but cannot log in until migrated.
- `Appointment.patientId` references one patient. A patient can have many appointments; appointment reads populate only the patient's name.
- `Appointment` currently stores `doctorName` as a string, appointment timestamp, reason, and status. There is no `Doctor` model yet.
- Existing `{ patientId: 1, appointmentDate: 1 }` supports patient appointment history. A unique, case-insensitive partial index on `{ doctorName: 1, appointmentDate: 1 }` covers `pending` and `confirmed` appointments. MongoDB enforces this index atomically, preventing simultaneous requests from double-booking the same doctor and exact timestamp. Cancelled/completed appointments do not reserve a slot.
- For a larger clinic, replace free-text doctor names with a `Doctor` reference and model slot duration/time zones. This student implementation treats the exact stored timestamp as a slot.
- In production, ensure the new unique index is built before accepting bookings and resolve any existing duplicate active slots first. If automatic Mongoose index creation is disabled, deploy the index explicitly.

### Cache and queue decisions

Redis is **already present** and used for appointment reads, so the API reuses it rather than adding a second caching layer. Keys are `appointments:patient:<patientId>` with a 60-second default TTL. Appointment create/update/delete/cancel invalidates that patient's entry. Cache failure falls back to MongoDB; patient authentication/ownership is always checked before the service is called. Do not expose Redis publicly; use private networking, credentials, and TLS in production. Redis is optional and is not the source of truth.

No queue is added. There is no reminder delivery workflow or email/SMS integration, and synchronous booking does not need a broker. If scheduled reminders become a requirement, add a durable queue and worker later so provider outages/retries do not delay booking or fail the API request.

### Bottleneck, failure boundary, and scaling

- **Likely bottleneck:** popular doctors and appointment-list reads. The unique slot index makes booking correctness safe under concurrency; the patient/date compound index and patient-scoped Redis cache reduce read work. MongoDB remains authoritative.
- **Failure boundary:** Redis errors are isolated by the cache helper and fall back to MongoDB. Database failures return a generic 503 for affected requests; they do not return sensitive error details. The API must have MongoDB available at startup. A production deployment should add readiness checks, monitoring, and recovery procedures.
- **Scaling:** the API is stateless and can run multiple instances behind a load balancer; JWT authentication does not require sticky sessions. Shared Redis keeps patient cache entries common to instances. MongoDB indexes support the main queries. A read replica is a later option only if read volume justifies replication lag and operational cost.
- **Privacy:** patient records and appointment reasons are returned only behind patient JWT checks. This implementation has no clinician roles or doctor-record access, so the future doctor interface must not reuse patient authorization as a substitute for staff-specific role/record permissions.

### Setup and run

From `day-3-mongodb-schemas`, copy the example environment file and set local MongoDB connection details and a unique JWT secret:

```powershell
Copy-Item .env.example .env
npm install
npm run start:api
```

Set `MONGODB_URI`, `JWT_SECRET` (at least 32 characters), and optionally `PORT`, `REDIS_URL`, and `REDIS_CACHE_TTL_SECONDS`. Use `http://localhost:3000` for local development only. The existing `npm start` and Docker Compose one-shot sample-data workflow are preserved; run `npm run start:api` to start the HTTP server. The Compose file has not been changed to deploy a long-running API service.

Run fast tests with:

```powershell
npm test
npm run test:integration
```

### Day 15 verification

- Schema, cache, appointment-service, and authentication tests pass when run separately (password hashing/JWT, cache invalidation, and schema/index declarations are covered).
- The HTTP API tests use Supertest and require local socket access. In this execution environment they fail before reaching the app because the sandbox denies loopback connections (`EACCES 127.0.0.1:<port>`); route-level HTTP behavior is not verified here. Run `npm test` in an environment that permits local sockets to verify these tests.
- MongoDB-backed integration tests, including the unique booking constraint and index installation, also require MongoDB Memory Server local sockets and are not verified in this sandbox.
- `npm audit --omit=dev` reports two critical advisories in the existing Mongoose/MongoDB driver dependency chain. npm indicates the available fix requires a breaking Mongoose 9 upgrade; assess and schedule that upgrade before production rather than applying an unreviewed major-version migration here.
- No live Redis, database, or browser/frontend run is claimed. The architecture diagram distinguishes implemented API/cache/database components from future doctor UI and reminder queue components.
