-- Several accounts on one server (authentication.md §3): the operator can turn an account off
-- (`ruvee-admin account-disable`) without deleting it. The column is part of a backup, so an
-- account that was off in the snapshot is off after a restore. The API only reads it.
ALTER TABLE "accounts" ADD COLUMN "disabled_at" TIMESTAMPTZ(3);
ALTER TYPE "security_event_type" ADD VALUE 'account_disabled' AFTER 'device_proof_failed';
ALTER TYPE "security_event_type" ADD VALUE 'account_enabled' AFTER 'account_disabled';
