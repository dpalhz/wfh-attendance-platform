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

## Local setup

Use Node.js 22.13 or later in the 22.x series, or Node.js 24 or later. Install pnpm 10.22.0, Docker with Compose v2, and OpenSSL. Run the commands from the repository root in Bash or Zsh. The default ports are 5173 for the web app, 3000 for the API, 3306 for MySQL, 9000 for MinIO, and 50051–50054 for gRPC.

### 1. Install dependencies and generate local secrets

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

The script uses [.env.example](.env.example) and preserves any existing `.env` and JWT key. Keep `.env` and `.secrets/` local.

| Setting                                                           | Purpose                                                              |
| ----------------------------------------------------------------- | -------------------------------------------------------------------- |
| `MYSQL_ROOT_PASSWORD`, `MYSQL_APP_PASSWORD`                       | MySQL credentials for migrations and application access              |
| `AUTH_JWT_PRIVATE_KEY_FILE`                                       | RSA private key path. Step 4 supplies the local default.             |
| `EMPLOYEE_AUTH_RPC_SECRET_KEY`                                    | Authorizes internal calls between Auth and Employee                  |
| `EMPLOYEE_EMAIL_ENCRYPTION_KEY`, `EMPLOYEE_EMAIL_BLIND_INDEX_KEY` | Separate keys for email encryption and exact-match lookup            |
| `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`                          | Local MinIO operator credentials                                     |
| `STORAGE_S3_ACCESS_KEY`, `STORAGE_S3_SECRET_KEY`                  | Storage Service credentials for the private bucket                   |
| `MYSQL_HOST_PORT`, `MINIO_HOST_PORT`, `MINIO_WEB_ORIGIN`          | Local database and object store ports and the allowed browser origin |

Keep the email keys for as long as you retain the associated employee data. Non-secret settings live in `apps/<app>/config.ini`. If you change the MinIO port, update `internal_endpoint` and `browser_endpoint` in the Storage Service config. If you change the web origin, update the web config, the gateway’s `web_origin`, and `MINIO_WEB_ORIGIN`.

### 2. Start MySQL and MinIO and apply migrations

```sh
docker compose -f compose.yaml -f compose.local.yaml up -d --build --wait mysql minio
docker compose -f compose.yaml -f compose.local.yaml run --rm minio-init
pnpm db:migrate
```

The local Compose overlay exposes MySQL on loopback for the backend running on the host. `minio-init` creates the private `wfh-attendance` bucket and configures permissions for the Storage Service account. Each service keeps its migrations under `apps/<service>/migrations/`. Run `pnpm db:migrate` again after pulling schema changes. Stop the infrastructure with `docker compose -f compose.yaml -f compose.local.yaml down` to retain the data volumes.

### 3. Seed the local admin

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

### 3a. Seed dashboard demo data (optional)

After migrations, you can populate a richer dashboard with six demo employees and weekday attendance patterns. The seeder is safe to rerun for the fixed demo records and does not replace the bootstrap admin.

```sh
set -a
. ./.env
set +a
DEMO_PASSWORD='Demo@123456' ./infra/mysql/seed-demo.sh
```

The demo employee accounts use usernames such as `alya.pratama` and the password shown in `DEMO_PASSWORD`. The data includes on-time, late, check-in-only, and check-out-only examples. Demo rows use manual checkpoints without photos; use the live-camera walkthrough below to verify the real capture and MinIO upload path.

### 4. Start the backend and web app

In the first terminal, start the backend.

```sh
set -a
. ./.env
set +a
export MYSQL_HOST=127.0.0.1
export MYSQL_PORT="${MYSQL_HOST_PORT:-3306}"
export AUTH_JWT_PRIVATE_KEY_FILE="${AUTH_JWT_PRIVATE_KEY_FILE:-$PWD/.secrets/auth-jwt.pem}"
pnpm start:backend
```

In the second terminal, start the web app.

```sh
pnpm dev
```

Open [http://127.0.0.1:5173](http://127.0.0.1:5173). Use `127.0.0.1` consistently so browser requests and session cookies match the local configuration.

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

## Verification and known limitations

```sh
pnpm build
pnpm lint
pnpm typecheck
pnpm format:check
curl -fsS http://127.0.0.1:3000/health/ready
```

Follow the walkthrough to verify the application. To check role restrictions, open the dashboard while signed in as an employee and confirm it redirects to the attendance page. The readiness endpoint checks each gRPC service. The demo exercises MySQL and MinIO through sign-in, upload, and attendance recording.

- DX-18 was skipped. Verification in this repository consists of the build, lint, type, and formatting checks above and the manual walkthrough.
- The global schedule uses the Asia/Jakarta calendar and supports work hours within a single day. The attendance rate defaults to Monday–Friday and includes dates through today. Charts include weekend attendance. Historical reporting uses the employee’s creation date when an activation timestamp is unavailable.
- Account creation and deactivation span Auth and Employee. Retries and reconciliation recover interrupted operations between the two services.
