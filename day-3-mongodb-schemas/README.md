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

### Verification performed for this change

- `npm test` — passed (6 schema tests).
- `node --check mongo-init.js` and `node --check src/examples/createSampleData.js` — passed.
- Compose YAML parsed with the installed `js-yaml` parser; service definitions, healthy dependency, named volume, and absence of a published MongoDB port were checked.
- `npm run test:integration` — blocked by the sandbox denying MongoDB Memory Server's local socket bind (`EACCES 127.0.0.1`).
- Docker Engine reports version 28.5.1, but `docker compose version` reports that Compose is an unknown command; Docker also cannot read the user's Docker CLI config in this sandbox. Therefore Compose config/build/start/log/health and named-volume persistence commands could not be run here, and no Docker persistence result is claimed.
