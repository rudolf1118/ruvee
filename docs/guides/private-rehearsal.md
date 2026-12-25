# Private deployment rehearsal (operator guide)

How to install one Ruvee server on one Ubuntu 24.04 VPS, reachable only privately, with
**synthetic data only**, and take it through the rehearsal in
[deployment-rehearsal.md](../planning/deployment-rehearsal.md). It reuses what already exists:
`deploy/Caddyfile` and its generated headers, `ruvee-admin`, and the steps of
[database-roles.md](database-roles.md) and [server-backup-restore.md](server-backup-restore.md).
The host pieces are in `deploy/`.

> **Not a production deployment.** D-19 (independent review) is open and real data is refused by
> design: `ruvee-admin backup` backs up only a database named `ruvee_e2e_<hex>`. A rehearsal that
> passes shows that the procedure works on a real host. It approves nothing for real data.
> Nothing here has been run on a real server yet; the CI job "Deployment rehearsal host" runs
> §3 to §9 on a disposable Ubuntu 24.04 runner (what it does not cover is listed in §12).

## 1. The shape

```
 rehearsal laptop / phone ──(tailnet, WireGuard)──▶ VPS :443  Caddy (ruvee-caddy.service)
                                                     │  /           → apps/web/out (one build)
                                                     │  /api/*      → 127.0.0.1:4000
                                                     ▼
                                    ruvee-api.service (one process, runtime role)
                                                     ▼
                                    PostgreSQL 18 on localhost (fsync on)
 backups: /var/backups/ruvee ──copied──▶ separate backup storage
 offline: age identity, backup digests, OPAQUE setup copy (apart from each other and the backups)
```

| Piece                  | In `deploy/`                                                     | Installed as                                |
| ---------------------- | ---------------------------------------------------------------- | ------------------------------------------- |
| Caddy configuration    | `Caddyfile` (unchanged contract, HSTS on HTTPS)                  | read from `/opt/ruvee/current/deploy/`      |
| API unit               | `systemd/ruvee-api.service`                                      | `/etc/systemd/system/`                      |
| Caddy unit             | `systemd/ruvee-caddy.service`                                    | `/etc/systemd/system/`                      |
| Disk check             | `systemd/ruvee-diskcheck.{service,timer}`, `bin/ruvee-diskcheck` | `/etc/systemd/system/`                      |
| API environment        | `env/api.env.example`                                            | `/etc/ruvee/api.env` (root, 0600)           |
| Caddy environment      | `env/caddy.env.example`                                          | `/etc/ruvee/caddy.env` (root, 0644)         |
| Operator environment   | `env/operator.env.example`                                       | `/etc/ruvee/operator.env` (ruvee-ops, 0400) |
| `ruvee-admin` wrapper  | `bin/ruvee-admin`                                                | run as `sudo -u ruvee-ops …`                |
| PostgreSQL settings    | `postgresql/50-ruvee.conf`                                       | `/etc/postgresql/18/main/conf.d/`           |
| Journal cap            | `journald/50-ruvee.conf`                                         | `/etc/systemd/journald.conf.d/`             |
| Build manifest         | `bin/build-manifest`                                             | run in the release directory                |
| Synthetic sign-in page | `rehearsal/test-site/index.html`                                 | served on the rehearsal laptop only (§11)   |

Users: `ruvee-api` runs the API, `caddy` runs Caddy, `ruvee-ops` runs `ruvee-admin`. None can
log in. The API's user can read only its own OPAQUE setup file in `/etc/ruvee/api/` (0600): systemd
reads `api.env` as root, and `operator.env` belongs to `ruvee-ops`.

## 2. What you need before starting

- **The VPS:** x86-64, Ubuntu 24.04 LTS, 2 vCPU, 4 GB RAM (the build needs it; the services use
  far less, see the plan's measurements), 40 GB SSD, a 2 GB swap file. Console access from the
  provider, for when SSH is closed.
- **Private access:** a tailnet (Tailscale) with the VPS and the rehearsal devices in it, MagicDNS
  and HTTPS certificates enabled. The VPS's name, `<host>.<tailnet>.ts.net`, is the origin.
  Chosen by the owner on 2026-10-30. The steps are in §13; do them before §3.
- **Separate backup storage:** a location that is not the VPS (another machine you control, or an
  object store), reachable from the VPS for copying. Its credentials stay out of this repository.
- **An offline machine** for the age identity and the digests (§8).
- **The candidate commit** (§3) and its CI manifest artifact.

Never paste a private key, an identity, a password or a token into chat, an issue or a commit.
Every secret below is generated on the machine that keeps it.

## 3. The release: one commit, built reproducibly

The candidate is one full commit id, `<commit>`, whose CI run passed every job, including
"Deployment rehearsal host". That job publishes the artifact `deploy-rehearsal-<commit>`, holding
`build-manifest.txt`: the SHA-256 of every file the host will run or serve.

On the VPS, as an administrator (not root):

```bash
sudo install -d -o "$USER" /opt/ruvee/releases/<commit>
git clone https://github.com/<owner>/<repo>.git /opt/ruvee/releases/<commit>
cd /opt/ruvee/releases/<commit>
git checkout --detach <commit>
test "$(git rev-parse HEAD)" = <commit>
corepack enable
pnpm install --frozen-lockfile
pnpm turbo run build --filter=@ruvee/api --filter=@ruvee/web
deploy/bin/build-manifest > ~/build-manifest-<commit>.txt
diff ~/build-manifest-<commit>.txt <the CI build-manifest.txt for this commit>
sudo chown -R root:root /opt/ruvee/releases/<commit>
sudo ln -sfn /opt/ruvee/releases/<commit> /opt/ruvee/current
```

- The manifest goes to the administrator's home directory: `/opt/ruvee/releases` is owned by
  root, so `../` is not writable from the release directory (found in the rehearsal).
- The web export's build id is the commit, so the same commit builds to the same bytes anywhere
  (`RUVEE_BUILD_ID=<commit>` does the same outside a git checkout). The CI job checks this: it
  builds the commit a second time, from `git archive`, in `/opt/ruvee/releases`, and compares.
- An empty `diff` is required. Any difference stops the rehearsal: find out why first.
- The release keeps its development dependencies: `ruvee-admin restore` runs
  `node_modules/.bin/prisma migrate deploy`.
- Versions: use the Node.js, Caddy and PostgreSQL versions that CI recorded for this commit
  (`versions.txt` in the same artifact). Node.js from the official `linux-x64` tarball, checked
  against `SHASUMS256.txt` and its signature, extracted into `/usr/local` (the unit runs
  `/usr/local/bin/node`). PostgreSQL 18 from the PGDG apt repository. Caddy from the Caddy
  project's apt repository, held at that version (`apt-mark hold caddy`), with the package's own
  `caddy.service` disabled. `age` from Ubuntu.

## 4. The host

As root (or with sudo), once:

```bash
# Users and directories
for u in ruvee-api ruvee-ops; do
  useradd --system --home-dir /nonexistent --no-create-home --shell /usr/sbin/nologin "$u"
done
install -d -m 0755 /etc/ruvee
install -d -m 0700 -o ruvee-api -g ruvee-api /etc/ruvee/api
install -d -m 0700 -o ruvee-ops -g ruvee-ops /var/backups/ruvee

# PostgreSQL settings and the journal cap
install -m 0644 /opt/ruvee/current/deploy/postgresql/50-ruvee.conf /etc/postgresql/18/main/conf.d/
systemctl restart postgresql@18-main
install -d /etc/systemd/journald.conf.d
install -m 0644 /opt/ruvee/current/deploy/journald/50-ruvee.conf /etc/systemd/journald.conf.d/
systemctl restart systemd-journald
```

- **Firewall and SSH:** done in §13.5: `ufw` drops everything inbound from the internet, and the
  provider's firewall, if it has one, allows nothing inbound. SSH accepts keys only. PostgreSQL and
  the API listen on loopback only (checked in CI), and Caddy listens on 443 and 80. What reaches
  them over `tailscale0` is decided by the **tailnet policy**, not by `ufw` (§13.5). Tailscale's
  own WireGuard port, 41641/udp, may stay reachable from the internet (§13.6).
- **Time:** `systemd-timesyncd` on. Tokens and login states expire by the clock.
- **Updates:** `unattended-upgrades` for security updates; reboots by hand during the rehearsal.
- **Tailscale and Caddy:** `TS_PERMIT_CERT_UID=caddy` in `/etc/default/tailscaled` (§13.4),
  so Caddy can obtain the `*.ts.net` certificate from tailscaled. The name then appears in
  public Certificate Transparency logs (§13.1).

## 5. Secrets and configuration (generated on the host)

Three database passwords, generated on the host and written only into the files that need them.
Hex, so no quoting is needed:

```bash
openssl rand -hex 32   # once per role: owner, operator, runtime
```

- **Owner:** used for `prisma migrate deploy` only (§6). Not stored in any file on the host; keep
  it where you keep the rehearsal's other credentials, typed into the command when needed.
- **Operator:** `/etc/ruvee/operator.env` (from `deploy/env/operator.env.example`), owner
  `ruvee-ops`, mode 0400.
- **Runtime:** `/etc/ruvee/api.env` (from `deploy/env/api.env.example`), owner root, mode 0600.
  Do not set `OPAQUE_SERVER_SETUP_FILE` there.
- **Caddy:** `/etc/ruvee/caddy.env` from `deploy/env/caddy.env.example`, with the same origin as
  `PUBLIC_ORIGIN`.
- **OPAQUE setup file,** once, as the API's user:
  `sudo -u ruvee-api node /opt/ruvee/current/apps/api/dist/admin/cli.js opaque-setup --out /etc/ruvee/api/opaque-server-setup`
  (mode 0600; it refuses to overwrite; the API refuses it in production if group or others can
  read it). Copy it offline, apart from the backups and the age
  identity (server-backup-restore.md §1).
- **Backup recipient:** made offline (§8); only the `age1…` public key goes into
  `operator.env`.

The database is named `ruvee_e2e_<8 hex>` (for example from `openssl rand -hex 4`). That name is
what keeps `ruvee-admin backup` usable for synthetic data and closed to real data.

## 6. Database: roles, migration, init, grant-runtime

In this order (database-roles.md §2, with these names):

1. As the cluster administrator (`sudo -u postgres psql`): the three roles, then `\password`
   for each, then `CREATE DATABASE ruvee_e2e_<hex> OWNER ruvee_operator` and the database
   statements of database-roles.md §2.
2. As the schema owner, from the release (the password is typed, not stored):

   ```bash
   cd /opt/ruvee/current/apps/api
   read -rs OWNER_PASSWORD
   sudo -u ruvee-ops env CHECKPOINT_DISABLE=1 \
     DATABASE_URL="postgresql://ruvee_owner:${OWNER_PASSWORD}@127.0.0.1:5432/ruvee_e2e_<hex>" \
     node_modules/.bin/prisma migrate deploy
   unset OWNER_PASSWORD
   ```

3. As the operator: `sudo -u ruvee-ops /opt/ruvee/current/deploy/bin/ruvee-admin init`
   (marks a fresh installation and grants the runtime role exactly its list).
4. After every later migration: step 2, then `… ruvee-admin grant-runtime`.
5. For each synthetic account: `… ruvee-admin bootstrap-token` (single use, 60 minutes, one
   account).

## 7. Services, health, restarts, logs, disk

```bash
install -m 0644 /opt/ruvee/current/deploy/systemd/ruvee-{api,caddy,diskcheck}.service \
  /opt/ruvee/current/deploy/systemd/ruvee-diskcheck.timer /etc/systemd/system/
systemctl daemon-reload
systemctl disable --now caddy.service
systemctl enable --now ruvee-api.service ruvee-caddy.service ruvee-diskcheck.timer
```

- **Health:** `curl -fsS http://127.0.0.1:4000/health/ready` on the host (200 when the API holds
  the instance lock and reaches the database); `/health/live` for the process alone. Health
  routes are not proxied by Caddy. From a rehearsal device: `https://<host>.<tailnet>.ts.net/`.
- **Restarts:** both units restart on any exit after 5 s; ten failures in five minutes leave the
  unit failed (`systemctl --failed`). The API waits for PostgreSQL by itself and takes the lock
  again after a database restart.
- **Logs:** the journal, `journalctl -u ruvee-api -u ruvee-caddy`. Capped at 1 GB, at least 2 GB
  kept free, 30 days. The API never logs request bodies, tokens or keys.
- **Disk:** `ruvee-diskcheck.timer` checks `/`, `/var/lib/postgresql` and `/var/backups/ruvee`
  every 15 minutes; at 80 % used it logs a warning and the service fails. Nothing sends an alert
  anywhere: during the rehearsal, look at `systemctl --failed` and the journal daily.
- **Sandbox:** `systemd-analyze security ruvee-api` gives the exposure score (recorded in CI).
  The API may only use loopback (`IPAddressDeny=any`, `IPAddressAllow=localhost`).

## 8. Encrypted backups

1. **Offline, once:** `age-keygen -o ruvee-rehearsal-identity.txt` on the offline machine. Put
   the printed `age1…` into `operator.env` as `BACKUP_AGE_RECIPIENT`. The identity never
   reaches the VPS except for a restore (§9), and never the backup storage.
2. **Backup:**
   `sudo -u ruvee-ops /opt/ruvee/current/deploy/bin/ruvee-admin backup --out /var/backups/ruvee --synthetic-test-only`.
   Three files, 0600. Write the printed **backup digest** on the offline machine or on paper,
   with the date; that record is the only proof a backup is yours.
3. **Copy off the host** to the backup storage. Check each copy with `sha256sum` against the
   manifest (that finds damage, not substitution: the digest does that).
4. **Retention** for the rehearsal: keep every set until the rehearsal is closed. The guide's
   7 daily, 4 weekly, 6 monthly applies later.
5. Backups are run by hand during the rehearsal. A timer would keep the operator's database
   password on the host for unattended use; that is a later decision.

## 9. Restore into a separate, empty target, and switching to it

Follow server-backup-restore.md §4 and §5, with:

- the target `ruvee_e2e_<new hex>`, created empty as in database-roles.md §5;
- the identity copied for this run only into `/run/ruvee-restore/` (mode 0700, owner
  `ruvee-ops`) and deleted right after, and the digest from your offline record;
- `sudo -u ruvee-ops env RESTORE_DATABASE_URL=… /opt/ruvee/current/deploy/bin/ruvee-admin restore …`,
  timed (`time`), then `restore-review` and `restore-complete`, then `restore-reopen-code
--restore-id <id> --account <username>` for each account.

To serve the restored database: stop `ruvee-api`, change the database name in `DATABASE_URL` in
`/etc/ruvee/api.env` **and** in `RUVEE_ADMIN_DATABASE_URL` in the operator's environment file, start
it. The old database stays untouched until you decide otherwise (§10).

## 10. Upgrade, rollback, cleanup

- **Upgrade:** build the new commit into its own release directory (§3), take a backup (§8),
  stop the API, migrate as the owner and `grant-runtime` (§6), point `/opt/ruvee/current` at the
  new release, start the API, restart Caddy.
- **Rollback without a migration in between:** point `current` back at the previous release and
  restart both services.
- **Rollback across a migration:** migrations only go forward. Restore the backup taken before
  the upgrade into a **new** database (§9) with the previous release, and switch to it. The
  newer database stays as it is, as evidence.
- **Ending the rehearsal, keeping evidence:** first copy off the host: the journal
  (`journalctl -u ruvee-api -u ruvee-caddy -u ruvee-diskcheck -o short-iso > …`), the build
  manifests, `systemd-analyze security` output, the measurements and the restore timings. Keep
  the backup sets and the digest record until the rehearsal report is accepted. Then stop and
  disable the units, drop exactly the rehearsal databases by name and the three roles, delete
  the OPAQUE setup file and its offline copy, delete the rehearsal identity everywhere, and
  destroy the VPS. Remove the VPS and devices from the tailnet. Never reuse any of these for real
  data.

## 11. The synthetic sign-in page for autofill

On the rehearsal laptop:
`python3 -m http.server 3105 --bind 127.0.0.1 --directory deploy/rehearsal/test-site`. The
extension fills only the exact saved origin, so save the synthetic login for
`http://127.0.0.1:3105` (loopback HTTP is allowed for fill; nothing leaves the laptop).

## 12. What CI checks and what it does not

The job "Deployment rehearsal host" (`deploy/test/host-rehearsal.sh`, on `ubuntu-24.04`) does
§3 to §9 with this repository's files on a throwaway runner: the manifest comparison, PostgreSQL
`fsync`, `synchronous_commit`, `full_page_writes` and `listen_addresses`, the roles and their
order, the environment templates with no placeholder left, `systemd-analyze verify`, the API
running as `ruvee-api` on loopback, HTTPS through Caddy with HSTS, CSP and no `Server`, the
HTTP-to-HTTPS redirect, what the API user and the runtime role cannot do, a restart, a killed
API, a PostgreSQL restart, the disk check, a backup, a restore with a wrong digest (refused) and
the right one (timed), its review and completion, and the switch.

It does **not** cover: a real VPS, Tailscale and its certificate, a host reboot, the browser
flows and the extension against that host, a backup containing an account (CI's snapshot is
an initialized installation without one; the browser restore suite covers accounts on
loopback), copying to separate storage, or real time passing (log rotation, the timer, expiry).
Those are the rehearsal's acceptance criteria.

## 13. Private access with Tailscale, step by step

The owner chose Tailscale for the rehearsal on 2026-10-30. This section is the access
procedure. Do it **before** §3, while the provider's firewall still allows SSH from your own
address. Checked against Tailscale's documentation and package index on 2026-10-30: the stable
client was 1.104.4, with an Ubuntu 24.04 (`noble`) apt repository; HTTPS certificates need
MagicDNS; Caddy 2.5 or later fetches `*.ts.net` certificates from tailscaled by itself.

What this gives: Ruvee is reachable only from the tailnet users and devices that the tailnet
policy allows, on 443; being in the tailnet is not by itself permission. PostgreSQL and the
API stay on loopback. SSH is plain OpenSSH with keys, reachable on `tailscale0` only. **Tailscale
SSH stays off** (no `--ssh`), so a Tailscale account compromise does not by itself open a shell.
The provider's console is the way back in if the tailnet or the firewall fails.

### 13.1 Names, and what the certificate discloses

The origin is `https://<machine>.<tailnet>.ts.net`. Its certificate comes from Let's Encrypt,
and **every public certificate is published in the Certificate Transparency logs**. Anyone can
search them and read both the machine name and the tailnet DNS name. Only machines that obtain a
certificate are published: the VPS, not the rehearsal laptops. Disabling HTTPS later does not
remove or revoke what was published.

- **Choose a neutral machine name** before the first certificate, for example `rehearsal-01`,
  with no product, person, company or purpose in it. Rename the machine in the admin console
  before §13.4 if needed. Every name the VPS ever gets a certificate for stays public.
- **Choose the tailnet DNS name** on the DNS page. It can only be changed by switching to a
  randomly generated one, so pick the random name if the default reveals who you are.
- CT publishes the name, not an address. The name is resolved by MagicDNS inside the tailnet.
  Checking that it does not resolve from a public resolver is part of A-02.
- Let's Encrypt limits how often a name can be issued (Tailscale's documentation mentions waits
  of up to 34 hours). Do not wipe `/var/lib/ruvee-caddy` repeatedly. Certificates last 90 days,
  and Caddy renews them through tailscaled.

### 13.2 In the Tailscale admin console (owner)

1. Use a tailnet for the rehearsal only, if you can. If it is an existing tailnet, the policy
   below must be **added to** what is there, and no existing rule (such as the default allow-all)
   may still reach `tag:ruvee-rehearsal`.
2. **DNS page:** enable MagicDNS, then **Enable HTTPS** under HTTPS Certificates, and accept the
   notice that names are published (§13.1).
3. **Access controls:** a tag owned by admins, and a grant from your own login only (grants are
   Tailscale's recommended syntax):

   ```json
   {
     "tagOwners": { "tag:ruvee-rehearsal": ["autogroup:admin"] },
     "grants": [
       {
         "src": ["<your-tailscale-login>"],
         "dst": ["tag:ruvee-rehearsal"],
         "ip": ["tcp:443", "tcp:22"]
       }
     ]
   }
   ```

   Nothing grants the VPS access to any other device: rules are one-way.

4. Tagged devices have key expiry off. Leave expiry on for the laptops.

### 13.3 At the provider (owner)

- The VPS (§2). Its firewall: inbound SSH (22/tcp) **from your current public address only**,
  nothing else inbound, outbound open. Leave 41641/udp closed there if you can: Tailscale works
  without inbound ports, through relays if needed. Without a provider firewall, 41641/udp stays
  publicly reachable (§13.5); that is expected and recorded, not a reason to stop.
- **Check that the provider's console works** (log in once, as your administrator user, with
  a password set for that user for the console only). That is the recovery path for every
  step below.
- Your SSH public key in the administrator's `authorized_keys`. The private key stays on your
  laptop.

### 13.4 On the VPS: Tailscale

Over SSH from your address, as the administrator. Keep this first session open until §13.6 is
verified.

```bash
curl -fsSL https://pkgs.tailscale.com/stable/ubuntu/noble.noarmor.gpg \
  | sudo tee /usr/share/keyrings/tailscale-archive-keyring.gpg >/dev/null
curl -fsSL https://pkgs.tailscale.com/stable/ubuntu/noble.tailscale-keyring.list \
  | sudo tee /etc/apt/sources.list.d/tailscale.list
sudo apt-get update
sudo apt-get install -y tailscale
echo 'TS_PERMIT_CERT_UID=caddy' | sudo tee -a /etc/default/tailscaled
sudo systemctl restart tailscaled
```

Then the **owner** runs, in that session or the provider's console:

```bash
sudo tailscale up --hostname=<machine> --advertise-tags=tag:ruvee-rehearsal
```

It prints a login URL. Open it in your own browser and approve, without pasting it anywhere
else. Do not use an auth key: no key needs to exist, and none goes into chat. Then:

```bash
tailscale status
tailscale ip -4
tailscale status --json | grep -A2 CertDomains   # must list <machine>.<tailnet>.ts.net
```

`TS_PERMIT_CERT_UID=caddy` lets only the `caddy` user, besides root, fetch the certificate. The
`caddy` user exists once the Caddy package is installed (§3).

### 13.5 Private SSH first, then the firewall

1. From the laptop, in the tailnet, open a **second** session:
   `ssh <admin>@<machine>.<tailnet>.ts.net`. Check `ss -tnp | grep :22` there: the peer must
   be a `100.x` address.
2. Then, in that second session:

   ```bash
   sudo ufw default deny incoming
   sudo ufw default allow outgoing
   sudo ufw allow in on tailscale0 to any port 22 proto tcp
   sudo ufw allow in on tailscale0 to any port 443 proto tcp
   sudo ufw allow from <your-public-address> to any port 22 proto tcp   # temporary
   sudo ufw enable
   sudo ufw status verbose
   ```

3. Open a **third** session over the tailnet. Only if it works, run
   `sudo ufw delete allow from <your-public-address> to any port 22 proto tcp`, and
   remove the SSH rule from the provider's firewall (inbound: nothing).
4. `sudoedit /etc/ssh/sshd_config.d/50-ruvee.conf` with `PasswordAuthentication no`,
   `KbdInteractiveAuthentication no` and `PermitRootLogin no`, then `sudo sshd -t`,
   `sudo systemctl reload ssh`, and again a new session over the tailnet before closing the others.

**What `ufw` does and does not do here.** In its default netfilter mode, `tailscaled` inserts its
own `ts-input` chain ahead of `ufw`, with `-i tailscale0 -j ACCEPT` and an accept rule for its
WireGuard port, 41641/udp. So:

- On `tailscale0`, `ufw`'s rules above are not reached. **The tailnet policy is the filter that
  applies**: it must allow only the intended user, and only 443 (and 22 for the administrator), to
  `tag:ruvee-rehearsal`. Check it in the admin console's access controls and its tests (§13.2),
  and again after any policy change. Being a member of the tailnet does not authorize access.
- **41641/udp stays reachable from the internet** whatever `ufw` says. It answers only
  authenticated WireGuard handshakes and has no service behind it. Closing it needs the
  provider's firewall, or `tailscale up --netfilter-mode=nodivert` with rules of your own.
- `ufw` still drops everything else from the internet: 22, 80, 443 and every other port.

Check: `sudo iptables -S ts-input` lists those rules; `sudo ufw status verbose` shows the rules
above.

**Recovery:** in the provider's console, `sudo ufw disable` or `sudo tailscale up` again.
The console needs no network rule. If the tailnet is down, the provider's firewall can be opened
to your address for a while. Close it again afterwards.

### 13.6 Check the exposure (A-02), before any Ruvee service runs

- From **outside** the tailnet (Tailscale off on the laptop, or another network):
  `nc -vz -w 5 <public-address> 22` and `… 443` time out; `… 80`, `… 5432` and `… 4000` time
  out. Do not record this as "every public port is closed": 41641/udp is expected to answer
  WireGuard (§13.5). Record it as it is.
- From inside the tailnet, as the allowed user: 443 (and 22 for the administrator) connect; 80,
  4000 and 5432 do not. From a tailnet device or user the policy does not allow, nothing
  connects. Keep the admin console's policy tests for this (§13.2).
- On the VPS: `sudo ss -tlnp` shows 5432 and 4000 on `127.0.0.1` only once they run (§6, §7).
  Caddy listens on `*:443` and `*:80`. `ufw` drops 80 from the internet and the tailnet policy
  does not allow it over `tailscale0`, so its redirect is unreachable, and you use `https://`
  directly.
- `dig +short <machine>.<tailnet>.ts.net @1.1.1.1` from outside the tailnet: record the answer.
  Nothing, or only a `100.x` address (not routable from the internet), is expected. A public
  address is a finding.

### 13.7 The rehearsal devices

- Install Tailscale from tailscale.com/download or the platform's app store. Sign in to the
  same tailnet with the login named in the grant. Keep "Use Tailscale DNS settings" on (the
  default) so MagicDNS resolves the name.
- Browsers and Chromium for the extension need nothing else: the certificate is publicly
  trusted. **Never** add an exception, install a root, or start a browser with a flag that
  skips certificate checks. If the page shows a certificate warning, stop and find out why.
- Check on each device: `curl -sS -o /dev/null -w '%{http_code} %{ssl_verify_result}\n' https://<machine>.<tailnet>.ts.net/`
  prints `200 0`, and the browser shows a valid certificate for exactly that name.
- `PUBLIC_ORIGIN` and `RUVEE_SITE_ADDRESS` (§5) are `https://<machine>.<tailnet>.ts.net`.
  The extension pairs against that origin. The autofill test site stays on the laptop (§11).
- Two laptops, or two browser profiles on one laptop, give the two-device criteria. Mobile is
  not part of this rehearsal.

### 13.8 What is not checked until the VPS exists

CI has no tailnet. The first `ruvee-caddy` start on the VPS is the first time Caddy fetches a
certificate from tailscaled through its socket, from inside the unit's sandbox
(`ProtectSystem=strict`, `AF_UNIX` allowed). If it fails, the journal shows it. Then the unit
needs a change, made in this repository and checked in CI. The host is never patched by hand.
