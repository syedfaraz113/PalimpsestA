# Combined submission · 241934

**Use START.cmd for the Docker demo.** Keep the ZIP intact for Classroom. This version is already on the private [feature branch](https://github.com/syedfaraz113/PalimpsestA/tree/feature/hearing). [PR 2](https://github.com/syedfaraz113/PalimpsestA/pull/2) is the review path. Skip Git import unless you want to inspect the offline history.

The release combines the supplied second console, physical checker, proof explanations and BigInt planner with the first solution’s logistic model, per-version Redis keys, exact response replay, independent enumeration, two replicas and hosted release gates. Use the selected version link for a frozen view. The exhibit under evidence/Staging.pdf supersedes the pre-merge load figures in the main report.

For an existing starter database take a backup, then apply the TypeORM migrations on one process with DATABASE_URL set using npm run migrate after building. Compose initializes the equivalent SQL on a fresh volume. Never run a second collection against the same volume. If a previous trial occupies port 8080, stop that stack from its original folder before launching this one.

From Journal & Replay download the portable evidence package. Run node scripts/verify-proof.cjs path-to-package.json for an independent physical check, then node scripts/replay.cjs path-to-package.json for journal replay with the corresponding COLLECTION. The 79-case suite includes three Chrome journeys. Set CHROME to your browser executable if automatic discovery fails. The separate scripts/browser.cjs checks a second set of cross-session journeys. The three Chrome cases may skip on a browserless host. See evidence/tests.txt and browser.txt for the completed local results.

# Palimpsest · CS 301 L · 241934

Use the extracted folder containing package.json. The original supplied tree is tagged starter in history.bundle. The candidate tag is rc-241934. The independent reviewer, private GitHub URL, CI run, registry digest and approved deployment remain external steps. See WORK.md. The PDF contains the numerical defence.

## Fast Windows launch

Install Git, Node 22.12+ in the 22 series or Node 24 and Docker Desktop with Linux containers. Start Docker Desktop. Double-click START.cmd. This creates local secrets once, builds the image, launches the complete stack, runs an authenticated rehearsal and opens the website. Check the printed demo identifier. Use a new identifier for a manual hearing. Never share .env.

Use three browser profiles or separate sessions. Log in as curator, examiner and historian with their corresponding generated passwords in .env. Use the same folio on all desks. Start at http://127.0.0.1:8080/#/folio/royal-1/lab. Enter the same folio in each console. The status line should update within five seconds. Use Journal & Replay to select a version or export the package. On the Reading Table select Challenge with opposing reading and inspect the DIFF markers.

Equivalent commands in PowerShell from a clean folder follow.

    node scripts/setup.cjs
    docker build -t palimpsest:local .
    docker compose up --no-build -d --wait
    docker compose ps
    $env:BASE_URL="http://127.0.0.1:8080"
    node --env-file=.env scripts/field.cjs data/hearing.json hearing
    node --env-file=.env scripts/integration.cjs

The last command needs the local build below. Use a new folio name on repeat. The health endpoint returns the release and catalogue revision. The first database startup installs ops/schema.sql then ops/002.sql. To upgrade an existing disposable starter database first take a backup, then run Get-Content -Raw ops/002.sql | docker compose exec -T db psql -v ON_ERROR_STOP=1 -U evidence -d evidence. Existing legacy rows are retained and flagged. Never attribute a missing original catalogue or release to legacy records. They require the old baseline for original replay.

## Local build and offline demo

In a new PowerShell terminal run these commands. This profile uses one local SQL.js database. Use only for development.

    npm ci
    npm run check
    npm run build
    npm test
    npm start

Use http://127.0.0.1:3000. Local passwords are the role name followed by -local. For example, choose curator and type curator-local. The Compose profile requires generated secrets instead. Run the following commands in another clean PowerShell terminal.

    npm run smoke
    node scripts/field.cjs data/hearing.json hearing
    node scripts/replay.cjs exports/hearing.json 3
    node scripts/replay.cjs exports/hearing.json
    node scripts/reference.cjs data/flood.json exports/hearing.json 5
    node scripts/study.cjs
    npm run train
    npm run evaluate

Restart after retraining. Use separate databases for different input/model revisions. To replay recorded material directly use evidence/journal-flood.json or evidence/journal-ash.json. The independent checker uses the events array from a field export. The main replay accepts both field exports and console packages.

## Ash demonstration

Stop npm start with Ctrl+C. In that terminal run the following.

    $env:COLLECTION="ash"
    $env:DB_FILE="ash.sqlite"
    npm start

In a second clean terminal use the same collection setting.

    $env:COLLECTION="ash"
    node scripts/field.cjs data/appeal.json appeal
    node scripts/replay.cjs exports/appeal.json 7
    node scripts/replay.cjs exports/appeal.json 8
    node scripts/reference.cjs data/ash.json exports/appeal.json 7

Open http://127.0.0.1:3000/#/folio/appeal/v/7 then choose v8. To run Ash in Docker, stop the first stack with docker compose down, set COLLECTION to ash and use docker compose -p ash up -d --no-build --wait with the same image and a new volume. Use the 8080 BASE_URL and --env-file=.env with the field client. Stop with docker compose -p ash down. Start Flood from a fresh terminal. For a revised input save data/trial.json, set COLLECTION to trial, use a fresh DB_FILE and rebuild the image if running in Docker.

## GitHub and Classroom

1. For an empty **private** repository only, use the following import. If the branch already exists on GitHub, use the existing pull request instead. Double-click GIT-SETUP.cmd once in the extracted folder before making edits. This imports the bundle locally and never pushes. Check git status. The accompanying manifest and bundle are intentionally ignored.
2. In PowerShell, replace the remote below if you chose another repository. Push the baseline first. Its inherited workflow is separate from the candidate checks. You may temporarily disable Actions on initial baseline import, then enable it before pushing the feature branch.

       git remote add origin https://github.com/syedfaraz113/PalimpsestA.git
       git push -u origin main
       git push -u origin feature/hearing
       git push origin starter rc-241934

3. Create a GitHub Project board with Ready, In progress, Review and Done. Copy ARC-1 through ARC-3 from WORK.md. Link a real issue to the pull request from feature/hearing into main. Have a permitted reviewer inspect it. Require the verify check before merge. Preserve the PR link, actual review, workflow URL and release digest. Never invent a review. If no reviewer is available record that limitation.
4. On main the workflow publishes the exact image tested in isolated staging to GHCR. Keep the package private. Docker Hub is unnecessary. For examination promotion configure the archive environment with a required reviewer, an isolated Linux self-hosted runner labelled palimpsest, package pull access, and variables ENABLE_RELEASE=yes and RELEASE_DIR pointing to a private directory with a separately generated .env. Keep promotion disabled without those facilities. The deployment script applies compatible migrations, checks the embedded release and performs an authenticated publication. It retries the previous recorded image on failed verification.
5. Capture real follow-up evidence in evidence/release.txt and evidence/grafana.png. Keep secrets out. If adding evidence after download, run node scripts/package.cjs after Git setup. It stages tracked files plus explicitly named evidence under exports/package/241934. Inspect that folder and compress it with the command below. Submit only one 241934.zip on Classroom. Supply the private repo and release references through the course channel.

       tar.exe -a -cf 241934.zip -C exports/package 241934

## Operations and recovery

The edge listens on loopback 8080. PostgreSQL and Redis have no published ports. Open Grafana at http://127.0.0.1:3100 with admin and GRAFANA_PASSWORD from .env. Open Palimpsest | Network and choose the last five minutes. Prometheus is at http://127.0.0.1:9090. Read the X-Node and X-Request-Id response headers in browser developer tools. Find the request in docker compose logs east west and match the request field in Ledger. No token or password is logged.

In an isolated running lab only, run the following. The incident script deliberately stops west, waits for the alert, restores it and checks two distinct headers. Keep the dashboard visible and save a screenshot, excluding credentials.

    $env:BASE_URL="http://127.0.0.1:8080"
    node --env-file=.env scripts/incident.cjs
    docker compose ps
    docker compose down

ReplicaLost fires after fewer than two targets for 10 seconds, sampled every five seconds. Inspect up, health and replica logs. Restart the failed service and reload NGINX. Recover when both targets are up and both headers return. SlowArchive fires when the two-minute HTTP p95 stays above 500 ms for a minute. Inspect DB locks, cache hits and per-replica traffic. Reduce load and restore a failing dependency first. Confirm p95 below threshold for a full window. Do not infer database causation from a latency graph alone.

For a failure rehearsal in Git Bash on an isolated Docker host with free lab ports and generated .env, run GOOD_IMAGE=palimpsest:local bash ops/rollback.sh > evidence/rollback.txt 2>&1 then docker compose -p archive_rollback down. The broken container exits with code 42. The script restores the previous tag and verifies the same publication. Never run this on a shared service.

The local measured run used two Node processes with a round-robin HTTP proxy, PostgreSQL and Redis. To repeat, provide DATABASE_URL and REDIS_URL for disposable services with schema and migration applied, then node --env-file=.env scripts/replicas.cjs. Run scripts/dbcheck.cjs and scripts/upgrade.cjs with DATABASE_URL set. For scripts/restore.cjs add RESTORE_URL for a separate empty PostgreSQL instance. This copies data through a consistent logical export, reapplies schema, restores sequences and compares every replay. Keep exports private. The durable essentials are the catalogue, model, decisions and their identities. Snapshots and responses preserve exact historical replies. Caches, ranks and plans can be regenerated.

## Interfaces

Import ops/Palimpsest.postman_collection.json. Set base, password, role and a fresh folio as local variables. Run Sign in after changing roles. Never save actual secrets. The bearer token expires after 45 minutes.

- POST /login takes name and password. GET /api/collection returns the catalogue and fitted model. POST /api/predict takes ink, fibres and gap.
- GET /api/folio/{id} accepts optional at. Append /plan, /analysis or /events for policy, research and journal. Analysis allows omit, allowance and ranking=constant. POST /check takes a key and accepts at on its URL.
- POST /api/folio/{id} requires action, key and version. Only authorise adds test alone. Record adds test and answer. Revise adds test, the opposite nonblank answer and reason. Open, submit and publish have no extra fields. Keep the original key and payload on uncertain delivery.
- To run browser journeys set CHROME to the local Chrome executable and run node scripts/browser.cjs against local development, or node --env-file=.env scripts/browser.cjs with BASE_URL set for Docker.
