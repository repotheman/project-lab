# LabBuddy

LabBuddy is a laboratory information management system for pathology labs and diagnostic centres. Staff can manage an enquiry, register a patient, book tests, collect payment, track specimens, enter and authorize results, and print a report from one workstation.

**Development status** — The core workflow is implemented for isolated synthetic use through Phase 12. Phase 13 testing identified performance and infrastructure work before release. Use synthetic data only. Production deployment and pilot approval remain open.

[Development roadmap](docs/DEVELOPMENT_ROADMAP.md) · [Phase 13 results](docs/PHASE_13_ENGINEERING.md) · [Developer handover](docs/DEVELOPMENT_HANDOVER.md) · [Deployment guide](docs/DEPLOYMENT_GUIDE.md)

## Explore the workflows

| Workspace | What staff can do |
| --- | --- |
| [Reception](docs/RECEPTION_STAFF_GUIDE.md) | Prepare an estimate without registration, find a returning patient or register someone inline. |
| [Masters](docs/TEST_MASTER.md) | Configure tests, parameters, units, ranges, specimens and packages. |
| [Billing](docs/FINANCIAL_WORKSTATION.md) | Manage estimates, invoices, partial and split payments, refunds and reconciliation. |
| [Orders and specimens](docs/PHASE_8_WORKSTATION.md) | Confirm bookings, print labels, track collection and handle rejection or recollection. |
| [Result entry](docs/PHASE_9_ENGINEERING.md) and [clinical review](docs/PHASE_10_ENGINEERING.md) | Find work by barcode, enter results, review corrections and authorize exact revisions. |
| [Reports](docs/PHASE_11_ENGINEERING.md) | Configure letterheads, preview and release reports, print archived PDFs and preserve amendment history. |
| [Dashboard and administration](docs/PHASE_12_ENGINEERING.md) | Review permitted activity, billing, collections, pending work, audit events and recovery status. |

After onboarding, authorized staff manage everyday settings and access in the application. Each laboratory owns its configuration. Branch access, employee restrictions and clinical qualifications are checked separately. See [MVP permissions](docs/ADR-34.md) and [configurable Masters](docs/ADR-33.md).

## Start here

- **Existing development stack** — Keep the original Compose project, volume and private configuration. Run `docker compose up --no-build --wait --wait-timeout 180` from the repository root to reuse built images. Open [staff login](http://127.0.0.1:8080/login) with a provisioned account.
- **Fresh installation** — Follow the disposable setup below. A new database has no default account or password. Use the [private onboarding procedure](docs/DEPLOYMENT_GUIDE.md#provisioning-a-laboratory-and-enrolling-employees) for the first owner.
- **Full synthetic workflow** — Default Compose starts the base services. The end-to-end exercises use an isolated database, explicit synthetic feature settings, staff grants, test Masters and private report storage. Start with the [reporting fixture requirements](docs/PHASE_11_ENGINEERING.md) and [verification record](docs/PHASE_13_ENGINEERING.md). The browser fixture below covers the basic workspace only.
- **Upgrading** — Back up the database, private files and required keys before rebuilding. Review the [upgrade and recovery instructions](docs/DEPLOYMENT_GUIDE.md). Flyway applies pending migrations before the API starts. The current schema ends at V91.

## Architecture and frontend

LabBuddy Cloud and LabBuddy Local share a codebase. The Java 21 and Spring Boot backend organizes business logic by domain. PostgreSQL 18 enforces tenant isolation and transactional constraints. The Next.js workstation uses TypeScript, Tailwind CSS and TanStack Query. JasperReports and PDFBox generate private clinical reports on the backend.

| Location | Start here |
| --- | --- |
| [apps/web](apps/web) | Staff workstation, shared components and Playwright tests |
| [backend](backend) | Application modules, Flyway migrations and Java tests |
| [infrastructure](infrastructure) | Proxy configuration, database bootstrap and synthetic verification scripts |
| [docs](docs) | Product requirements, architecture, staff guides and acceptance evidence |

The [frontend design pilot](docs/FRONTEND_DESIGN_PILOT.md) covers Login, Reception and Patient List & Search. Reuse the [theme tokens](apps/web/src/app/pilot-theme.css) and [shared pilot components](apps/web/src/components/pilot/primitives.tsx). Keep keyboard navigation, active branch and patient context visible as the design expands to other screens. See the [UX guidelines](docs/UI_UX_GUIDELINES.md).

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

### Backend

Use Java 21 and Docker for backend verification. On Linux install unzip before calling the wrapper so it uses the checksum-pinned ZIP instead of selecting a tarball. Testcontainers creates disposable PostgreSQL 18 with the same role bootstrap. Run from backend so the sibling infrastructure directory is available. On Windows use mvnw.cmd in place of sh mvnw. The test JVM needs a local Docker socket, so use Linux Java within Ubuntu when Docker is installed only there.

~~~sh
cd backend
sh mvnw -B -ntp verify
~~~

Only for an isolated, already bootstrapped native PostgreSQL test cluster named labbuddy, set USE_LOCAL_TEST_DB=true, DB_URL=jdbc:postgresql://127.0.0.1:PORT/labbuddy, DB_PASSWORD, IDENTITY_DB_PASSWORD and MIGRATION_DB_PASSWORD in the test process. The native suite can run with `sh mvnw -B -ntp "-Dtest=!AuthorityUpgradeTest" clean verify`. Run `AuthorityUpgradeTest` separately with Docker. The native run leaves its container-specific assertions unverified. Never use an existing business database. Unset the override for Testcontainers.

### Frontend and browser smoke tests

Use Node 24.7+ within the 24 series and pnpm 12.10.0. Use Bash at the repository root with Docker access. The smoke tests use a separate Compose project and need no staff account.

~~~sh
export HTTP_PORT=18080 BASE_URL=http://127.0.0.1:18080
export COMPOSE_PROJECT_NAME=labbuddy-test-$(openssl rand -hex 5)
docker compose up --build --wait --wait-timeout 300
cd apps/web
pnpm install --frozen-lockfile --ignore-scripts
pnpm typecheck
pnpm build
pnpm exec playwright install chromium --only-shell
pnpm exec playwright test foundation.spec.ts
cd ../..
docker compose down
unset HTTP_PORT BASE_URL COMPOSE_PROJECT_NAME
~~~

For authenticated tests that use the basic browser fixture, insert the following commands immediately after starting a fresh disposable Compose project above. Keep the password in that shell only and unset LAB_TEST_PASSWORD after testing.

~~~sh
export LAB_TEST_PASSWORD="$(openssl rand -hex 32)"
node --env-file=.env infrastructure/docker/browser-fixture.mjs | docker compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U postgres -d labbuddy
~~~

Linux CI also installs browser system dependencies. BASE_URL selects another proxy. Set BROWSER_CHANNEL=msedge to run against installed Microsoft Edge. On Windows, set PLAYWRIGHT_BROWSERS_PATH before install and test to put the browser cache on a drive with room. The [CI workflow](.github/workflows/foundation.yml) runs on pushes and pull requests.

## Native development

For a fresh disposable native cluster only, create database labbuddy with its bootstrap administrator. Export DB_PASSWORD, IDENTITY_DB_PASSWORD and MIGRATION_DB_PASSWORD and execute init.sql followed by identity.sql from infrastructure/docker using psql -X -v ON_ERROR_STOP=1 -d labbuddy -f FILE against that cluster. Do not use an existing installation's application data. Build the jar with the wrapper. Give only the migration process DB_URL, MIGRATION_DB_USER=lab_migrator and MIGRATION_DB_PASSWORD. Run java -jar backend/target/labbuddy.jar migrate. Give only the runtime DB_URL, DB_USER=lab_runtime, DB_PASSWORD, IDENTITY_DB_PASSWORD and AUTH_KEY, then run java -jar backend/target/labbuddy.jar. SERVER_PORT defaults to 8080 and BIND_ADDRESS defaults to loopback. OPENAPI_ENABLED=true enables GET /internal/openapi for direct local inspection only.

In apps/web set DEV_API_ORIGIN=http://127.0.0.1:8080 and run pnpm dev. Visit port 3000. This development rewrite forwards only the status check. Run authenticated Playwright tests through Nginx using the fixture specified by each test, which also tests operator and internal route denial. See [API specification](docs/API_SPECIFICATION.md) for current and planned contracts.

## Backend navigation

Follow the [backend architecture guide](docs/BACKEND_ARCHITECTURE.md) for a worked employee request, package conventions and database ownership. Backend verification uses a full JDK 21 including `jdeps`. Run `./mvnw verify` from `backend` with Docker available.

Before contributing, read [AGENTS.md](AGENTS.md), the [testing strategy](docs/TESTING_STRATEGY.md) and [security architecture](docs/SECURITY_ARCHITECTURE.md). Keep credentials, generated artifacts and private records out of Git.
