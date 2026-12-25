// The full app's own flows on the emulator against a real API: an account made on the phone
// (SC-8), items with the generator, favorites, tags and trash, biometric unlock with the
// emulator's virtual fingerprint, Android autofill into another screen, and recovery with the
// Recovery Kit on the phone. Synthetic data only; every secret is checked against the logs and
// the app's files at the end.

import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import {
  adb,
  APP_ID,
  appFiles,
  clearAppData,
  clearLog,
  contains,
  deviceLog,
  reverse,
  unreverse,
} from '../lib/adb.ts';
import { Phone, startAppium } from '../lib/mobile.ts';
import { startStack, type Stack } from '../lib/stack.ts';

const SERIAL = process.env.RUVEE_E2E_SERIAL ?? 'emulator-5584';
const WEB_PORT = Number(process.env.RUVEE_E2E_FEATURES_WEB_PORT ?? 3173);
const API_PORT = Number(process.env.RUVEE_E2E_FEATURES_API_PORT ?? 4173);
const APPIUM_PORT = Number(process.env.RUVEE_E2E_FEATURES_APPIUM_PORT ?? 4725);
const ARTIFACTS = process.env.RUVEE_E2E_ARTIFACTS ?? join(tmpdir(), 'ruvee-mobile-e2e-artifacts');

const USERNAME = 'synthetic-phone-owner';
const MASTER = 'synthetic phone harbor compass 64';
const RECOVERED = 'synthetic phone recovered compass 19';
const LOGIN_USER = 'phone-owner@mail.example';
const NOTE_TEXT = 'synthetic phone note body 3e7';
const AUTOFILL_SERVICE = `${APP_ID}/.autofill.RuveeAutofillService`;
const TEST_FORM = `${APP_ID}/.debug.AutofillTestActivity`;

let stack: Stack;
let phone: Phone;
let appium: { stop: () => Promise<void> };
const recoveryKeys: string[] = [];
let hasFingerprint = false;

function touchFingerprint() {
  adb(SERIAL, ['emu', 'finger', 'touch', '1']);
  adb(SERIAL, ['emu', 'finger', 'remove', '1']);
}

/** The system biometric prompt is up (it is drawn by System UI, not by the app). */
async function waitForBiometricPrompt(timeout = 30_000) {
  await phone.driver
    .$('android=new UiSelector().resourceId("com.android.systemui:id/biometric_icon")')
    .waitForDisplayed({ timeout, timeoutMsg: 'no biometric prompt' });
}

/** Closes the biometric prompt with its "Use password" button, if it is up. */
async function cancelBiometricPrompt(timeout = 20_000) {
  const button = phone.driver.$(
    'android=new UiSelector().resourceId("com.android.systemui:id/button_negative")',
  );
  try {
    await button.waitForDisplayed({ timeout });
  } catch {
    return;
  }
  await button.click();
}

/**
 * Filter chips sit in a horizontal row wider than the screen: scroll the chip into view, let the
 * fling settle, then find it again where it stopped and tap it.
 */
async function tapChip(testID: string) {
  await phone.driver
    .$(
      `android=new UiScrollable(new UiSelector().className("android.widget.HorizontalScrollView")).setAsHorizontalList().scrollIntoView(new UiSelector().resourceId("${testID}"))`,
    )
    .waitForExist({ timeout: 30_000 });
  await phone.driver.pause(800);
  await phone.tap(testID);
  await phone.driver.pause(300);
}

async function readKey(): Promise<string> {
  const text = (await phone.text('kit-key', 60_000)).replace(/\s+/g, '');
  assert.match(text, /^RK1-/);
  return text;
}

before(async () => {
  mkdirSync(ARTIFACTS, { recursive: true });
  stack = await startStack({ webPort: WEB_PORT, apiPort: API_PORT });
  clearAppData(SERIAL);
  clearLog(SERIAL);
  adb(SERIAL, ['shell', 'settings', 'delete', 'secure', 'autofill_service']);
  hasFingerprint = /hasEnrolled.*true|enrollments=\d*[1-9]|"count":\s*[1-9]/s.test(
    adb(SERIAL, ['shell', 'dumpsys', 'fingerprint']).toString('utf8'),
  );
  reverse(SERIAL, WEB_PORT, WEB_PORT);
  reverse(SERIAL, 8081, 8081);
  appium = await startAppium(APPIUM_PORT);
  phone = await Phone.connect({ appiumPort: APPIUM_PORT, serial: SERIAL, artifacts: ARTIFACTS });
});

after(async () => {
  adb(SERIAL, ['shell', 'settings', 'delete', 'secure', 'autofill_service']);
  await phone?.close();
  await appium?.stop();
  unreverse(SERIAL, WEB_PORT);
  await stack?.stop();
});

let broken: string | undefined;

async function step(name: string, run: () => Promise<void>, t: { skip: (m: string) => void }) {
  if (broken) {
    t.skip(`skipped: "${broken}" failed`);
    return;
  }
  try {
    await run();
  } catch (error) {
    broken = name;
    await phone.screenshot(`failed-features-${name}`).catch(() => undefined);
    throw error;
  }
}

test('the full app on the phone, against the real API', { timeout: 1_800_000 }, async (t) => {
  await t.test('setup on the phone (SC-8): setup token, Recovery Kit typed back', (st) =>
    step(
      'setup',
      async () => {
        // The welcome screen's "Create an account" goes through the server address.
        await phone.tap('welcome-create', 60_000);
        await phone.type('server-url', stack.origin);
        await phone.tap('server-continue');
        await phone.type('create-token', stack.bootstrapToken);
        await phone.type('create-username', USERNAME);
        await phone.type('create-password', MASTER);
        await phone.type('create-confirm', MASTER);
        await phone.tap('create-submit');
        const key = await readKey();
        recoveryKeys.push(key);
        await phone.tap('kit-saved');
        await phone.type('kit-typed', key.replace(/^RK1-/, 'RK1-X'));
        await phone.tap('kit-finish');
        await phone.waitFor('kit-error', 30_000);
        await phone.type('kit-typed', key);
        await phone.tap('kit-finish');
        assert.equal(await phone.text('item-count', 90_000), '0 items');
        await phone.waitUntilText('sync-status', (s) => s.startsWith('Synced'), 60_000);
      },
      st,
    ),
  );

  await t.test('items: generator, favorite, tags, filters, trash and restore', (st) =>
    step(
      'items',
      async () => {
        await phone.tap('vault-add');
        await phone.tap('add-login');
        await phone.type('edit-title', 'Phone Mail');
        await phone.type('edit-username', LOGIN_USER);
        await phone.tap('edit-generate');
        await phone.waitFor('generator-value');
        await phone.tap('generator-use');
        await phone.type('edit-url', 'https://mail.example');
        await phone.tap('edit-favorite');
        await phone.type('edit-tags', 'work');
        await phone.tap('edit-save');
        await phone.waitFor('detail-username', 60_000);
        assert.equal(await phone.text('detail-username'), LOGIN_USER);
        await phone.tap('item-back');
        await phone.tap('vault-add');
        await phone.tap('add-note');
        await phone.type('edit-title', 'Phone Note');
        await phone.type('edit-note-text', NOTE_TEXT);
        await phone.tap('edit-save');
        await phone.waitFor('detail-note', 60_000);
        await phone.tap('item-back');
        assert.equal(await phone.text('item-count'), '2 items');
        await tapChip('filter-favorites');
        assert.equal(await phone.text('item-count'), '1 item');
        await tapChip('filter-tag-work');
        assert.equal(await phone.text('item-count'), '1 item');
        await tapChip('filter-all');
        await phone.tap('item-Phone Note');
        await phone.tap('item-more');
        await phone.tap('item-trash');
        await phone.waitUntilText('item-count', (s) => s === '1 item', 30_000);
        await tapChip('filter-trash');
        assert.equal(await phone.text('item-count'), '1 item');
        await phone.tap('item-Phone Note');
        await phone.tap('item-restore');
        await phone.tap('item-back');
        await tapChip('filter-all');
        assert.equal(await phone.text('item-count'), '2 items');
        await phone.tap('vault-sync');
        await phone.waitUntilText('sync-status', (s) => s.startsWith('Synced'), 60_000);
      },
      st,
    ),
  );

  await t.test('biometric unlock with the virtual fingerprint', async (st) => {
    if (!hasFingerprint) {
      st.skip('no fingerprint enrolled on this emulator');
      return;
    }
    await step(
      'biometrics',
      async () => {
        await phone.tap('vault-lock');
        await phone.type('unlock-password', MASTER);
        await phone.tap('unlock-submit');
        await phone.tap('biometric-offer-accept', 60_000);
        await waitForBiometricPrompt();
        touchFingerprint();
        await phone.waitForText('Biometric unlock is on', 30_000);
        await phone.tap('vault-lock');
        await waitForBiometricPrompt();
        touchFingerprint();
        assert.equal(await phone.text('item-count', 60_000), '2 items');
      },
      st,
    );
  });

  await t.test('autofill: another screen gets the login picked in Ruvee', async (st) => {
    if (!hasFingerprint) {
      st.skip('needs the fingerprint to unlock without typing into the autofill screen');
      return;
    }
    await step(
      'autofill',
      async () => {
        adb(SERIAL, ['shell', 'settings', 'put', 'secure', 'autofill_service', AUTOFILL_SERVICE]);
        adb(SERIAL, ['shell', 'am', 'start', '-n', TEST_FORM]);
        const field = phone.driver.$(
          `android=new UiSelector().resourceId("${APP_ID}:id/test_username")`,
        );
        await field.waitForDisplayed({ timeout: 30_000 });
        await field.click();
        const entry = phone.driver.$('android=new UiSelector().text("Unlock Ruvee to fill")');
        await entry.waitForDisplayed({ timeout: 30_000 });
        await entry.click();
        await waitForBiometricPrompt(60_000);
        touchFingerprint();
        // The form is not a saved site of this login: Ruvee asks before filling it.
        await phone.tap('autofill-item-Phone Mail', 60_000);
        await phone.tap('autofill-confirm');
        await field.waitForDisplayed({ timeout: 30_000 });
        assert.equal(await field.getText(), LOGIN_USER);
        adb(SERIAL, ['shell', 'settings', 'delete', 'secure', 'autofill_service']);
        adb(SERIAL, ['shell', 'am', 'start', '-n', `${APP_ID}/.MainActivity`]);
      },
      st,
    );
  });

  await t.test('recovery on the phone: forgotten password, new password, new kit', (st) =>
    step(
      'recovery',
      async () => {
        if (await phone.isShown('vault-lock')) await phone.tap('vault-lock');
        // With biometric unlock on, the lock screen asks for the fingerprint first.
        if (hasFingerprint) await cancelBiometricPrompt();
        await phone.tap('unlock-recover', 60_000);
        await phone.type('recover-key', recoveryKeys[0] ?? '');
        await phone.tap('recover-submit');
        await phone.type('recover-password', RECOVERED);
        await phone.type('recover-confirm', RECOVERED);
        await phone.tap('recover-password-submit');
        const key = await readKey();
        recoveryKeys.push(key);
        assert.notEqual(key, recoveryKeys[0]);
        await phone.tap('kit-saved');
        await phone.type('kit-typed', key);
        await phone.tap('kit-finish');
        assert.equal(await phone.text('item-count', 90_000), '2 items');
        // The new password opens it; biometric unlock was turned off by the recovery.
        await phone.tap('vault-lock');
        await phone.type('unlock-password', RECOVERED);
        await phone.tap('unlock-submit');
        await phone.declineBiometricOffer();
        assert.equal(await phone.text('item-count', 60_000), '2 items');
      },
      st,
    ),
  );

  await t.test('no secret in the device log, the app files or the server logs', (st) =>
    step(
      'sentinels',
      async () => {
        const secrets = [MASTER, RECOVERED, NOTE_TEXT, ...recoveryKeys];
        const { text } = deviceLog(SERIAL);
        const log = Buffer.from(text, 'utf8');
        const files = appFiles(SERIAL);
        const server = Buffer.from(stack.logs(), 'utf8');
        for (const secret of secrets) {
          assert.equal(contains(log, secret), false, 'a secret is in the device log');
          assert.equal(contains(server, secret), false, 'a secret is in the server output');
          for (const [path, bytes] of files)
            assert.equal(contains(bytes, secret), false, `a secret is in ${path}`);
        }
      },
      st,
    ),
  );
});
