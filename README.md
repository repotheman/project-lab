# LabBuddy

Phase 5A includes patient management, laboratory departments and inactive test definitions in the [staff workspace](http://127.0.0.1:8080/login). A new database has no users or default password. Use synthetic data only. Read the [roadmap](docs/DEVELOPMENT_ROADMAP.md) and [deployment guide](docs/DEPLOYMENT_GUIDE.md) before changing the environment.

For an existing development stack, preserve the credentials and back up the database before upgrading. Run docker compose up --build --wait --wait-timeout 300 from the repository root. The migration container applies outstanding migrations through V25. Review the [stage C upgrade precautions](docs/DEPLOYMENT_GUIDE.md#v11v25-upgrade-precautions) first. Live authorization uses the existing role and grant checks. Follow [first owner and employee setup](docs/DEPLOYMENT_GUIDE.md#provisioning-a-laboratory-and-enrolling-employees) from an authorized private console. Open Administration after signing in. For reception access follow [the private grant procedure](docs/DEPLOYMENT_GUIDE.md#enabling-reception-after-employee-enrollment). Select Patients in the assigned workspace. The synthetic browser fixture enables Patients in Test branch 2 only. The browser test fixture below is exclusively for an empty, disposable database.

## Start a disposable development stack

Use Docker Engine with Compose v2 or later and Buildx. Check free space on the drive holding Docker images and, for WSL, the Windows drive hosting the virtual disk. Initial builds need internet access. On Windows with Docker Engine inside Ubuntu, run the Compose commands in Ubuntu at the repository root (for example /mnt/e/buisness/labbuddy). Start the service with sudo systemctl start docker if necessary. Use sudo for Docker commands when the socket requires it. Do not expose the daemon over TCP.

On WSL keep an Ubuntu terminal open throughout development and browser tests. An idle distribution can exit after the last foreground command even with detached services. If this happens, reopen Ubuntu and run docker compose up --no-build --wait --wait-timeout 180 to reuse built images and the existing database.

1. Copy .env.example to .env if absent. Set four independent long random passwords and a separate 64-hex-digit AUTH_KEY, for example generate each with openssl rand -hex 32. Keep the file private and untracked. Use an unused HTTP_PORT if 8080 is taken.
2. For an existing Phase 1 volume only, back up first, add IDENTITY_DB_PASSWORD and AUTH_KEY, then run docker compose up -d --wait postgres and docker compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U postgres -d labbuddy -f /docker-entrypoint-initdb.d/02-identity.sql once before upgrading. Fresh volumes run both role scripts automatically.
3. Run the following at the repository root.

~~~sh
docker compose config --quiet
docker compose up --build --wait --wait-timeout 180
docker compose ps -a
docker compose exec -T nginx nginx -t
curl -fsS http://127.0.0.1:8080/api/v1/health
~~~

Open [system status](http://127.0.0.1:8080/) and use **Check again**. Expect Connected and a 200 response with status UP and X-Correlation-ID. Adjust URLs when changing HTTP_PORT. Only the proxy publishes a loopback port. The development proxy uses HTTP. Production HTTPS and site configuration remain Phase 14 work.

On first initialization PostgreSQL runs [role setup](infrastructure/docker/init.sql). The one-shot migrate service should exit 0 before the runtime starts. The API uses separate runtime and identity credentials plus AUTH_KEY. Keep the key stable and back it up securely for MFA recovery. Only the migration service and database bootstrap receive migration credentials in Compose. PostgreSQL initialization variables do not rotate existing volume credentials. Keep .env consistent across restarts and do not print expanded Compose configuration in logs.

~~~sh
docker compose logs --tail=80 migrate backend
docker compose down
~~~

Stopping preserves the data volume. Never delete a volume to troubleshoot missing settings. Inspect failed migrations, role grants and service health first. A 503 from readiness means the application could not read the expected schema marker. Internal liveness and OpenAPI are blocked at the proxy.

## Build and test

Use Java 21 and Docker for backend verification. On Linux install unzip before calling the wrapper so it uses the checksum-pinned ZIP instead of selecting a tarball. Testcontainers creates disposable PostgreSQL 18 with the same role bootstrap. Run from backend so the sibling infrastructure directory is available. On Windows use mvnw.cmd in place of sh mvnw. The test JVM needs a local Docker socket, so use Linux Java within Ubuntu when Docker is installed only there.

~~~sh
cd backend
sh mvnw -B -ntp verify
~~~

Only for an isolated, already bootstrapped native PostgreSQL test cluster named labbuddy, set USE_LOCAL_TEST_DB=true, DB_URL=jdbc:postgresql://127.0.0.1:PORT/labbuddy, DB_PASSWORD, IDENTITY_DB_PASSWORD and MIGRATION_DB_PASSWORD in the test process. This explicitly runs the same migration, privilege and API tests without container startup. Never use an existing business database. Unset the override for Testcontainers.

Use Node 24.7+ within the 24 series and pnpm 12.10.0. For authenticated tests choose a unique Compose project with a new empty volume. Use Bash at the repository root with Docker access. Keep the generated password in this shell only.

~~~sh
export HTTP_PORT=18080 BASE_URL=http://127.0.0.1:18080
export COMPOSE_PROJECT_NAME=labbuddy-test-$(openssl rand -hex 5)
docker compose up --build --wait --wait-timeout 300
export LAB_TEST_PASSWORD="$(openssl rand -hex 32)"
node --env-file=.env infrastructure/docker/browser-fixture.mjs | docker compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U postgres -d labbuddy
cd apps/web
pnpm install --frozen-lockfile --ignore-scripts
pnpm typecheck
pnpm build
pnpm exec playwright install chromium --only-shell
pnpm e2e
cd ../..
docker compose down
unset LAB_TEST_PASSWORD HTTP_PORT BASE_URL COMPOSE_PROJECT_NAME
~~~

Linux CI also installs browser system dependencies. BASE_URL selects another proxy. Set BROWSER_CHANNEL=msedge to run against installed Microsoft Edge. On Windows, set PLAYWRIGHT_BROWSERS_PATH before install and test to put the browser cache on a drive with room. The [CI workflow](.github/workflows/foundation.yml) runs on pushes and pull requests.

## Native development

For a fresh disposable native cluster only, create database labbuddy with its bootstrap administrator. Export DB_PASSWORD, IDENTITY_DB_PASSWORD and MIGRATION_DB_PASSWORD and execute init.sql followed by identity.sql from infrastructure/docker using psql -X -v ON_ERROR_STOP=1 -d labbuddy -f FILE against that cluster. Do not use an existing installation's application data. Build the jar with the wrapper. Give only the migration process DB_URL, MIGRATION_DB_USER=lab_migrator and MIGRATION_DB_PASSWORD. Run java -jar backend/target/labbuddy.jar migrate. Give only the runtime DB_URL, DB_USER=lab_runtime, DB_PASSWORD, IDENTITY_DB_PASSWORD and AUTH_KEY, then run java -jar backend/target/labbuddy.jar. SERVER_PORT defaults to 8080 and BIND_ADDRESS defaults to loopback. OPENAPI_ENABLED=true enables GET /internal/openapi for direct local inspection only.

In apps/web set DEV_API_ORIGIN=http://127.0.0.1:8080 and run pnpm dev. Visit port 3000. This development rewrite forwards only the status check. Run the full Playwright suite through Nginx, which also tests operator and internal route denial. See [API specification](docs/API_SPECIFICATION.md) for current and planned contracts.

## Backend navigation

Follow the [backend architecture guide](docs/BACKEND_ARCHITECTURE.md) for a worked employee request, package conventions and database ownership. Backend verification uses a full JDK 21 including `jdeps`. Run `./mvnw verify` from `backend` with Docker available.

## Configurable laboratory platform

For routine test setup, see the [Test Master staff guide](docs/TEST_MASTER.md). After onboarding, authorized staff use the workstation for daily configuration. Keep developer commands out of laboratory procedures.

LabBuddy provides configurable tools. Authorized laboratory staff supply and approve their own masters. See [the Masters architecture](docs/ADR-33.md), [development and onboarding evidence](docs/PHASE_5_APPROVALS.md) and [current roadmap](docs/DEVELOPMENT_ROADMAP.md). Development can use isolated synthetic cases without real customer settings. Live clinical and financial use remains subject to validation and release controls.
