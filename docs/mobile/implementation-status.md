# Mobile implementation status

Updated 2026-10-28. **Development build, synthetic data only, not reviewed.** D-19 (independent
review) is open and is **not** complete; nothing here makes Ruvee ready for real data.

## 1. Where the work is

| Item          | Value                                                                                                                                                                                                                           |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Branch        | `mobile/vault-app` (local only; nothing pushed, merged, published or deployed)                                                                                                                                                  |
| Worktree      | `../ruvee-mobile` next to the main checkout                                                                                                                                                                                     |
| Base commit   | `e99d62bef393d114f11e4e44465cd7f826bcebdf` (`vault/web-vault`, "docs(review): name the F-4 commit's actual parent", 2026-10-28 13:45 +0400), which includes F-1 to F-4, remediation batch 2 and the F-4 mobile handoff          |
| History       | Rebased 2026-10-28 from `3b67a30` (`e0a8586` before the history rewrite) to `bdf5ba5`, then to `e99d62b`; no conflicts either time                                                                                              |
| Parallel work | The security-review session continues on `vault/web-vault` in the main checkout. None of its later or uncommitted work is on this branch. **Tests here validate the base commit plus this branch, not later security changes.** |

Commits on the branch, in order (local only):

| Commit    | What                                                                                                            |
| --------- | --------------------------------------------------------------------------------------------------------------- |
| `f66b293` | SC-1: `ios` and `android` as login and pairing platforms (contracts, API type, engine type)                     |
| `bb3766d` | SC-6: root `.prettierignore` entries for mobile lockfiles and build output                                      |
| `18b7431` | The native OPAQUE binding (`apps/mobile/app/native/opaque`) and its host interop test                           |
| `5f5b27f` | The first React Native app: adapters, Stage 1 runner, storage, lifecycle, screens                               |
| `dc5e9ba` | The first end-to-end suite (`apps/mobile/e2e`)                                                                  |
| `00be282` | `docs/mobile`                                                                                                   |
| `849b4e1` | App icons and a dark theme                                                                                      |
| `2359053` | F-2 on mobile: the SQLite store's claim, typed against the web store's public surface                           |
| `18366d0` | Native sensitive clipboard and file dialog, brand fonts, react-native-svg and safe-area-context                 |
| `25ee8cc` | The redesigned app: design kit, navigator, vault, generator, settings and account screens, one vault controller |
| `4757ef4` | The demo script; the E2E suite opens the add sheet                                                              |
| `b640b55` | Biometric unlock and the Android autofill service                                                               |
| `1e0b5b5` | SC-8: account setup and recovery on the mobile apps, with bearer tokens (contracts, API, engine transport)      |
| `3c968ef` | Creating an account and recovering on the phone                                                                 |
| (this)    | The feature E2E suite and `docs/mobile`                                                                         |

## 2. What exists, by evidence level

Levels: **Implemented** (code exists) · **Emulator** (tested on the Android Emulator) · **Hardware**
(tested on a physical phone) · **Unverified**.

| Area                                                                         | Level                                                                     | Notes                                                                                                                    |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Argon2id, XChaCha20-Poly1305, BLAKE2b, `crypto_kdf`, Ed25519, X25519, CSPRNG | Emulator                                                                  | Native libsodium + noble ([native-compatibility.md](native-compatibility.md))                                            |
| Hermes WebAssembly (D-05 option 1)                                           | Emulator: **absent**                                                      | No `WebAssembly` global in Hermes 260318099.0.4 (RN 0.88)                                                                |
| OPAQUE through the native `opaque-ke` 4.0.1 binding (D-05 option 2)          | Emulator + host interop                                                   | Host: 13/13 against @serenity-kit/opaque 1.1.0; device: every login, setup and recovery in E2E                           |
| D-31 device proof                                                            | Emulator                                                                  | Login, pairing, setup and recovery completion against the real API                                                       |
| Welcome film (first screen until the phone has an account)                   | Emulator (light, dark, reduce motion; by hand)                            | The approved motion design (docs/mobile/design/welcome-film); Log in and Create an account go through the server address |
| Server address (HTTPS; loopback HTTP in debug only)                          | Emulator                                                                  |                                                                                                                          |
| Enrollment by pairing (phone joins)                                          | Emulator                                                                  | The web approves "a new Android device"                                                                                  |
| Account setup on the phone (SC-8)                                            | Emulator                                                                  | Setup token, Recovery Kit shown once and typed back                                                                      |
| Recovery with the Recovery Kit on the phone (SC-8)                           | Emulator                                                                  | From the lock screen (forgotten password); new password, mandatory new kit                                               |
| Unlock, lock, wrong password                                                 | Emulator                                                                  |                                                                                                                          |
| Logins and notes: list, search, filters, view, reveal, create, edit          | Emulator                                                                  | Several websites per login, tags, favorites                                                                              |
| Trash, restore, delete for good                                              | Emulator (trash, restore); purge: Implemented                             |                                                                                                                          |
| Password generator                                                           | Emulator                                                                  | Native `randombytes_uniform`; length 8 to 64, four character sets, look-alikes off                                       |
| Copy to clipboard (sensitive, cleared after 30 s)                            | Implemented                                                               | Native module; the clear was not asserted by a test                                                                      |
| Sync with the web, both directions                                           | Emulator                                                                  |                                                                                                                          |
| Offline edits, kept across a process restart                                 | Emulator                                                                  |                                                                                                                          |
| Conflicts (keep mine / theirs / both)                                        | Emulator (keep mine)                                                      |                                                                                                                          |
| Lifecycle: background lock, idle lock, process death, session end            | Emulator (background, process death, session end); idle lock: Implemented | Idle lock 1, 5 or 15 minutes                                                                                             |
| Password changed on another device with a pending edit                       | Emulator                                                                  |                                                                                                                          |
| Revocation                                                                   | Emulator                                                                  | Local copy erased at the next request                                                                                    |
| Biometric unlock                                                             | Emulator (virtual fingerprint)                                            | Per-use, biometric-only Keystore key; storage-policy.md §6. **Not on hardware**; the emulator's Keystore is software     |
| Android autofill service: fill and save                                      | Emulator (fill into a debug form); save: by hand on the emulator          | storage-policy.md §7. Not tested in Chrome or a real third-party app                                                     |
| Devices, sessions, adding a device from the phone, activity                  | Implemented                                                               | Screens over the engine's existing calls; not exercised by E2E                                                           |
| Master password change, new Recovery Kit, new Secret Key, export, erase      | Implemented                                                               | As above; export uses the system file dialog                                                                             |
| Theme (system, light, dark), large design kit                                | Emulator (by hand)                                                        | Web tokens, Hanken Grotesk and JetBrains Mono, SVG icons                                                                 |
| SQLite store (envelopes only), `SK` and refresh token in Keystore            | Emulator                                                                  | `secure_software` on the emulator: not hardware-backed                                                                   |
| Backup and device-transfer exclusion                                         | Implemented                                                               | Manifest and rules only                                                                                                  |
| `FLAG_SECURE`, no cleartext, system CAs only (release)                       | Implemented                                                               | No release build was run                                                                                                 |
| iOS (Keychain, Swift module for the OPAQUE binding, Credential Provider)     | **Unverified**                                                            | Template project renamed only; nothing built (no Xcode)                                                                  |
| Any physical device, biometric hardware, StrongBox/TEE                       | **Not tested**                                                            |                                                                                                                          |

## 3. Test results

All local, 2026-10-28, on branch `mobile/vault-app` at the commits in §1. Emulator: task-owned AVD
`ruvee-task-mobile` (Android 16, API 36.1 Google APIs image, arm64-v8a) on an Apple-silicon Mac,
with a screen-lock PIN and one virtual fingerprint enrolled for the biometric steps; debug build
with Metro. **Nothing was run on a phone, and nothing on iOS.**

| Check                                                                                        | Where                          | Result                                                                                                                                                 |
| -------------------------------------------------------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Stage 1 compatibility runner (`scripts/compat-run.sh`)                                       | Emulator                       | **37/39 pass**; the 2 failures are the expected evidence (no WebAssembly, so @serenity-kit/opaque cannot load). Native Argon2id 0.4 s on a loaded host |
| Keystore probe in the runner                                                                 | Emulator                       | Round trip and removal pass; Android reports **`secure_software`** (not hardware)                                                                      |
| OPAQUE interop with @serenity-kit/opaque 1.1.0 (`scripts/opaque-interop.mjs`)                | Host                           | **13/13** (binding source unchanged since its unit test passed)                                                                                        |
| E2E `tests/mobile-vault.test.ts` (12 steps, the web as the other device)                     | Emulator + real API + Chromium | **12/12** on the redesigned app; again 12/12 on 2026-10-29 with the welcome film as the first screen                                                   |
| E2E `tests/mobile-features.test.ts` (6 steps)                                                | Emulator + real API            | **6/6**: setup on the phone, items, biometric unlock, autofill, recovery on the phone, secret scan; again 6/6 on 2026-10-29 from the welcome screen    |
| App type-check (`npx tsc --noEmit`, with the shared sources it bundles); E2E type-check      | Host                           | Pass                                                                                                                                                   |
| Shared packages: contracts tests (42), API unit tests (102), vault tests (114, 1 skipped)    | Host                           | Pass                                                                                                                                                   |
| API integration: auth, recovery, tokens, F-6 and the new SC-8 spec (98 tests)                | Host + PostgreSQL 18           | Pass                                                                                                                                                   |
| API integration, every file                                                                  | Host + PostgreSQL 18           | Pass except the 7 backup and restore files (19 tests): they need `age` and `pg_dump` 18; this host has `pg_dump` 14.20 and no `age`                    |
| Type-check API, vault, web, extension; lint contracts, API, vault; Prettier on changed files | Host                           | Pass                                                                                                                                                   |
| Web Playwright suites, extension suite, release build                                        | —                              | **Not run**                                                                                                                                            |

E2E, feature suite, each step against the real API:

1. Setup on the phone (SC-8): server address, "Create an account", setup token, username and
   master password; the Recovery Kit is shown, a wrong key typed back is refused, the right one
   finishes; the vault opens empty and syncs.
2. Items: a login with a generated password, a website, favorite and the tag `work`; a secure
   note; the Favorites and tag filters; the note moved to the trash, found in Trash, restored.
3. Biometric unlock: a password unlock offers it; the virtual fingerprint turns it on; Lock; the
   fingerprint opens the vault again.
4. Autofill: Ruvee set as the autofill service; in a debug login form, "Unlock Ruvee to fill"; the
   fingerprint unlocks the autofill screen; the login is picked (the form is not its site, so Ruvee
   asks); the form's username field holds the login's username.
5. Recovery on the phone: from the lock screen, "Use your Recovery Kit"; a new master password; a
   new Recovery Kit typed back; the vault opens with both items; the new password unlocks it.
6. No master password, recovered password, note text or Recovery Key in any logcat buffer, any
   file of the app's data directory, or the server's output.

The web-device suite's steps are unchanged from the first slice (pairing, sync both ways, lock,
lifecycle, offline across a restart, conflict, a password changed on the web, the secret scan,
revocation); they run against the new screens.

Found and fixed during these runs: React Native's debug builds log a root's launch options, which
would have put the values to save from autofill into logcat (they are now read on request); the
compatibility runner's one-line summary outgrew logcat's line limit (one line per check now);
UiAutomator waits for an idle screen, which the pairing screen's looping pulse never gave (the
tests set a short idle timeout; the pulse stops under "reduce motion"). With the welcome film: its ciphertext
re-keying, as plain text, kept UiAutomator from ever seeing the screen idle (it is SVG text now);
and a closed sheet was unmounted only by its animation's end callback, which did not always
arrive, leaving an invisible window over the screen (a timer unmounts it now).

Not covered by any test: idle lock, logout, devices and sessions, adding a device from the phone,
activity, master password change and Recovery Kit rotation on the phone, Secret Key rotation,
export, erase, the clipboard clear, save from autofill (done by hand), Chrome, release builds,
backups, iOS, a physical phone.

## 4. Dependencies

Exact pins; provenance and audit status in [native-compatibility.md §4](native-compatibility.md#4-dependency-provenance).

| Where         | Dependencies                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app` runtime | react-native 0.88.0, react 19.3.0, react-native-libsodium 1.7.0, @noble/ciphers 2.4.0, @noble/hashes 2.4.0, react-native-keychain 10.0.0, @op-engineering/op-sqlite 19.0.1, react-native-svg 15.15.5, react-native-safe-area-context 5.10.1, zod 4.6.7, androidx.biometric 1.1.0 (already pulled in by react-native-keychain), @serenity-kit/opaque 1.1.0 and libsodium-wrappers-sumo 0.8.4 (compatibility runner only) |
| `app` native  | Rust: opaque-ke 4.0.1, argon2 0.5.3, sha2 0.10.9, rand_core 0.6.4, base64 0.22.1, zeroize 1.8.2, jni 0.21.1 (`Cargo.lock` committed)                                                                                                                                                                                                                                                                                    |
| `app` assets  | Hanken Grotesk and JetBrains Mono (SIL OFL 1.1, `assets/fonts/OFL.txt`), static weights made with fontTools 4.60.1 from the Google Fonts variable files                                                                                                                                                                                                                                                                 |
| `app` build   | @react-native/* 0.88.0, @react-native-community/cli 20.2.0, Babel 7.29, TypeScript 6.0.3, Gradle 9.4.1, NDK 27.1.12297006, CMake 3.22.1, Rust 1.99.1                                                                                                                                                                                                                                                                    |
| `e2e`         | appium 3.8.0, appium-uiautomator2-driver 8.7.0, webdriverio 10.0.2, playwright-core 1.64.1, pg 8.23.1                                                                                                                                                                                                                                                                                                                   |

## 5. Blockers and limits

- **iOS:** no Xcode on the development machine; nothing iOS was built. The UI code is shared, but
  the OPAQUE binding, the Keychain policy and a Credential Provider extension are Android-only.
- **No physical device:** every result is from the emulator, including biometrics (a virtual
  fingerprint) and the Keystore (software).
- **Biometric unlock stores the master password** behind the biometric key; a derived unlock key
  needs SC-9 and a D-11 decision.
- **Autofill** is tested against a debug form, not against Chrome or real third-party apps; there
  are no inline keyboard suggestions and no Digital Asset Links verification.
- **Release build** not exercised (`FLAG_SECURE`, no cleartext, bundled Hermes bytecode).
- **The OPAQUE binding, the mobile primitive composition, the biometric module, the autofill
  service and SC-8 are unreviewed** (D-19).
- **API backup and restore suites** were not run on this machine: they need `age` and a `pg_dump`
  matching PostgreSQL 18, neither present. They do not touch what SC-8 changed.

## 6. Shared-change requests

[shared-change-requests.md](shared-change-requests.md): SC-1, SC-6 and SC-8 committed and
owner-approved; SC-2 to SC-5 and SC-9 proposed; SC-7 the D-05 resolution.

## 7. Commands

[testing.md](testing.md).
