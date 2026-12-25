# Server backup and restore (operator guide)

For the person who runs a Ruvee server, who in V1 is also the account's owner. Design and
reasons:
[backup-restore.md §3](../architecture/backup-restore.md#3-operational-server-backup-milestone-m1).

> **Status (2026-10-26): development only.** Everything below is implemented and tested against
> synthetic test databases. It is **not** ready for real data: `ruvee-admin backup` refuses any
> database except a synthetic `ruvee_it_*` / `ruvee_e2e_*` one, and the independent review
> (D-19) is still open. Nothing here has been run on a deployed server. Use it to rehearse, with
> synthetic data.

## 1. What you need, and where it lives

| Thing                        | What it is                                   | Where it must be                                                                                    |
| ---------------------------- | -------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Recipient `age1…`            | The public key backups are encrypted to      | Server configuration: `BACKUP_AGE_RECIPIENT`. Not secret                                            |
| Identity `AGE-SECRET-KEY-1…` | The private key that decrypts every backup   | **Offline only** (a USB key in a drawer, a paper copy). Never on the server, never with the backups |
| Backup digests               | One 64-character line printed by each backup | Offline, with the identity or on paper; **not** in backup storage                                   |
| OPAQUE setup file            | The server's login key (made once)           | Offline copy, apart from the backups and from the identity                                          |
| Backup sets                  | Three files per backup                       | Backup storage, at least one copy off the server                                                    |
| Your Recovery Kit, password  | Your account's own secrets                   | Wherever you keep them; never with any of the above                                                 |

Whoever has a backup **and** the identity can attempt to guess your password offline if they also
have the setup file; that is why the three are kept apart.

Requirements: the built API (`pnpm --filter @ruvee/api build`), the PostgreSQL client tools of the
server's major version (`pg_dump`, `pg_restore` 18), or `RUVEE_PG_TOOLS_PREFIX` to run them
inside the database container (README, "integration tests"). Prefer the
native tools on a real host: with the prefix, stopping the command (or a crash) ends only the
`docker exec` client, and the `pg_restore` inside the container keeps running until its input
ends. The restore never gives it a complete unverified archive (the last part is held back until
the dump verified, review R15), so it rolls back, and the database stays closed either way; still
drop such a target and restore into a new one.

## 1a. A new installation

A new database is served only after you mark it, once, as a fresh installation: run migrations
as the schema owner, then
`RUVEE_ADMIN_DATABASE_URL=… RUVEE_RUNTIME_ROLE=… pnpm --filter @ruvee/api admin init` as the
operator ([database-roles.md](database-roles.md) §2). Until then the API answers
`503 maintenance` to everything except health checks. `init` refuses a database that was
restored (it opens only through its reopening, §5) or is already initialized.

## 1b. Device keys (D-31) and devices set up before them

Every device holds its own Ed25519 key and proves it when it signs in
([device-proof.md](../security/device-proof.md)); the password alone signs in only with a short,
restricted session. An account set up before this change (synthetic development data only) can
no longer sync and can't be enrolled again: its browser keeps the local copy, and its items move to
a new account ([legacy-account-migration.md](legacy-account-migration.md)). A restored server has
the device keys of its snapshot; a snapshot from before device keys can't be reopened at all. Keep
its devices' local copies and move them the same way.

## 2. Make the key pair (once, offline)

Make the identity on a machine you trust, **not** on the server, with the maintained `age` tool
(age-encryption.org; Ruvee's tools never generate your real identity):

```bash
age-keygen -o ruvee-backup-identity.txt
```

It prints the public key (`Public key: age1…`). `age-keygen`'s file is used as is by
`ruvee-admin restore --identity` (checked with age v1.3.2). Put that value in the server's configuration as
`BACKUP_AGE_RECIPIENT`. Keep `ruvee-backup-identity.txt` offline, mode 0600, and make a second
offline copy. If you lose every copy, every backup is unreadable.

## 3. Make a backup

```bash
RUVEE_ADMIN_DATABASE_URL=… BACKUP_AGE_RECIPIENT=age1… pnpm --filter @ruvee/api admin backup --out /backups --synthetic-test-only
```

- `RUVEE_ADMIN_DATABASE_URL` is the **operator** role's URL ([database-roles.md](database-roles.md)),
  never the API's `DATABASE_URL`: the runtime role cannot read the migration table, so a backup
  as it fails before writing anything. It must be a plain `postgresql://user:password@host:port/database` URL: query
  parameters (`?dbname=…`, `?options=…`, `?service=…`, `?sslmode=…`), fragments and several hosts
  are refused, and inherited `PG*` variables (`PGDATABASE`, `PGOPTIONS`, `PGSERVICE`, …) are
  ignored. The tool checks on its own connection which database and user it reached, and
  `pg_dump`'s archive header must name the same database before a byte is written; otherwise
  nothing is published (`backup: pg_dump read another database`).
- `/backups` must exist. Three files appear, owner-only (0600): `ruvee-<time>.dump.age`,
  `ruvee-<time>.meta.age` and `ruvee-<time>.manifest.json`. The database stays online.
- The command prints **`Backup digest: <64 hex>`**. Write it down offline (§1). It is the only way
  to tell later that a backup is the one you made: age encryption does not say who made a file,
  and anyone who knows the public key can make one.
- Copy the three files off the server. Check the copy with `sha256sum` against the SHA-256 values
  in the manifest; that only detects a damaged copy, not a swapped one.
- If the command fails or is interrupted (Ctrl-C), it removes what it wrote and nothing is
  published. If the process was killed outright, `*.partial` files may remain: delete them; they
  are never a backup.

Retention suggestion: 7 daily, 4 weekly, 6 monthly. Every backup can be opened with the password
and Recovery Kit of its own day, for as long as it exists.

## 4. Restore onto a clean host

1. **Stop the old server** if it still runs, so no device writes to it. Leave devices as they
   are: a device that is ahead of the backup is never erased by itself and can export its data.
2. **Prepare the host:** install the same or a newer Ruvee; create the three database roles if
   the cluster does not have them, and a **new, empty** database owned by the operator role, with
   `public` owned by the schema owner ([database-roles.md](database-roles.md) §5). The operator
   is **not** a superuser and has `CREATEROLE` (a restored dump runs as SQL; see
   backup-restore.md §3.2b); the restore refuses a superuser. It keeps its own state in a schema,
   `ruvee_control`, owned by the operator, and runs `pg_restore` as a **loader role** it creates for
   this one restore (`ruvee_loader_<16 hex>`): it may only connect and create objects in `public`,
   so SQL in the dump cannot reach the restore state. The loader role is dropped when loading ends.
   `RESTORE_DATABASE_URL` (the operator on the new database) follows the same rule as above (no
   query parameters), and `RUVEE_RUNTIME_ROLE` names the API's role, which the restore gives
   exactly its list; the API's `DATABASE_URL` is that role's URL. Put the OPAQUE setup file's offline copy at
   `OPAQUE_SERVER_SETUP_FILE`; write `.env` with new host values and the same `PUBLIC_ORIGIN`,
   `SESSION_COOKIE_SECURE` and `EXTENSION_ORIGINS` as before (the restore prints nothing secret;
   these values are in the encrypted metadata and in your old configuration).
3. **Bring the identity for this run only:** copy it to the host, mode 0600, in a directory only
   you can read. It is read by this one command and is never configuration.
4. **Restore:**

   ```bash
   RESTORE_DATABASE_URL=… RUVEE_RUNTIME_ROLE=… pnpm --filter @ruvee/api admin restore \
     --manifest /backups/ruvee-<time>.manifest.json \
     --identity /path/to/ruvee-backup-identity.txt \
     --trusted-digest <the digest you wrote down>
   ```

   Before it creates anything it checks the digest, every file, the identity, and decrypts and
   hashes the whole dump. It reads each file once (symbolic links are refused) and copies the
   encrypted dump into a private directory (mode 0700, under the system temporary directory, or
   `--staging-dir <dir>`), and loads **that** copy, checking it again while loading; changing the
   files in backup storage during the restore has no effect. Nothing decrypted is written to disk;
   the copy is deleted when the command ends. After loading, everything the dump created must be
   an object Ruvee itself creates (its tables, indexes, sequences, constraints and enums);
   anything else (a function, trigger, rule, view, policy, another schema, …) fails the restore. It then loads, migrates and ends every session, pairing and unused setup
   token. Note the printed **restore id**. `--no-trusted-digest` exists for when you have no record;
   the restore then says, and the review shows, that provenance was not checked.

5. **Delete the identity from the host** (it is no longer needed). On SSDs a deleted file may be
   recoverable; treat the host as having seen the identity.
6. **Start the API** at the same `PUBLIC_ORIGIN`. Every API request answers
   `503 maintenance`; health checks answer. Clients say the server is being restored and stay
   read-only.

## 5. Review, then reopen

```bash
RESTORE_DATABASE_URL=… pnpm --filter @ruvee/api admin restore-review
```

It prints the restore id, the snapshot time, the backup digest and whether it was checked, every
device as of the snapshot, **what works again for the reopening only** (the password, Recovery
Kit and keys as of the snapshot), and what the server cannot know.

1. For every device you **removed after the snapshot**:
   `restore-review --revoke-device <id> --reason lost|retired`.
2. End the review:

   ```bash
   RESTORE_DATABASE_URL=… pnpm --filter @ruvee/api admin restore-complete --restore-id <id> --devices-reviewed --accept-restored-credentials
   ```

   The server answers again, but **every account in the backup is still locked**, each until its
   own owner reopens it. No code is printed yet; the command lists the line to run for each
   account. (If the snapshot had no account, setting up needs a new token from `bootstrap-token`.)

   Point the API's `DATABASE_URL` **and** `RUVEE_ADMIN_DATABASE_URL` at the restored database now.
   With the old one still in `RUVEE_ADMIN_DATABASE_URL`, `accounts`, `account-disable` and
   `bootstrap-token` would act on the old database; they print its name and warn when no running
   API serves it. Then turn off again any account you had turned off **after** the backup: the
   restored server does not know about it (`ruvee-admin account-disable --account <username>`).

3. **For each account**, when that person is there to use it, make its code:

   ```bash
   RESTORE_DATABASE_URL=… pnpm --filter @ruvee/api admin restore-reopen-code --restore-id <id> --account <username>
   ```

   It prints a **reopening code** (`RC1-…`) once, valid for 60 minutes and for that account only.
   Only its hash is stored. Give it to that person directly, in person or on a call where you know
   it is them: whoever holds it together with an old password can take over the account. People can
   reopen in any order, and nobody waits for anybody else.

4. **The owner reopens**, in the web app, with the code **and** their credential as of the backup,
   on one of two paths.
   - **Password path** (preferred; keeps that device's data): on a device that was active at the
     time of the backup, unlock, choose **Reopen your account**, enter the code and the master
     password **as of the backup**. The device's own Secret Key is what decrypts.
   - **Recovery Kit path**: on a browser with no Ruvee data, choose **Reopen your
     account after a server restore** on the welcome screen, enter the code, the username and the Recovery
     Kit **as of the backup**. (A browser that holds a vault refuses this path, so it can never
     wipe newer local data.)

   Either way you then **must** set a new master password and get a new Recovery Kit, which you
   type back before anything is sent. Both are installed in one step; only then does the account
   open, its old sessions and codes end, and the old password and kit stop working.

5. If a device was lost, also replace the Secret Key now (**Security**); the new session is fresh
   enough. None of this revokes copies anyone already made.

**If the reopening is interrupted** (the code expired, five failed attempts with it used it up, or the
tab closed during the reopening): make a new code on the host with the same command. It
revokes that account's earlier codes and any reopening in progress, and leaves other accounts
alone. Nothing reopens on its own. `restore-review` shows which accounts still wait.

On other devices: those in step with the backup sign in with the **new** password and continue.
Those ahead show "the server reports that it was restored": open **Security → After a server
restore**, download the verified copy (it does not contain changes still waiting to sync; the
screen says how many, and they stay on the device until you erase it), erase the device only if
you choose to, then pair or recover it again and re-enter newer items from the copy (opened
read-only from the welcome screen). A device whose Secret Key was replaced after the backup
cannot use the password path; use the Recovery Kit path on a new browser.

## 6. When something fails

| What happened                                                       | What it means                                                                                              | What to do                                                                                   |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `verify: … trusted digest …`                                        | This is not the backup you recorded                                                                        | Stop. Find the right set; do not use `--no-trusted-digest` to get past it                    |
| `verify: … could not be decrypted and authenticated`                | Wrong identity, or a damaged, truncated or altered file                                                    | Try another copy of the set; nothing was created                                             |
| `verify: this identity is not the backup's recipient`               | You brought the wrong identity file                                                                        | Use the identity matching `BACKUP_AGE_RECIPIENT` at backup time                              |
| `verify: … readable by others`                                      | The identity file is not 0600                                                                              | `chmod 600` it                                                                               |
| `verify: … newer or unknown schema`                                 | The backup is from a newer Ruvee                                                                           | Install the same or a newer Ruvee                                                            |
| `prepare: the target database is not empty`                         | Never restores over data                                                                                   | Create a new, empty database                                                                 |
| `load: …` or `migrate: …`, or the restore was killed                | The new database is half-restored and stays closed (maintenance)                                           | Drop that database; restore again into a new one                                             |
| `load: … objects Ruvee never creates`                               | The dump holds SQL objects Ruvee does not make: the backup is not trustworthy                              | Stop. Drop that database; use another backup and find out who changed this one               |
| Restore killed during loading                                       | A `ruvee_loader_…` role may remain (its name is in `ruvee_control.restore_guard.loader_role`)              | Drop the database, then `DROP ROLE` that exact name                                          |
| `… query parameters` or `pg_dump read another database`             | The URL or the tools reached something other than the named database                                       | Use a plain URL; check `RUVEE_PG_TOOLS_*`; nothing was written                               |
| `backup: …` (any)                                                   | Nothing was published                                                                                      | Fix the cause (space, tools, recipient) and run again; delete stray `*.partial`              |
| Web app: "That reopening code, username or credential doesn't work" | A wrong, expired, used or replaced code, or a wrong backup-time credential (five failures revoke the code) | Check them; if needed, `restore-reopen-code` on the host                                     |
| Web app: "newer Secret Key than the backup"                         | That device's `SK` was replaced after the backup                                                           | Reopen with the Recovery Kit path on a browser with no Ruvee data                            |
| Web app: "This browser holds a vault"                               | The Recovery Kit path would replace this browser's data                                                    | Use the password path on it, or another browser                                              |
| `… restore-reopen-code` refuses                                     | The review is not finished, or that account is already open                                                | Finish the review first, or nothing to do: `ruvee-admin accounts` shows each account's state |

## 7. Serving the web app and API (Caddy)

`deploy/Caddyfile` serves the export and proxies `/api/` to the API. Its security headers (the
CSP, whose script hashes belong to one build, and the cache rules) are **not** in the Caddyfile:
`pnpm --filter @ruvee/web build` writes them to `apps/web/out-caddy/security-headers.caddy`, and
the Caddyfile imports that file. Deploy `out/` and `out-caddy/` from the **same** build. Without
the file Caddy does not start; there is no default policy. The build refuses to write it for an
empty or weakened CSP or for the diagnostic export.

- Environment: `RUVEE_SITE_ADDRESS` (default `http://127.0.0.1:3101`), `RUVEE_WEB_ROOT` (the
  directory holding `out/` and `out-caddy/`, default `apps/web`), `RUVEE_API_UPSTREAM` (default
  `127.0.0.1:4000`). `RUVEE_CSP` is no longer used.
- Every response except `/_next/static/*` is `no-store`, including errors and the API; unknown
  paths are real `404`s. Only the exact lower-case `/api/` reaches the API: other spellings
  (`/API/…`, `/%61pi/…`) get `404` at the proxy, and the API itself also routes exact paths only.
- HSTS is sent on HTTPS requests only, by the generated snippet (`HSTS_PUBLIC`); nothing to add.
- Check a build with real Caddy: `pnpm --filter @ruvee/api test:caddy` (README).

## 8. Rehearsal (do this before you need it)

Rehearse with synthetic data on a separate machine or database server, never on the real one:

1. Set up a throwaway installation with a synthetic account, two devices and a few items.
2. Make a key pair (§2) and a backup (§3); record the digest.
3. On device A, add an item, then stop the server and add another (it stays pending).
4. Restore (§4) into a new database, with the identity and the digest; review (§5).
5. Reopen from A with the code and the old password; try a wrong password and a replaced code
   first. Set the new password and kit.
6. Check: A shows the restore explanation, keeps all items read-only, exports a verified copy
   that opens on a clean browser, and is erased only after you type the confirmation; B, which
   was in step, syncs with the new password; the old password and kit are refused.
7. Restore the same backup again into another database and reopen it with the Recovery Kit path
   from a fresh browser.
8. Try the failures in §6 on copies of the set (wrong identity, a changed byte, a wrong digest).
9. Drop the rehearsal databases and delete the rehearsal identity.

The automated version of this rehearsal is `pnpm --filter @ruvee/web test:restore` (README).
