# Day 3 — Clinic Appointment MongoDB Schemas

Patient and appointment persistence for a clinic appointment portal, implemented with Node.js and Mongoose. This project demonstrates models, validation, indexes, and a small service/example layer; it does not add HTTP routes.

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

Redis now optionally caches the existing `getPatientAppointments(patientId)` service query. This project still has no Express server or HTTP routes, so it does not expose a new `GET /api/appointments` endpoint. If an authenticated API is added later, this service can back a patient-scoped route such as `GET /api/patients/:patientId/appointments`; the route must derive or verify the patient ID from the authenticated identity before calling the service.

### Cache behavior

- **Cache key:** `appointments:patient:<patient ObjectId>`. Each patient's appointment list has a separate entry; no global appointment list is cached.
- **TTL:** `REDIS_CACHE_TTL_SECONDS`, default `60` seconds. The short expiry limits how long stale data can remain if invalidation fails.
- **Read:** validate the patient ID, look up the patient-scoped Redis entry, and return a hit without querying MongoDB. On a miss or Redis error, query MongoDB, populate only the patient's `fullName`, and attempt to cache the JSON-safe result.
- **Invalidation:** successful appointment creation, update, and deletion remove the corresponding patient's list key. Redis errors during invalidation are logged without patient details; the TTL is the fallback.
- **Privacy:** Redis keys and hit/miss logs contain no patient names, email, phone, or appointment reason. Cache payloads are patient-scoped and contain the fields returned by the existing appointment query. Redis should remain on a private network and use authentication/TLS in production. The project has no authentication middleware, so a future HTTP route must enforce ownership before this service is used; cache keys are not an authorization mechanism. Never cache credentials or tokens.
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
