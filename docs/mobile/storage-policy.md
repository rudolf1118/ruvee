# Mobile storage and lifecycle policy

Status: **development build, not reviewed** (D-19). Android only; iOS is designed below but not
built or run. Synthetic data only.

This applies [device-enrollment.md §5](../security/device-enrollment.md#5-where-sk-is-stored-on-each-platform),
[sync-protocol.md §12 and §Memory and lock](../architecture/sync-protocol.md#12-local-storage) and
[authentication.md §5](../security/authentication.md) to the React Native app in `apps/mobile/app`.
Nothing here changes a key, a format or a protocol.

## 1. What is stored where

| Data                                                                                       | Where                                                                                    | Protection at rest                                                                                                                                              |
| ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SK` (Secret Key)                                                                          | Secure store item `sk.<random>` (`src/platform/secure-store.ts`)                         | Android: AES-256-GCM key generated in AndroidKeyStore (StrongBox tried first), non-exportable; only ciphertext is written, to the app's private DataStore file. |
| Refresh token (rotating, 30 days idle)                                                     | Secure store item `refresh-token`                                                        | As `SK`. It decrypts nothing (INV-06).                                                                                                                          |
| Access token (10 minutes)                                                                  | Process memory only                                                                      | Gone with the process; a restart refreshes it.                                                                                                                  |
| Device record: ids, username, KDF profile and salt, password wrap of `AK`, keyset envelope | SQLite `ruvee-device.sqlite`, table `kv`, store `device` (`src/storage/device-store.ts`) | The wrap and keyset are AEAD envelopes (`AK` under the password and `SK`); ids and username are not secret (same as the web's IndexedDB).                       |
| Item records, manifest, `LOCAL_RECORD` envelopes (checkpoint, pending queue, conflicts)    | SQLite, stores `records`, `meta`, `local`, `imports`                                     | Exactly the envelopes the web stores; never plaintext (INV-16).                                                                                                 |
| Server address                                                                             | SQLite, store `settings`                                                                 | Not secret.                                                                                                                                                     |
| App preferences: theme, idle-lock minutes, whether biometric unlock was offered            | SQLite, store `settings`                                                                 | Not secret.                                                                                                                                                     |
| Master password for biometric unlock (only when the user turned it on)                     | App-private SharedPreferences `ruvee.biometric`: IV and ciphertext only                  | AES-256-GCM key `ruvee.biometric.v1` in AndroidKeyStore that needs a strong biometric for every use; see §6.                                                    |
| Recovery session token (SC-8, 15 minutes, during a recovery only)                          | Process memory, in the transport (`src/platform/transport.ts`)                           | Sent only to `/recovery/*`; dropped when the recovery completes or the process ends.                                                                            |
| `AK`, `VK`, `K_local`, `DSK`, item keys, decrypted items, the search filter                | Process memory, inside the engine (`packages/vault`), only while unlocked                | Zeroed on lock (`wipeMemory`, INV-15); never written anywhere.                                                                                                  |

- **No other persistent storage** is used: no AsyncStorage, no MMKV, no files of our own. The
  generator's options and output live in memory only.
- **Clipboard:** a copied username, password, note, pairing code or Recovery Key is marked
  sensitive (Android 13+ hides it from the clipboard preview and keyboard suggestions) and cleared
  after 30 seconds by native code (`ClipboardModule.kt`), which keeps running when the vault locks.
  The clear checks that the clip is still Ruvee's where Android lets a background app see it; on
  Android 10+ in the background it cannot, and then clears without the check. Logout, erase and
  revocation clear at once.
- **SQLite** runs with `secure_delete = ON` and WAL; after a revocation wipe the WAL is
  checkpointed and truncated so no earlier page version remains. The database file is not
  encrypted again as a whole: everything confidential in it is already an authenticated envelope.
- **Backups and device transfer:** `allowBackup="false"`, `fullBackupContent="false"` and
  `dataExtractionRules` excluding every domain from cloud backup and from device-to-device transfer
  (Android 12+ ignores `allowBackup` for transfer). A restored or migrated phone therefore has no
  `SK` and must be enrolled again, as device-enrollment.md §5 requires.
- **Keystore is not assumed to be hardware.** The app records what Android reports for its key
  (`KeyInfo.isInsideSecureHardware`, through react-native-keychain's `getSecurityLevel`); the
  Stage 1 runner prints it. An emulator's Keystore is software. Nothing in Ruvee's claims depends on
  hardware backing: `SK` alone decrypts nothing (INV-17); it is defence in depth against copying the
  app's files.
- **Strings cannot be zeroed in JavaScript.** `SK` and the refresh token pass through the JS heap as
  base64 strings while they are read or written; passwords typed into the UI are JS strings. This is
  the same class of exposure as the web, where `SK` is read from IndexedDB into the worker.

### iOS (designed, not built or run here)

`react-native-keychain` with `ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY` gives the Keychain class
device-enrollment.md §5 names (`kSecAttrAccessibleWhenUnlockedThisDeviceOnly`); the SQLite file
needs `NSFileProtectionComplete` and exclusion from iCloud backup (`isExcludedFromBackup`). Neither
is implemented or tested: there is no Xcode on the development machine.

## 2. Lock and lifecycle

| Event                                     | What happens                                                                                                                       |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| User taps **Lock**                        | `engine.wipeMemory()`: every key buffer zeroed, decrypted items dropped (INV-15). The UI drops its item list.                      |
| App goes to the background (`background`) | Locks at once. During pairing it also drops the pairing (the password kept for it goes with the lock).                             |
| `inactive` (system dialog, app switcher)  | The vault is covered by an opaque view; not locked.                                                                                |
| The export's system file dialog           | The one exception to locking in the background, for at most 2 minutes after the user chose to export; the vault is covered.        |
| 15 minutes without a touch (D-10)         | Locks. The user can shorten it to 5 or 1 minute in Settings, never lengthen it.                                                    |
| The autofill screen closes                | The app is in the background again: locks.                                                                                         |
| Process killed (by the OS or the user)    | Every key was only in memory; the next start is locked. The refresh token survives, so unlocking does not need a new OPAQUE login. |
| Session ends (`ended: session_expired`)   | Locks; unlocking signs in again (OPAQUE with the device proof).                                                                    |
| Device revoked (`ended: device_revoked`)  | The engine wipes the store (SQLite rows, `SK` items); the app forgets the tokens and shows "This device was removed".              |
| Logout                                    | Ends the server session, forgets the tokens, locks. The encrypted local copy stays (as the web).                                   |
| Release builds                            | `FLAG_SECURE`: no screenshots, recordings or recent-apps thumbnail. Debug builds allow them so tests can capture the screen.       |

**Biometric unlock is not built** (D-11 is open and device-enrollment.md §5 places it outside V1).
When it is, it must wrap `AK` under a separate user-authentication-bound Keystore key and never
bypass the master-password derivation for anything else; it must not store `AK` or a password
in a form that unlocks without the OS check.

## 3. Network

- Release and every non-debug build: HTTPS only, system CAs only (no user CAs), no cleartext
  (`res/xml/network_security_config.xml`). TLS verification is never disabled.
- Debug builds only (`src/debug/res/xml/network_security_config.xml`): cleartext to `127.0.0.1`,
  `localhost` and `10.0.2.2` (the emulator's alias for the host loopback), for Metro and the local
  test server. The server-address screen accepts `http://` only for `127.0.0.1` or `localhost` and
  only when `__DEV__`.
- Requests use bearer tokens with `credentials: 'omit'`; `Origin` is set to the configured server
  origin on requests to that server's API (shared-change request SC-3).

## 4. Other apps that can read the screen

- **Ruvee's own fields:** the editor's item fields are `importantForAutofill="no"`, so no autofill
  service (Ruvee's, Google's or another password manager's) is offered an item's username or
  password, and Ruvee's service never fills Ruvee's own screens. The sign-in and unlock fields keep
  the platform default.
- **Ruvee as the autofill service** (§7) gives another app only the one login the user picks.
- **Accessibility services** can read any text on screen, including a password after "Reveal". This
  is how the Android platform works and how the E2E driver reads the screen; Ruvee cannot prevent
  it for a service the user enabled. Passwords are shown only on request and hidden again on lock.
- **Screenshots and the recent-apps thumbnail:** blocked in release builds (`FLAG_SECURE`); while
  `inactive`, the vault is covered.

## 5. Logging

The app logs no secrets: no password, key, token, Recovery Key, pairing code or item content is
passed to `console.*`. React Native's debug builds log each root's launch options, so the autofill
screen gets the values it is to save from the activity on request, never as launch options. The development compatibility runner logs only check ids, timings and error
names. The E2E suite scans every logcat buffer, every file in the app's data directory and the
server's output for the synthetic secrets it uses (`apps/mobile/e2e/tests/mobile-vault.test.ts`);
it excludes only the test instrumentation's own lines, identified by its Android UID.

## 6. Biometric unlock

Owner decision 2026-10-28: built now, ahead of D-11. It changes how the master password reaches
the engine, not what protects the vault.

- **What is stored:** the master password, encrypted with AES-256-GCM under a Keystore key
  (`BiometricModule.kt`) that is created with `setUserAuthenticationRequired(true)`,
  `setUserAuthenticationParameters(0, AUTH_BIOMETRIC_STRONG)` (every use needs a strong biometric
  through the prompt's `CryptoObject`; no time window; the device PIN does not stand in),
  `setInvalidatedByBiometricEnrollment(true)` (a new fingerprint or face destroys the key),
  `setUnlockedDeviceRequired(true)`, and StrongBox when the device has it. The screen shows where
  the key actually lives (StrongBox, TEE or software, from `KeyInfo`).
- **Unlock:** the prompt opens the key, the password comes out, and the engine unlocks with it
  exactly as if it was typed: Argon2id, `SK`, the `AK` wrap. If it no longer opens the vault (the
  password was changed on another device), biometric unlock turns itself off.
- **On and off:** offered once after a password unlock, or turned on in Settings after the engine
  checks the password. A password changed on this phone is protected again (one more biometric
  check); recovery, logout, erase and revocation turn it off and delete key and ciphertext.
- **Why not react-native-keychain's biometric storage:** its key accepts the device PIN instead of
  a biometric, stays usable for 5 seconds after any check, and survives a new fingerprint.
- **Trade-off, for review:** what is protected is the master password, not a derived key, because
  the shared engine unlocks only from a password. Someone who could use the key (a strong
  biometric match on an unlocked device) gets the password itself, which also logs in to the
  server. Storing a derived unlock key instead needs an engine method that unlocks from it; that is
  proposed as SC-9 in shared-change-requests.md. Not verified on hardware: the emulator's
  fingerprint is simulated and its Keystore is software.

## 7. Autofill

`RuveeAutofillService` answers every fill request with one entry, "Unlock Ruvee to fill"; it holds
no key and reads nothing from the vault. Choosing it opens `AutofillActivity`, a second React root
in the app's process that shares the vault controller: the user unlocks (password or fingerprint),
picks a login, and only that login's username and password go back to the requesting app as a
`Dataset`. When the screen closes the app is in the background and the vault locks, as always.

- **Matching.** A page in a known browser (Chrome, Firefox, Edge, Brave, Samsung Internet, …)
  matches logins whose saved website has the page's host or a parent of it. Any other app matches
  only logins linked to its package (`androidapp://<package>`): an app can put any web domain in
  its own screen structure, so a lookalike app is never offered a bank's password because it claims
  the bank's address. Filling a login that does not match asks first and can link the app to it.
- **Saving.** Android offers "Save to Ruvee" after a login form is submitted; the values stay in the
  activity's intent and the screen asks for them (never through the logged launch options); the
  user unlocks and saves a new login or updates the matching one.
- **Not covered:** inline keyboard suggestions, Digital Asset Links verification of apps, and
  Chrome's own setting ("Autofill using another service") must be turned on by the user. Tested on
  the emulator against a debug-only form (`AutofillTestActivity`, absent from release builds).
