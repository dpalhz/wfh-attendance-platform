# WFH Attendance Platform

A work-from-home attendance app. Employees check in and out with a live camera photo, view their attendance history, and request corrections. Admins manage employee accounts, review corrections, and monitor attendance from the dashboard.

## Architecture

The React web app calls a NestJS API Gateway over REST. The gateway handles sessions and permissions and calls four NestJS services over gRPC. Each service uses its own MySQL schema. The gateway combines Employee and Attendance data for the admin dashboard. The browser uploads and retrieves photos directly from a private MinIO bucket using signed URLs.

```mermaid
flowchart LR
    Web["React · apps/web"] -->|REST| Gateway["NestJS API Gateway"]
    Gateway -->|gRPC| Auth["Auth · auth_db"]
    Gateway -->|gRPC| Employee["Employee · employee_db"]
    Gateway -->|gRPC| Attendance["Attendance · attendance_db"]
    Gateway -->|gRPC| Storage["Storage · storage_db"]
    Storage -->|Manages objects| MinIO["MinIO"]
    Web <-->|Signed PUT and GET| MinIO
```

The protobuf definitions are in [packages/contracts/proto](packages/contracts/proto). Run `pnpm codegen` to regenerate TypeScript types. The build and backend start commands also run code generation as needed. Services import the generated types from `@wfh/contracts/generated/`.

See [Database structure](#database-structure) for table ownership, column types, and relationships.

### Authentication and request context

The gateway is the only entry point for external requests. For each protected request it validates the access token and session with Auth Service once. It then signs a short-lived internal identity and sends it to the services in gRPC metadata. The services verify that identity locally and make no further session RPCs.

```mermaid
sequenceDiagram
    participant Web
    participant Gateway as API Gateway
    participant Auth
    participant Attendance
    participant Employee
    Web->>Gateway: Bearer access token, optional traceparent
    Gateway->>Auth: ValidateSession (once per request)
    Auth-->>Gateway: user, role, session
    Gateway->>Attendance: x-wfh-identity, traceparent, deadline
    Attendance->>Employee: same identity, new span, remaining deadline
    Employee-->>Attendance: response
    Attendance-->>Gateway: response
    Gateway-->>Web: response, X-Request-Id
```

- **Identity.** The internal identity is an RS256 JWT with issuer `wfh-api-gateway`, type `wfh-identity+jwt`, the services as its audience, and a 30-second lifetime. It carries the user ID, employee ID, role, and session. Each service checks the signature, issuer, audience, type, and expiry and allows 5 seconds of clock difference. The gateway builds outgoing metadata itself, so identity headers sent by a client never reach a service.
- **Service authentication.** gRPC connections use mutual TLS. Each process has its own certificate, and every service checks which caller may use each method, as defined in [grpc-transport.ts](packages/runtime/src/grpc-transport.ts). A valid user identity from a caller without permission for that method is rejected.
- **Authorization.** Services still enforce roles, resource ownership, and business rules with the verified identity, for example an employee can read only their own record.
- **Deadline and cancellation.** The gateway sets a 10-second deadline per request (`[http] request_timeout_ms`). Each RPC uses the shorter of its own timeout and the time left on the request. A client disconnect or an expired deadline aborts the request's signal, which cancels active gRPC calls. Services stop work at their next database statement. Cancellation does not roll back a committed transaction.
- **Recovery.** Compensation and reconciliation run in their own context with a separate timeout (`[provisioning] recovery_timeout_ms`), so a cancelled request still cleans up. They keep the original request ID for logs.

The shared implementation is in [packages/runtime](packages/runtime/src): `request-context.ts` for the request context and `internal-identity.ts` for identities.

### Logs

Every process writes one JSON line per event to standard output. Each line carries `service`, `requestId`, `traceId`, `spanId`, and `parentSpanId`, so you can follow one request through every service by its `requestId` or `traceId`.

| `event`                             | Written when                                                                      |
| ----------------------------------- | --------------------------------------------------------------------------------- |
| `http.request`                      | The gateway answers a request: method, path, status, and duration                 |
| `rpc.server`                        | A service finishes an incoming RPC: method, caller, user ID, status, and duration |
| `rpc.client`                        | A process finishes an outgoing RPC: method, status, and duration                  |
| `http.*`, `employee.*`, `storage.*` | Cancellations, timeouts, compensation, and reconciliation                         |

RPC lines include the request and response bodies. Passwords, tokens, usernames (login also accepts an email), emails, names, employee numbers, search text, free-text reasons, and signed URLs are replaced with `[redacted]`, and long values are shortened. Set `rpc_payloads = false` under `[logging]` in an app's `config.ini` to omit bodies, and change `level` there to adjust verbosity. Successful health checks are logged at `debug`. For readable output in a terminal, pipe the backend through `pnpm dlx pino-pretty`.

## Local setup

Follow these steps on macOS or Linux to run the whole platform on your machine and try the demo. Windows users can follow them in WSL 2.

### Requirements

| Tool                                                  | Version                                        | Check                        |
| ----------------------------------------------------- | ---------------------------------------------- | ---------------------------- |
| [Node.js](https://nodejs.org)                         | 22.13 or later in 22.x, or 24 or later         | `node -v`                    |
| [pnpm](https://pnpm.io/installation)                  | 10.22.0 (`corepack enable` installs it)        | `pnpm -v`                    |
| [Docker Desktop](https://docs.docker.com/get-docker/) | Compose v2, running                            | `docker compose version`     |
| OpenSSL and make                                      | Included on macOS and most Linux distributions | `openssl version`, `make -v` |

The app uses ports 5173 (web), 3000 (API), 3306 (MySQL), 9000 (MinIO), and 50051–50054 (gRPC). Stop anything else that uses them first. To check in, use a browser on a device with a camera.

### Run it

From the repository root:

```sh
make setup   # once; asks you to choose the admin password
make dev     # starts the backend and the web app
```

Open [http://127.0.0.1:5173](http://127.0.0.1:5173) and sign in as `admin` with the password you chose. Use `127.0.0.1`, not `localhost`, so session cookies match the local configuration. Then follow the [Demo walkthrough](#demo-walkthrough).

`make setup` checks the tools, installs dependencies, and creates `.env` and the local keys and certificates in `.secrets/`. It then starts MySQL and MinIO in Docker, applies the migrations, and creates the admin account. It is safe to rerun: existing secrets, data, and the admin password are kept. `make dev` stays in the foreground and prints the logs of every app. Press Ctrl+C to stop it.

Without make, run `pnpm setup:local` and `pnpm start:local` instead.

### Add demo data (optional)

```sh
make demo-data
```

This adds six employees, such as `alya.pratama`, with the password `Demo@123456`, plus weekday attendance with on-time, late, check-in-only, and check-out-only days, so the dashboard has something to show. Demo rows have no photos; record a real check-in to see the camera and upload flow. Rerunning it does not duplicate the records or change the admin.

### Day to day

| Command        | What it does                                                                               |
| -------------- | ------------------------------------------------------------------------------------------ |
| `make dev`     | Start everything. Docker must be running.                                                  |
| `make backend` | Start only the API and the gRPC services, for example with `make web` in a second terminal |
| `make setup`   | Run again after pulling changes to install new dependencies and apply new migrations       |
| `make test`    | Build and run the verification tests                                                       |
| `make check`   | Lint, type-check, check formatting, and test                                               |
| `make stop`    | Stop MySQL and MinIO; data is kept                                                         |
| `make reset`   | Delete the local database and uploaded files, after confirmation                           |
| `make`         | List every command                                                                         |

The logs are one JSON line per event; see [Logs](#logs). For readable output, run `make dev | pnpm dlx pino-pretty`.

### Troubleshooting

| Problem                                                       | Fix                                                                                                                            |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `Setup stopped: start Docker`                                 | Open Docker Desktop, wait until it is running, and rerun the command.                                                          |
| `Port 5173 is in use` or `EADDRINUSE`                         | Another copy of the app is running. Find it with `lsof -nP -iTCP:5173 -sTCP:LISTEN` (or 3000) and stop it.                     |
| `Set INTERNAL_GRPC_TLS_DIR …` or `Run pnpm setup:local first` | Start the app with `make dev`, which loads `.env` and the keys, rather than `pnpm start:backend`.                              |
| gRPC `UNAVAILABLE` or TLS errors in the logs                  | Run `make certs`, then restart. The local certificates last 30 days, and `make dev` renews them when they are about to expire. |
| The admin password is lost                                    | Run `make reset` and `make setup` to start over with a new password. This deletes local data.                                  |
| The camera does not open                                      | Allow camera access for `127.0.0.1` in the browser, or use a device with a camera.                                             |
| `ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY` during setup     | Run `pnpm install` once in a terminal and confirm, then rerun `make setup`.                                                    |

### Configuration

`make setup` generates `.env` from [.env.example](.env.example). Keep `.env` and `.secrets/` on your machine; both are ignored by Git.

| Setting                                                           | Purpose                                                              |
| ----------------------------------------------------------------- | -------------------------------------------------------------------- |
| `MYSQL_ROOT_PASSWORD`, `MYSQL_APP_PASSWORD`                       | MySQL credentials for migrations and application access              |
| `AUTH_JWT_PRIVATE_KEY_FILE`                                       | Key that signs access tokens. Defaults to `.secrets/auth-jwt.pem`.   |
| `INTERNAL_GRPC_TLS_DIR`                                           | CA and each process's mTLS certificate. Defaults to `.secrets/grpc`. |
| `INTERNAL_IDENTITY_PRIVATE_KEY_FILE`                              | Key the gateway uses to sign internal identities. Gateway only.      |
| `INTERNAL_IDENTITY_PUBLIC_KEY_FILE`                               | Key the gRPC services use to verify internal identities              |
| `EMPLOYEE_EMAIL_ENCRYPTION_KEY`, `EMPLOYEE_EMAIL_BLIND_INDEX_KEY` | Separate keys for email encryption and exact-match lookup            |
| `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`                          | Local MinIO operator credentials                                     |
| `STORAGE_S3_ACCESS_KEY`, `STORAGE_S3_SECRET_KEY`                  | Storage Service credentials for the private bucket                   |
| `MYSQL_HOST_PORT`, `MINIO_HOST_PORT`, `MINIO_WEB_ORIGIN`          | Local database and object store ports and the allowed browser origin |

Keep the email keys for as long as you retain the associated employee data. Non-secret settings live in `apps/<app>/config.ini`. If you change the MinIO port, update `internal_endpoint` and `browser_endpoint` in the Storage Service config. If you change the web origin, update the web config, the gateway’s `web_origin`, and `MINIO_WEB_ORIGIN`.

<details>
<summary>Manual setup: the commands the scripts run</summary>

#### 1. Install dependencies and generate local secrets

```sh
pnpm install --frozen-lockfile

(
  set -eu
  umask 077
  mkdir -p .secrets
  if [ ! -f .secrets/auth-jwt.pem ]; then
    openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 \
      -out .secrets/auth-jwt.pem
  fi
  bash infra/grpc/generate-local-credentials.sh .secrets/grpc

  if [ ! -f .env ]; then
    set -C
    while IFS= read -r line; do
      case "$line" in
        EMPLOYEE_EMAIL_*_KEY=)
          printf '%s%s\n' "$line" "$(openssl rand -hex 32)" ;;
        *_PASSWORD=|*_SECRET_KEY=)
          printf '%s%s\n' "$line" "$(openssl rand -hex 24)" ;;
        *)
          printf '%s\n' "$line" ;;
      esac
    done < .env.example > .env
  fi
)
```

The script uses [.env.example](.env.example) and preserves any existing `.env`, JWT key, and gRPC credentials. [generate-local-credentials.sh](infra/grpc/generate-local-credentials.sh) creates a local CA, one mTLS certificate per process, and the key pair that signs internal identities. The local certificates expire after 30 days. To renew them, delete `.secrets/grpc` and run the script again. Keep `.env` and `.secrets/` local.

#### 2. Start MySQL and MinIO and apply migrations

```sh
docker compose -f compose.yaml -f compose.local.yaml up -d --build --wait mysql minio
docker compose -f compose.yaml -f compose.local.yaml run --rm minio-init
pnpm db:migrate
```

The local Compose overlay exposes MySQL on loopback for the backend running on the host. `minio-init` creates the private `wfh-attendance` bucket and configures permissions for the Storage Service account. Each service keeps its migrations under `apps/<service>/migrations/`. Run `pnpm db:migrate` again after pulling schema changes. Stop the infrastructure with `docker compose -f compose.yaml -f compose.local.yaml down` to retain the data volumes.

#### 3. Seed the local admin

Choose a password of 12–128 characters. The command uses Auth Service’s Argon2id dependency and pipes the hash to the seed script.

```sh
(
  set -eu
  set -o pipefail
  printf 'Admin password: '
  IFS= read -rs admin_password
  printf '\n'
  printf '%s' "$admin_password" |
    node -e 'const { readFileSync } = require("node:fs");
      const { hash } = require("./apps/auth-service/node_modules/@node-rs/argon2");
      hash(readFileSync(0, "utf8")).then(console.log).catch(() => {
        console.error("Could not hash the admin password.");
        process.exitCode = 1;
      });' |
    docker compose exec -T mysql bash /opt/mysql/seed-admin.sh admin
)
```

Sign in as `admin`. Rerunning the seed preserves the password of an existing active admin.

#### 4. Start the backend and web app

In the first terminal, start the backend.

```sh
set -a
. ./.env
set +a
export MYSQL_HOST=127.0.0.1
export MYSQL_PORT="${MYSQL_HOST_PORT:-3306}"
export AUTH_JWT_PRIVATE_KEY_FILE="${AUTH_JWT_PRIVATE_KEY_FILE:-$PWD/.secrets/auth-jwt.pem}"
export INTERNAL_GRPC_TLS_DIR="${INTERNAL_GRPC_TLS_DIR:-$PWD/.secrets/grpc}"
export INTERNAL_IDENTITY_PRIVATE_KEY_FILE="${INTERNAL_IDENTITY_PRIVATE_KEY_FILE:-$PWD/.secrets/grpc/identity-signing.key}"
export INTERNAL_IDENTITY_PUBLIC_KEY_FILE="${INTERNAL_IDENTITY_PUBLIC_KEY_FILE:-$PWD/.secrets/grpc/identity-signing.pub}"
pnpm start:backend
```

Locally one shell starts every process, so each receives both identity keys. Only the gateway reads the private key. In a deployment, give the private key to the gateway alone.

In the second terminal, start the web app.

```sh
pnpm dev
```

Open [http://127.0.0.1:5173](http://127.0.0.1:5173). Use `127.0.0.1` consistently so browser requests and session cookies match the local configuration.

</details>

## Demo walkthrough

1. Sign in as the admin, open **Karyawan**, and choose **Tambah karyawan**. Enter a unique employee number (NIK), name, and email. Copy the temporary credentials before closing the dialog.
2. In a separate browser profile, sign in with the employee’s username or email and temporary password. Change the password when prompted, then sign in again with the new password.
3. In **Absensi**, choose **Check-in**, grant camera access, take a photo, review it, and submit. Repeat for **Check-out** with a new photo. Confirm both times and the **Lengkap** status under **Riwayat absensi**.
4. Return to the admin’s **Dashboard**. Under **Monitoring absensi**, search by name or NIK, check the recorded times, and open both photos. Change the reporting period and the summary date to see the KPIs and charts update.
5. To demonstrate a correction, select **Ajukan koreksi** in the employee’s **Koreksi absensi** page and request an earlier check-in. Approve the request in **Review koreksi** as the admin, then reopen the employee’s attendance history to confirm the effective check-in changed.

Use a device with a browser-accessible camera. The browser needs camera permission to capture and submit attendance photos.

## API overview

The local API is at `http://127.0.0.1:3000`. Login returns an access token. Send `Authorization: Bearer <accessToken>` on protected requests. Refresh and logout use the session cookie.

| Area                   | Main endpoints                                                                                                                                                                                                                                               |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Sessions               | `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `PATCH /auth/password`                                                                                                                                                                        |
| Employees              | `GET /employees/me`. Admins use `GET /employees`, `POST /employees`, `GET/PATCH/DELETE /employees/:id`, and `PATCH /employees/:id/reset-password`.                                                                                                           |
| Attendance             | `POST /attendance/check-in`, `POST /attendance/check-out`, `GET /attendance/me`. Admins use `GET /attendance` and `GET /attendance/:id/photo?type=CHECK_IN`.                                                                                                 |
| Files                  | `POST /files/presign-upload`, `POST /files/:id/confirm`, and `GET /files/:id/presign-download` for the file owner.                                                                                                                                           |
| Corrections            | `POST /corrections`, `GET /corrections/me`, and `POST /corrections/:id/cancel`. Admins use `GET /corrections`, `POST /corrections/:id/approve`, and `POST /corrections/:id/reject`. Authorized users fetch evidence through `GET /corrections/:id/evidence`. |
| Schedule and dashboard | `GET /work-schedule`. Admins use `PUT /work-schedule` and `GET /dashboard/admin/summary`.                                                                                                                                                                    |

List endpoints accept `page`, `pageSize`, `sortBy`, and `sortOrder` (`asc` or `desc`). They return `{ data, meta }` with a default of 10 and a maximum of 100 records per page. Dashboard filters include `month`, `year`, `date`, and `includeWeekends`. For a check-out photo, use `type=CHECK_OUT`.

## Database structure

MySQL 8.4 holds four service-owned schemas. The tables below reflect the schema after applying the migrations. `PK` means primary key, `FK` means a MySQL-enforced foreign key, and `NULL` in the rules column means the field is nullable. References across schemas use application IDs. Local MySQL runs in UTC. Attendance dates and schedule hours follow the Asia/Jakarta calendar. [MySQL configuration](compose.yaml)

| Schema                            | Owner              | Data                                                           |
| --------------------------------- | ------------------ | -------------------------------------------------------------- |
| [`auth_db`](#auth_db)             | Auth Service       | Login accounts, refresh sessions, and account provisioning     |
| [`employee_db`](#employee_db)     | Employee Service   | Employee profiles and lifecycle                                |
| [`attendance_db`](#attendance_db) | Attendance Service | Daily attendance, checkpoints, corrections, and work schedules |
| [`storage_db`](#storage_db)       | Storage Service    | Metadata for files stored in MinIO                             |

### Shared audit columns

These six columns are present in all 11 application tables below.

| Column       | MySQL type    | Rules                                                  | Purpose                                                      |
| ------------ | ------------- | ------------------------------------------------------ | ------------------------------------------------------------ |
| `created_by` | `CHAR(36)`    | NULL                                                   | User ID that created the row, when recorded                  |
| `created_at` | `DATETIME(6)` | NOT NULL, default `CURRENT_TIMESTAMP(6)`               | Row creation time                                            |
| `updated_by` | `CHAR(36)`    | NULL                                                   | User ID that last updated the row, when recorded             |
| `updated_at` | `DATETIME(6)` | NOT NULL, default `CURRENT_TIMESTAMP(6)`, auto-updated | Last database update time                                    |
| `deleted_by` | `CHAR(36)`    | NULL                                                   | User ID that soft-deleted the row, when recorded             |
| `deleted_at` | `DATETIME(6)` | NULL                                                   | Soft-deletion time, populated when the row is marked deleted |

### `auth_db`

#### `users`

Stores admin and employee login accounts. [Migration](apps/auth-service/migrations/0001_initial.up.sql)

| Column                 | MySQL type                   | Rules                                      | Purpose                                                                                          |
| ---------------------- | ---------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| `id`                   | `CHAR(36)`                   | PK                                         | User UUID                                                                                        |
| `employee_id`          | `CHAR(36)`                   | NULL, unique                               | Employee profile ID in `employee_db.employees`. Admin accounts can have no profile               |
| `username`             | `VARCHAR(100)`               | NOT NULL, unique                           | Login username                                                                                   |
| `password_hash`        | `VARCHAR(255)`               | NOT NULL, ASCII with `ascii_bin` collation | Argon2id password hash                                                                           |
| `role`                 | `ENUM('ADMIN', 'EMPLOYEE')`  | NOT NULL                                   | Account authorization role                                                                       |
| `status`               | `ENUM('ACTIVE', 'INACTIVE')` | NOT NULL, default `ACTIVE`                 | Whether the account can sign in                                                                  |
| `must_change_password` | `BOOLEAN`                    | NOT NULL, default `FALSE`                  | Requires a password change after sign-in when set                                                |
| `session_version`      | `INT UNSIGNED`               | NOT NULL, default `1`                      | Account-level version used to invalidate existing sessions after events such as a password reset |

#### `refresh_tokens`

Stores refresh-session state. [Migration](apps/auth-service/migrations/0001_initial.up.sql)

| Column       | MySQL type    | Rules                      | Purpose                                     |
| ------------ | ------------- | -------------------------- | ------------------------------------------- |
| `id`         | `CHAR(36)`    | PK                         | Session UUID                                |
| `user_id`    | `CHAR(36)`    | NOT NULL, FK to `users.id` | Account that owns the session               |
| `token_hash` | `BINARY(32)`  | NOT NULL, unique           | SHA-256 hash of the current refresh token   |
| `expires_at` | `DATETIME(6)` | NOT NULL                   | Time after which the refresh token expires  |
| `revoked_at` | `DATETIME(6)` | NULL                       | Time the session was revoked, if applicable |

#### `employee_account_provisionings`

Tracks account creation across Employee and Auth. Employee first saves a profile as `PROVISIONING`, then calls Auth in the same request. Auth locks the provisioning row and records `user_id` in the transaction that creates the login account. Employee marks the profile `READY` after Auth succeeds. [Employee flow](apps/employee-service/src/employee/employee.service.ts#L103) · [Auth flow](apps/auth-service/src/auth/employee-account.service.ts#L44)

A retry with the same operation ID can recover a draft before account creation completes. Auth rejects creation once the operation has a `user_id` or has been cancelled. If the flow fails after Auth is called, Employee attempts cancellation. Auth records cancellation and disables the account if one was created. Employee's background reconciliation retries cleanup of stale drafts. [Cancellation](apps/employee-service/src/employee/employee.service.ts#L440) · [Auth repository](apps/auth-service/src/infrastructure/employee-account.repository.ts#L77)

| Column         | MySQL type    | Rules                  | Purpose                                                                                                        |
| -------------- | ------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------- |
| `operation_id` | `CHAR(36)`    | PK                     | UUID used to identify and lock the create or cancel operation. The Employee Service uses the profile UUID here |
| `employee_id`  | `CHAR(36)`    | NOT NULL, unique       | Profile ID in `employee_db.employees`. The unique key limits each employee to one provisioning row             |
| `user_id`      | `CHAR(36)`    | NULL, FK to `users.id` | Account created by the operation, once available                                                               |
| `cancelled_at` | `DATETIME(6)` | NULL                   | Time provisioning was cancelled. Once set, Auth rejects further create requests for the operation              |

The demo seed creates one provisioning row with `user_id` populated for each of its six employee accounts. Sign-in reads account details from `users`. [Migration](apps/auth-service/migrations/0002_employee_provisioning.up.sql) · [Demo seed](infra/mysql/seed-demo.mjs#L111) · [Sign-in lookup](apps/auth-service/src/auth/auth.service.ts#L116)

#### `employee_account_audit_logs`

Records password resets and account deactivations. [Migration](apps/auth-service/migrations/0003_employee_account_audit.up.sql)

| Column    | MySQL type                              | Rules                      | Purpose                        |
| --------- | --------------------------------------- | -------------------------- | ------------------------------ |
| `id`      | `CHAR(36)`                              | PK                         | Account audit entry UUID       |
| `user_id` | `CHAR(36)`                              | NOT NULL, FK to `users.id` | Account affected by the action |
| `action`  | `ENUM('PASSWORD_RESET', 'DEACTIVATED')` | NOT NULL                   | Type of account action         |

### `employee_db`

#### `employees`

Stores employee profiles and the lifecycle state for account creation and deletion. The generated columns enforce unique employee numbers and emails among profiles with `deleted_at` set to `NULL`. [Migrations](apps/employee-service/migrations)

| Column                     | MySQL type                                  | Rules                           | Purpose                                                                                                   |
| -------------------------- | ------------------------------------------- | ------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `id`                       | `CHAR(36)`                                  | PK                              | Employee profile UUID referenced by other services                                                        |
| `employee_number`          | `VARCHAR(64)`                               | NOT NULL                        | Employee number (NIK)                                                                                     |
| `full_name`                | `VARCHAR(160)`                              | NOT NULL                        | Employee display name                                                                                     |
| `email_encrypted`          | `VARBINARY(1024)`                           | NOT NULL                        | Email encrypted with AES-256-GCM                                                                          |
| `email_blind_index`        | `BINARY(32)`                                | NOT NULL                        | HMAC-SHA-256 of the normalized email for exact-match lookup                                               |
| `status`                   | `ENUM('ACTIVE', 'INACTIVE')`                | NOT NULL, default `ACTIVE`      | Employee's active or inactive status                                                                      |
| `activated_at`             | `DATETIME(6)`                               | NULL                            | Time the profile became active. Historical attendance reporting falls back to `created_at` for older rows |
| `active_employee_number`   | `VARCHAR(64)`                               | NULL, generated virtual, unique | Employee number while `deleted_at` is NULL                                                                |
| `active_email_blind_index` | `BINARY(32)`                                | NULL, generated virtual, unique | Email blind index while `deleted_at` is NULL                                                              |
| `lifecycle_state`          | `ENUM('PROVISIONING', 'READY', 'DELETING')` | NOT NULL, default `READY`       | Tracks a draft awaiting account creation, a completed profile, or a deletion in progress                  |

### `attendance_db`

#### `attendances`

Stores one daily summary per `(employee_id, attendance_date)`. The application uses the earliest check-in and latest check-out from active checkpoints to calculate the effective times and associated file IDs. [Migration](apps/attendance-service/migrations/0001_initial.up.sql) · [Recalculation](apps/attendance-service/src/infrastructure/attendance.repository.ts#L191)

| Column              | MySQL type    | Rules    | Purpose                                                          |
| ------------------- | ------------- | -------- | ---------------------------------------------------------------- |
| `id`                | `CHAR(36)`    | PK       | Daily attendance UUID                                            |
| `employee_id`       | `CHAR(36)`    | NOT NULL | Employee profile ID in `employee_db.employees`                   |
| `attendance_date`   | `DATE`        | NOT NULL | Local attendance day in Asia/Jakarta                             |
| `check_in_at`       | `DATETIME(6)` | NULL     | Effective check-in time                                          |
| `check_out_at`      | `DATETIME(6)` | NULL     | Effective check-out time                                         |
| `check_in_file_id`  | `CHAR(36)`    | NULL     | File for the effective check-in, referencing `storage_db.files`  |
| `check_out_file_id` | `CHAR(36)`    | NULL     | File for the effective check-out, referencing `storage_db.files` |

#### `attendance_checkpoints`

Stores individual check-in and check-out events. A `NORMAL` checkpoint requires a photo and can use a given file ID only once across normal checkpoints. `MANUAL` checkpoints are generated by approved corrections and the demo seed. [Initial migration](apps/attendance-service/migrations/0001_initial.up.sql) · [Photo uniqueness migration](apps/attendance-service/migrations/0002_unique_normal_checkpoint_photo.up.sql)

| Column          | MySQL type                      | Rules                                              | Purpose                                                                              |
| --------------- | ------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `id`            | `CHAR(36)`                      | PK                                                 | Checkpoint UUID                                                                      |
| `attendance_id` | `CHAR(36)`                      | NOT NULL, FK to `attendances.id`                   | Daily attendance row for this event                                                  |
| `employee_id`   | `CHAR(36)`                      | NOT NULL                                           | Employee profile ID in `employee_db.employees`                                       |
| `type`          | `ENUM('CHECK_IN', 'CHECK_OUT')` | NOT NULL                                           | Whether the event records arrival or departure                                       |
| `captured_at`   | `DATETIME(6)`                   | NOT NULL                                           | Time recorded for the event, including the requested time for an approved correction |
| `file_id`       | `CHAR(36)`                      | NULL, required for `NORMAL`                        | Photo or correction evidence ID in `storage_db.files`                                |
| `source`        | `ENUM('NORMAL', 'MANUAL')`      | NOT NULL, default `NORMAL`                         | Standard attendance capture or manual entry                                          |
| `request_id`    | `VARCHAR(128)`                  | NOT NULL, unique, ASCII with `ascii_bin` collation | Request identifier used to deduplicate checkpoint writes                             |

#### `attendance_corrections`

Stores employee requests to change an attendance day. At least one requested time is required. An approved request adds a manual checkpoint for each supplied time, then recalculates the daily summary. [Migration](apps/attendance-service/migrations/0001_initial.up.sql) · [Applying a correction](apps/attendance-service/src/attendance/correction.service.ts#L388)

| Column                   | MySQL type                                             | Rules                       | Purpose                                                                         |
| ------------------------ | ------------------------------------------------------ | --------------------------- | ------------------------------------------------------------------------------- |
| `id`                     | `CHAR(36)`                                             | PK                          | Correction request UUID                                                         |
| `employee_id`            | `CHAR(36)`                                             | NOT NULL                    | Profile ID in `employee_db.employees` of the employee requesting the correction |
| `attendance_date`        | `DATE`                                                 | NOT NULL                    | Local attendance day being corrected                                            |
| `requested_check_in_at`  | `DATETIME(6)`                                          | NULL                        | Proposed check-in time                                                          |
| `requested_check_out_at` | `DATETIME(6)`                                          | NULL                        | Proposed check-out time                                                         |
| `reason`                 | `TEXT`                                                 | NOT NULL                    | Employee's explanation for the correction                                       |
| `evidence_file_id`       | `CHAR(36)`                                             | NULL                        | Supporting file in `storage_db.files`, if supplied                              |
| `status`                 | `ENUM('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')` | NOT NULL, default `PENDING` | Review state of the request                                                     |
| `reviewed_by`            | `CHAR(36)`                                             | NULL                        | Admin user ID that reviewed the request                                         |
| `reviewed_at`            | `DATETIME(6)`                                          | NULL                        | Time of the admin review                                                        |
| `rejection_reason`       | `TEXT`                                                 | NULL                        | Admin's explanation when the request is rejected                                |

#### `attendance_audit_logs`

Stores the history of attendance and correction actions. Each entry references an attendance row, a correction, or both. [Migration](apps/attendance-service/migrations/0001_initial.up.sql)

| Column          | MySQL type    | Rules                                   | Purpose                                                            |
| --------------- | ------------- | --------------------------------------- | ------------------------------------------------------------------ |
| `id`            | `CHAR(36)`    | PK                                      | Attendance audit entry UUID                                        |
| `attendance_id` | `CHAR(36)`    | NULL, FK to `attendances.id`            | Attendance row affected by the action                              |
| `correction_id` | `CHAR(36)`    | NULL, FK to `attendance_corrections.id` | Correction affected by the action                                  |
| `actor_id`      | `CHAR(36)`    | NULL                                    | User ID that performed the action                                  |
| `action`        | `VARCHAR(64)` | NOT NULL                                | Event name such as `CHECKPOINT_RECORDED` or `CORRECTION_SUBMITTED` |
| `before_data`   | `JSON`        | NULL                                    | Event-specific data before the action, when available              |
| `after_data`    | `JSON`        | NULL                                    | Event-specific data after the action, when available               |

#### `work_schedules`

Stores the global work schedule by effective date. The application selects the newest schedule effective on or before the attendance day. The start time must precede the end time. The migration seeds an 08:00–17:00 default. [Initial migration](apps/attendance-service/migrations/0001_initial.up.sql) · [Default schedule migration](apps/attendance-service/migrations/0003_default_work_schedule.up.sql)

| Column           | MySQL type    | Rules                            | Purpose                                   |
| ---------------- | ------------- | -------------------------------- | ----------------------------------------- |
| `id`             | `CHAR(36)`    | PK                               | Schedule UUID                             |
| `start_time`     | `TIME`        | NOT NULL                         | Local workday start used for punctuality  |
| `end_time`       | `TIME`        | NOT NULL                         | Local workday end                         |
| `timezone`       | `VARCHAR(64)` | NOT NULL, default `Asia/Jakarta` | Schedule time zone identifier             |
| `effective_from` | `DATE`        | NOT NULL, unique                 | First local day governed by this schedule |

### `storage_db`

#### `files`

Stores photo and evidence metadata in MySQL. The image bytes live in the private MinIO bucket. [Migration](apps/storage-service/migrations/0001_initial.up.sql) · [Upload and confirmation](apps/storage-service/src/storage/storage.service.ts#L76)

| Column         | MySQL type                                             | Rules                                              | Purpose                                                            |
| -------------- | ------------------------------------------------------ | -------------------------------------------------- | ------------------------------------------------------------------ |
| `id`           | `CHAR(36)`                                             | PK                                                 | File UUID used by the API and Attendance Service                   |
| `owner_id`     | `CHAR(36)`                                             | NOT NULL                                           | Employee profile ID in `employee_db.employees` that owns the file  |
| `purpose`      | `ENUM('CHECK_IN', 'CHECK_OUT', 'CORRECTION_EVIDENCE')` | NOT NULL                                           | Intended use of the file                                           |
| `object_key`   | `VARCHAR(1024)`                                        | NOT NULL, unique, ASCII with `ascii_bin` collation | Object key in the MinIO bucket                                     |
| `mime_type`    | `VARCHAR(127)`                                         | NOT NULL, ASCII with `ascii_bin` collation         | Declared image media type, verified when the upload is confirmed   |
| `size_bytes`   | `INT UNSIGNED`                                         | NOT NULL                                           | Declared file size in bytes, verified when the upload is confirmed |
| `status`       | `ENUM('PENDING', 'READY')`                             | NOT NULL, default `PENDING`                        | Whether Storage Service has confirmed the upload                   |
| `confirmed_at` | `DATETIME(6)`                                          | NULL                                               | Time the upload was verified and marked `READY`                    |

### `_schema_migrations` in each schema

The migration runner tracks applied versions in each of the four schemas. [Migration runner](infra/mysql/migrate.sh)

| Column       | MySQL type     | Rules                                      | Purpose                                         |
| ------------ | -------------- | ------------------------------------------ | ----------------------------------------------- |
| `version`    | `VARCHAR(128)` | PK, ASCII with `ascii_bin` collation       | Migration filename without the `.up.sql` suffix |
| `checksum`   | `CHAR(64)`     | NOT NULL, ASCII with `ascii_bin` collation | SHA-256 digest of the applied up migration      |
| `applied_at` | `DATETIME(6)`  | NOT NULL, default `CURRENT_TIMESTAMP(6)`   | Time the version was recorded as applied        |

## Verification

```sh
make check
curl -fsS http://127.0.0.1:3000/health/ready
```

Follow the walkthrough to verify the application. To check role restrictions, open the dashboard while signed in as an employee and confirm it redirects to the attendance page. The readiness endpoint checks each gRPC service. The demo exercises MySQL and MinIO through sign-in, upload, and attendance recording.
