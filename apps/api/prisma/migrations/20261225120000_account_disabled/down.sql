-- Rolling back forgets which accounts were turned off: their owners can log in again.
-- PostgreSQL cannot drop enum values; rebuild the type without them on a disposable database.
DELETE FROM "security_events" WHERE "type"::text IN ('account_disabled', 'account_enabled');
ALTER TYPE "security_event_type" RENAME TO "security_event_type_old";
CREATE TYPE "security_event_type" AS ENUM ('login_succeeded', 'login_failed', 'session_revoked', 'refresh_reuse', 'password_changed', 'recovery_started', 'recovery_failed', 'recovery_completed', 'recovery_key_rotated', 'secret_key_rotated', 'device_pairing_requested', 'device_enrolled', 'device_revoked', 'pairing_mac_failed', 'vault_reset', 'bootstrap_used', 'bootstrap_failed', 'integrity_warning_reported', 'server_restored', 'restore_review_completed', 'reopen_code_issued', 'reopen_started', 'reopen_failed', 'restore_reopened', 'device_proof_failed');
ALTER TABLE "security_events" ALTER COLUMN "type" TYPE "security_event_type" USING "type"::text::"security_event_type";
DROP TYPE "security_event_type_old";
ALTER TABLE "accounts" DROP COLUMN "disabled_at";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261225120000_account_disabled';
