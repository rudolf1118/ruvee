import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { INSTANCE_LOCK_KEY } from '../database/instance-lock.service.js';
import { REOPEN_CODES_TABLE } from '../reopen/reopen-codes.js';
import { LOCKS_TABLE } from './restore-control.js';

/**
 * The operator's view of the accounts on this server (authentication.md §3), run on the host as
 * the operator role. It can turn an account off and on again; it can never open one, read a
 * vault, or set a password.
 */

export class AccountError extends Error {}

export interface AccountSummary {
  readonly username: string;
  readonly createdAt: string;
  readonly state: 'open' | 'waiting to be reopened' | 'off';
  readonly activeDevices: number;
  readonly lastSeenAt: string | null;
}

async function tableExists(c: pg.Client, table: string): Promise<boolean> {
  const { rows } = await c.query<{ t: string | null }>(`SELECT to_regclass($1)::text AS t`, [
    table,
  ]);
  return Boolean(rows[0]?.t);
}

/** Whether a running API holds this database's instance lock. */
export async function isServed(c: pg.Client): Promise<boolean> {
  const { rows } = await c.query<{ ok: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM pg_locks
       WHERE locktype = 'advisory' AND granted
         AND database = (SELECT oid FROM pg_database WHERE datname = current_database())
         AND ((classid::bigint << 32) | objid::bigint) = $1::bigint) AS ok`,
    [INSTANCE_LOCK_KEY],
  );
  return rows[0]?.ok === true;
}

export async function listAccounts(c: pg.Client): Promise<AccountSummary[]> {
  const locks = await tableExists(c, LOCKS_TABLE);
  const { rows } = await c.query<{
    username: string;
    created_at: Date;
    disabled: boolean;
    locked: boolean;
    active: string;
    last_seen_at: Date | null;
  }>(
    `SELECT a.username_normalized AS username, a.created_at, a.disabled_at IS NOT NULL AS disabled,
            ${
              locks
                ? `EXISTS (SELECT 1 FROM ${LOCKS_TABLE} l
                           WHERE l.account_id = a.id AND l.unlocked_at IS NULL)`
                : 'false'
            } AS locked,
            count(d.id) FILTER (WHERE d.status = 'active') AS active,
            max(d.last_seen_at) AS last_seen_at
     FROM accounts a LEFT JOIN devices d ON d.account_id = a.id
     GROUP BY a.id ORDER BY a.username_normalized`,
  );
  return rows.map((r) => ({
    username: r.username,
    createdAt: r.created_at.toISOString(),
    state: r.disabled ? 'off' : r.locked ? 'waiting to be reopened' : 'open',
    activeDevices: Number(r.active),
    lastSeenAt: r.last_seen_at?.toISOString() ?? null,
  }));
}

/**
 * Turns an account off or on, in one transaction. Either way every session, pairing, reload
 * ticket and unused reopening code of the account ends: off, so nothing keeps working; on, so
 * nothing from before comes back. The vault and the devices are kept: turned on again, the owner
 * logs in as before. A copy of the vault already on a device stays there and can still be opened
 * on it with the master password; the server cannot take it back.
 */
export async function setAccountDisabled(
  c: pg.Client,
  username: string,
  disabled: boolean,
): Promise<void> {
  await c.query('BEGIN');
  try {
    const { rows } = await c.query<{ id: string }>(
      `UPDATE accounts SET disabled_at = CASE WHEN $2 THEN now() END
       WHERE username_normalized = $1 AND (disabled_at IS NULL) = $2 RETURNING id`,
      [username, disabled],
    );
    const id = rows[0]?.id;
    if (!id) {
      const known = await c.query('SELECT 1 FROM accounts WHERE username_normalized = $1', [
        username,
      ]);
      throw new AccountError(
        known.rowCount === 1
          ? `that account is already ${disabled ? 'off' : 'on'}`
          : 'no account has that username (ruvee-admin accounts lists them)',
      );
    }
    if (await tableExists(c, REOPEN_CODES_TABLE))
      await c.query(
        `UPDATE ${REOPEN_CODES_TABLE} SET revoked_at = now()
         WHERE account_id = $1 AND revoked_at IS NULL`,
        [id],
      );
    await c.query(
      `UPDATE sessions SET revoked_at = now(), revoke_reason = 'user'
       WHERE account_id = $1 AND revoked_at IS NULL`,
      [id],
    );
    for (const table of ['pairings', 'reload_tickets', 'login_states'])
      await c.query(`DELETE FROM ${table} WHERE account_id = $1`, [id]);
    await c.query(
      `INSERT INTO security_events (id, account_id, type, details, created_at)
       VALUES ($1, $2, $3, '{}', now())`,
      [randomUUID(), id, disabled ? 'account_disabled' : 'account_enabled'],
    );
    await c.query('COMMIT');
  } catch (error) {
    await c.query('ROLLBACK');
    throw error;
  }
}
