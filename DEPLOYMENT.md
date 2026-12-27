# Operating Krikbuzz Live

One Linux ARM64 host runs Caddy, **one** Node API with the simulator and PostgreSQL 18. The client uses the page origin for HTTPS and WSS. Only Caddy publishes ports. The [live demo](https://krikbuzz.duckdns.org/) launched on December 26, 2026. See [external results](README.md#public-verification-on-december-27-2026).

## Running deployment

The verified release is `cd1083a` on Ubuntu 24.04 ARM64 in Mumbai. Docker Engine 29.10.2, Compose 5.8.1 and Buildx 0.39.1 built and ran the pinned stack. The API runs as UID 1000. PostgreSQL initialized its restricted application login. The API applied migrations 001–008. Only the web container publishes ports. The initial Let's Encrypt certificate expires March 26, 2027. Keep its persistent data and automatic renewal enabled.

On December 26 the controlled OS reboot restored all three services without operator intervention. Public readiness returned 35 seconds after scheduling the reboot. The longest delivery gap was 22.617 seconds. Ordinary delivery intervals and measured fan-out appear separately in the public results. A busy post-reboot sample showed about 120 MiB for the API, 61 MiB for Caddy, 53 MiB for PostgreSQL and 17% root disk use. Monitor trends and CPU credits throughout the evaluation window.

The earlier December 27 upgrade to `0d0c09f` replaced only the API and web containers. The delivery interval across the API change was 1,673 ms. The database container and existing volumes stayed in place. **Keep the previous release directory** while the database still mounts its initialization SQL. The pre-upgrade and post-upgrade encrypted dumps both restored off-host. The updated private environment was encrypted separately and verified against the host.

The [final December 27 upgrade](README.md#phase-11-final-deployment) also replaced API first and web second. The measured gap between consecutive recorded deliveries was 1,323 ms. The existing database container, environment and VAPID credentials stayed in place. The fresh pre-upgrade encrypted dump restored off-host through sequence 33,361. The Phase 9 rollback images use tag `0d0c09f`. Both releases support the worker and alerts.

At 03:16 UTC the host had 1,188 MiB of available RAM and 19 GiB of free disk space. The API used about 65 MiB, Caddy 19 MiB and PostgreSQL 79 MiB in one sample. All services were healthy. Check the ledger and recap sources separately because readiness can stay green during AI fallback.

A daily timer writes an encrypted database dump at 02:15 UTC and retains the latest seven successful dumps on the VM. A separate encrypted copy was transferred off-host and restored into a disposable, network-isolated PostgreSQL instance. Off-host transfer remains an operator task. Keep the decryption key separate from the server. Check the timer, backup age and actual restore periodically. The manual dump procedure below produces **plaintext** and needs protected storage and prompt encryption.

## Optional Phase 8 configuration

The December 27 deployment includes stable VAPID settings, the generated `client/dist/sw.js`, manifest, icons and both additional migrations. Preserve the key pair when updating this installation. Use the generation example below only for a new environment. Continue serving the root worker and HTML with revalidation. Retain the API's no-store policy. Never cache authenticated content at a proxy. A previously installed worker survives reverting a server build. For a rollback, keep serving a replacement `/sw.js` that activates, removes the Krikbuzz shell caches and unregisters if retiring the worker.

**Optional Web Push** requires a stable VAPID pair and a contact URI. Generate one pair per environment. From the project root, with dependencies installed, this example writes the pair into a new private file outside the checkout. Keep it out of logs, shell arguments and Git.

```sh
(umask 077 && set -C && pnpm --filter @krikbuzz/server exec web-push generate-vapid-keys --json > "$HOME/krikbuzz-vapid.json")
```

Set `VAPID_SUBJECT` to a valid operator contact such as a `mailto:` URI. Set `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` from the corresponding JSON fields in the private API environment. Compose passes these through. Only the public key reaches the client. Missing settings leave new subscriptions disabled. Rotation requires unsubscribing and opting in again. Keep browser endpoints and auth secrets private, including in backups. Allow outbound HTTPS to the supported browser push services. No paid gateway or new server is required.

G2 uses the existing Workers Free configuration and shares the commentary budget. Confirm account headroom before a real test. On a physical device, verify installation, offline launch after closing the app, recovery during a game change, a worker upgrade with a draft, microphone denial and approval, speech quality, notification permission, background and closed-app delivery, click-to-focus, expiry and unsubscribe. Test a regular Android browser and a supported iPhone Home Screen installation. Verify one AI-labeled recap against stored balls. Do not infer these results from simulated provider tests.

## Rehearse without public access

Use the [local prerequisites](README.md#local-setup), Docker Engine 28+ with current Compose (supports `!override` and health check start intervals), Bash, curl, OpenSSL and GNU tar. Run from the checkout root.

```sh
pnpm check
pnpm test
pnpm test:integration
bash tests/production.sh
bash deploy/package.sh
```

The production test builds the two images, substitutes localhost and random loopback ports, uses a disposable project and disables inference. It trusts the temporary Caddy root only in the test, checks header handling, measures 50 WSS clients, restores a dump into an empty database and recreates the containers. Its cleanup removes only that project's volumes. Keep the rehearsal override off the public host.

The package script builds **HEAD** in a clean temporary directory and prints a SHA-256 checksum for a private archive under `.local/`. Review the commit and file list. It includes compiled code, static assets, SQL, locked installation inputs and the deployment configuration. Secrets, Git data and native modules stay out. The host installs production dependencies for its CPU and checks that Argon2 loads. The three base image indexes are pinned. Review updates and rerun the rehearsal before changing the digests.

## Before launch

1. Confirm authorization, regional costs, the account plan, remaining credits, expiry and any restrictions for the whole availability window. For a strict zero-spend demo, stay on the [AWS Free account plan](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html). Check other account usage. Stop if a paid upgrade is required. Verify a separate Workers Free account with sufficient [shared quota](https://developers.cloudflare.com/workers-ai/platform/pricing/).
2. Use Mumbai, one shared-tenancy On-Demand t4g.small, Standard CPU credits, a no-license-fee Ubuntu 24.04 LTS ARM64 image and 24 GiB encrypted gp3 with baseline performance. Enable termination protection, require IMDSv2, use SSH keys, no application IAM credentials and no unnecessary services. Use a public subnet routed through an internet gateway. Disable automatic public IPv4 assignment and attach one Elastic IP. Allow inbound TCP 80 and 443 publicly and 22 only from the operator's current IP. Keep 3000, 5432 and 2019 private. Permit outbound DNS, updates, certificate issuance, time sync and HTTPS to Workers AI.
3. Point the reserved DuckDNS A record to that address from the DNS account. Remove stale AAAA records. Check both records with independent resolvers and from another network. No DNS token belongs on the VM. [Automatic HTTPS](https://caddyserver.com/docs/automatic-https) needs reachable challenge ports, correct DNS and persistent Caddy data. Check time sync, DNS and firewall before triggering issuance. Avoid repeated issuance attempts.
4. Patch the OS, install [Docker Engine, Buildx and the Compose plugin](https://docs.docker.com/engine/install/ubuntu/) and enable Docker at boot. Verify `uname -m`, `timedatectl`, `docker version`, `docker compose version` and `df -h`. Use an administrator shell with Docker access, which is effectively root access.
5. Transfer only the reviewed archive over verified SSH. Compare `sha256sum` with the workstation output, then extract into a new release directory. Keep the previous archive and its checksum. Use the same Compose project name on updates. Keep the parent directory private and preserve the reviewed archive modes with `tar --no-same-owner --same-permissions -xzf "$archive" -C "$release"`. A restrictive extraction mask can make the initialization SQL and compiled files unreadable to the container users.

## Configure privately

In the extracted directory on the host, create the environment file **once**. Store an encrypted backup outside the VM. Use a clean shell without exported variables overriding the file. Never print the rendered Compose configuration, container environments, bearer tokens or database URLs.

```sh
umask 077
mkdir -p "$HOME/.config/krikbuzz"
cp -n .env.production.example "$HOME/.config/krikbuzz/production.env"
chmod 600 "$HOME/.config/krikbuzz/production.env"
```

Edit that file privately. Set the bare DNS hostname without a path, port or scheme. Use three independent 64-character hexadecimal values from `openssl rand -hex 32` for PostgreSQL admin, application DB password and JWT signing. Set the Cloudflare account ID and a dedicated account-scoped [Workers AI token](https://developers.cloudflare.com/workers-ai/get-started/rest-api/). Set CLOUDFLARE_FREE_CONFIRMED to true only after verifying the plan. Compose rejects missing values. An invalid or disabled provider prevents chat posting even when health checks pass. Never copy benchmark credentials or expose secrets as Vite variables.

Define this function in each host shell from the release directory. On the Ubuntu deployment use `sudo docker` in place of `docker` for each host command, including inside the function. The account variables are visible to Docker administrators.

```sh
prod() {
  docker compose --env-file "$HOME/.config/krikbuzz/production.env" \
    -p krikbuzz-production -f compose.production.yaml "$@"
}
prod config -q
prod pull db
prod build web api
prod run --rm --no-deps web caddy validate --config /etc/caddy/Caddyfile
prod run --rm --no-deps api node --input-type=module -e '
  import { cloudflare } from "./server/dist/ai/provider.js"
  import { signingKey } from "./server/dist/auth.js"
  signingKey(process.env.JWT_SECRET)
  if (!cloudflare(process.env)) throw Error("Check Workers Free configuration")
'
```

Validation checks format only. It makes no inference request. The following step starts the public service and can consume shared AI quota.

```sh
prod up -d --no-build --wait --wait-timeout 120
prod ps
prod logs --tail 40 api web
prod exec -T db psql -U postgres -d krikbuzz -c 'SELECT * FROM migrations ORDER BY name'
```

PostgreSQL initializes the non-superuser krikbuzz role only on an empty volume. The API runs ordered SQL under a transaction advisory lock before listening. Never edit an applied migration. Back up before adding a new numbered file. Changing a password in the file alone does not change an existing role. Rotate it with an interactive PostgreSQL password change and coordinate API recreation. Rotating the JWT key signs everyone out.

For the initial admin use a unique unpublished address and a password manager. Run in Bash without tracing, after readiness. Existing accounts cannot be promoted this way.

```sh
(
  read -r -p 'Admin email ' ADMIN_EMAIL
  IFS= read -rs -p 'Admin password ' ADMIN_PASSWORD
  echo
  printf '%s\n%s\n' "$ADMIN_EMAIL" "$ADMIN_PASSWORD" |
    prod exec -T api sh -c 'IFS= read -r ADMIN_EMAIL && IFS= read -r ADMIN_PASSWORD &&
      export ADMIN_EMAIL ADMIN_PASSWORD && exec node server/dist/create-admin.js'
)
```

## Acceptance and monitoring

From a clock-synchronized external workstation in the checkout, after authorization and once issuance completes, set ORIGIN to the HTTPS URL without a trailing slash.

```sh
curl -fsS "$ORIGIN/api/health"
curl -fsS "$ORIGIN/api/ready"
curl -fsS "$ORIGIN/api/matches"
node tests/verify-stream.ts "$ORIGIN"
node tests/verify-fanout.ts "$ORIGIN"
```

The first stream test compares the server timestamp with the client clock. Negative delays invalidate that reading. The second test uses one monotonic clock and one extra reader of the uncached matches endpoint. A request that saw the previous database cursor necessarily started before commit. Timing from that request to each socket receipt gives a conservative upper bound that includes polling delay. This assumes one authoritative database and fresh reads. Both tests check ordered catch-up. Keep the two measurements separate.

Require the exact health JSON, fresh deliveries at least every three seconds, 600/600 receptions below one second, ordered catch-up, a trusted certificate and HTTP redirect. Confirm public WSS, mobile incognito signup/login, a fan denied simulation, an administrator advancing one delivery, locked and settled picks across two windows, leaderboard, allowed chat, abuse 422, sixth attempt 429, stored answers and a refusal. Test a short network drop. Check quota before real moderation. Review logs privately and record results. Check recovery across a controlled reboot before opening the demo for evaluation.

Monitor HTTPS readiness and certificate expiry externally. Daily, check DNS, process state, host disk and RAM, CPU credits, EC2 status, transfer, AWS spending and shared Cloudflare usage. Check AI separately. A green web probe means Caddy can serve static files. API readiness requires a recent committed demo ball. The liveness route is independent. [Restart policies](https://docs.docker.com/engine/containers/start-containers-automatically/) recover process exits. An unhealthy flag alone does not restart a running container.

```sh
prod ps
docker stats --no-stream
df -h
prod exec -T db psql -U postgres -d krikbuzz -c "SELECT pg_size_pretty(pg_database_size(current_database())), last_seq FROM matches WHERE id='demo'"
prod exec -T db psql -U postgres -d krikbuzz -c 'SELECT day, task, attempts, millineurons/1000.0 AS neurons FROM ai_usage ORDER BY day DESC, task LIMIT 6'
```

Investigate disk usage at 70% or any recurrent simulator errors. Check the database and available disk before restarting a stalled API. Keep the PostgreSQL and Caddy volumes. Never run `down -v` or volume pruning against production. Retain delivery history to preserve every cursor. This single host has no automatic failover.

## Backup, recovery and updates

Use a private directory outside the release. Make a daily dump and another before each upgrade. Transfer it promptly over SSH to encrypted off-host storage, verify its checksum and test restore. Keep a bounded rotation, for example seven daily copies. Backups contain user data and password hashes. Maintain encrypted copies of the environment and release separately. Protect Caddy's private keys. A lost Caddy volume requires certificate recovery or reissuance.

```sh
umask 077
mkdir -p "$HOME/krikbuzz-backups"
dump="$HOME/krikbuzz-backups/$(date -u +%Y%m%dT%H%M%SZ).dump"
prod exec -T db pg_dump -U postgres -Fc krikbuzz > "$dump" &&
  prod exec -T db pg_restore --list < "$dump" > /dev/null &&
  sha256sum "$dump"
```

For recovery, prefer the intact encrypted disk. Otherwise use a fresh host or isolated empty volumes, the matching release and the private environment. Fence the old simulator first. Start only the database, which creates the app role. Restore a verified trusted dump into its empty database before starting any writer.

```sh
prod up -d --wait db
prod exec -T db pg_restore -U postgres --exit-on-error --single-transaction -d krikbuzz < "$dump"
prod exec -T db psql -U postgres -d krikbuzz -c 'SELECT last_seq, (SELECT count(*) FROM balls) AS stored FROM matches'
prod up -d --wait --no-build
```

Check sequence continuity, roles, login and replay. Reassociate the Elastic IP if replacing the VM and repeat public checks. A dump can lose everything since the backup, including deliveries, accounts, picks and AI reservations. Recheck provider usage before enabling calls. Reload clients after such a recovery.

## Rolling back the final December 27 release

Use the preserved Phase 9 release directory and project with the existing environment. The prepared override points to `krikbuzz-rollback-web:0d0c09f` and `krikbuzz-rollback-api:0d0c09f`. Validate the override, replace web first and API second with the same single-service commands below, then check readiness, replay and the previous client files. Leave PostgreSQL and the volumes in place. Keep the Phase 9 worker at `/sw.js` so it can take over on update. A browser with a longer saved game may need an online visit to save a Phase 9 score. The worker retirement steps below apply only to a downgrade to the December 26 build.

## Upgrading from the December 26 release

Verify a fresh encrypted off-host restore before cutover. Record the current cursor, service IDs, disk, memory and AI ledger. Preserve the old release directory and tag the two running application images **before** building. The database bind mount for initialization points inside that release. Recreating the entire project from another directory can restart PostgreSQL.

Run these commands with Docker access in the old release. Use unique rollback tags for subsequent upgrades. The `prod` function above must refer to the existing environment and project.

```sh
for service in api web; do
  docker tag "$(docker inspect --format '{{.Image}}' "$(prod ps -q "$service")")" "krikbuzz-rollback-$service:d274b3f"
done
```

Append the stable VAPID settings privately, preserving every previous setting. Encrypt the updated environment separately and compare its decrypted bytes with the host file without printing either. In the new release, validate the checksum, build and run the configuration checks above while the old containers serve. Do not start a parallel simulator. For these application-only changes, replace one service at a time.

```sh
prod up -d --no-deps --no-build --wait --wait-timeout 90 api
```

Check the same database container, eight migrations, advancing cursor, health, readiness, push key and recap endpoint. Then run the following command.

```sh
prod up -d --no-deps --no-build --wait --wait-timeout 90 web
```

Verify TLS, every client file, the worker MIME type and revalidation, the saved cursor through live play, all mandatory flows, push delivery, real recap selection, usage and resources. Measure the delivery gap across replacement. Existing sockets may reconnect.

### Rolling back to the previous API and client

If migration or startup fails, the cursor stalls or required flows regress, return to the tagged images. Migrations 007 and 008 only add tables, an index and a foreign key referencing balls. Both run inside the existing migration transaction. Leave successful migrations and all data intact. The older runner checks only its own filenames. A local restore rehearsal wrote consecutive balls using the new, old and new compiled database code.

If new HTML reached users, copy [the retirement worker](deploy/retire-worker.js) from this checkout alongside a private rollback override on the host. It is deliberately outside the application archive. Use a readable file inside a protected directory. In the **old** release use an override like this, replacing the example absolute path.

```yaml
services:
  api:
    image: krikbuzz-rollback-api:d274b3f
  web:
    image: krikbuzz-rollback-web:d274b3f
    volumes:
      - /absolute/path/retire-worker.js:/srv/sw.js:ro
```

```sh
prod -f /absolute/path/rollback.yaml config -q
prod -f /absolute/path/rollback.yaml up -d --no-deps --no-build --wait web
prod -f /absolute/path/rollback.yaml up -d --no-deps --no-build --wait api
```

Skip web replacement if only the API changed. Keep serving the replacement at `/sw.js` as revalidated JavaScript for returning clients. A 404 can leave an installed worker active. The replacement takes control, deletes only Krikbuzz shell caches and unregisters. It leaves tabs open for drafts. Offline users may retain the shell until the next successful update check. Reload online and confirm old HTML, no registration, continued sequence, authentication and replay. The previous API sends no alerts. A later rollout may require renewed browser opt-in. Preserve the VAPID pair.

For incompatible migrations or storage failure, stop writes and recover into separate empty storage. Preserve the failed volume for diagnosis. Retire the address, VM, disks and private data only after the approved service window ends.
