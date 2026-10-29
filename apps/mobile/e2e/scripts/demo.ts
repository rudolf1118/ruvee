// A demo to try the app by hand: a throwaway backend (the same stack as the E2E suite), a
// synthetic account with sample items made in the real web app, and the emulator's installed app
// connected and paired to it. Everything stays up until Ctrl+C, which drops the database.
//
//   RUVEE_E2E_ADMIN_DATABASE_URL=… node scripts/demo.ts
//
// Synthetic data only. The account's credentials go to the file in RUVEE_DEMO_CREDENTIALS
// (default: <tmpdir>/ruvee-mobile-demo.txt), never to the console.
//
// RUVEE_DEMO_EMPTY=1: no account at all; the file holds the setup token instead, to create the
// account on the phone ("Create an account" on the log-in screen).

import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { clearAppData, reverse, unreverse } from '../lib/adb.ts';
import { Phone, startAppium } from '../lib/mobile.ts';
import { startStack } from '../lib/stack.ts';
import { WebDevice } from '../lib/web.ts';

const SERIAL = process.env.RUVEE_E2E_SERIAL ?? 'emulator-5584';
const WEB_PORT = Number(process.env.RUVEE_DEMO_WEB_PORT ?? 3172);
const API_PORT = Number(process.env.RUVEE_DEMO_API_PORT ?? 4172);
const APPIUM_PORT = Number(process.env.RUVEE_DEMO_APPIUM_PORT ?? 4724);
const CREDENTIALS = process.env.RUVEE_DEMO_CREDENTIALS ?? join(tmpdir(), 'ruvee-mobile-demo.txt');

const USERNAME = 'demo';
const MASTER = `demo ${randomBytes(6).toString('hex')} lantern harbor`;
const fake = () => `demo-${randomBytes(8).toString('base64url')}`;

const LOGINS = [
  { title: 'GitHub', url: 'https://github.com', username: 'demo@example.com' },
  { title: 'Google', url: 'https://accounts.google.com', username: 'demo.ruvee@example.com' },
  { title: 'Amazon', url: 'https://www.amazon.com', username: 'demo@example.com' },
  { title: 'Bank of Example', url: 'https://bank.example', username: '0041 2290' },
  { title: 'Netflix', url: 'https://www.netflix.com', username: 'demo@example.com' },
  { title: 'Spotify', url: 'https://open.spotify.com', username: 'demo-listener' },
  { title: 'Wikipedia', url: 'https://en.wikipedia.org', username: 'DemoEditor' },
];
const NOTES = [
  { title: 'Home Wi-Fi', text: 'Network: Demo-Home-5G\nPassword: synthetic wifi 7f2a' },
  { title: 'Server recovery codes', text: 'synthetic-1111 synthetic-2222 synthetic-3333' },
];

const stack = await startStack({ webPort: WEB_PORT, apiPort: API_PORT });
let appium: { stop: () => Promise<void> } | undefined;
let stopping = false;
const stop = async () => {
  if (stopping) return;
  stopping = true;
  await appium?.stop().catch(() => undefined);
  unreverse(SERIAL, WEB_PORT);
  await stack.stop();
  console.log('demo stopped; its database was dropped');
  process.exit(0);
};
process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());

try {
  console.log(`backend up at ${stack.origin}`);
  if (process.env.RUVEE_DEMO_EMPTY === '1') {
    clearAppData(SERIAL);
    reverse(SERIAL, WEB_PORT, WEB_PORT);
    reverse(SERIAL, 8081, 8081);
    writeFileSync(
      CREDENTIALS,
      [
        'Ruvee mobile demo, empty server (synthetic, throwaway)',
        `Server:      ${stack.origin}`,
        `Setup token: ${stack.bootstrapToken}`,
        '',
      ].join('\n'),
      { mode: 0o600 },
    );
    console.log(`empty server; setup token in ${CREDENTIALS}`);
    console.log('Ctrl+C stops the demo and drops its database');
    await new Promise(() => undefined);
  }
  const web = await WebDevice.open(stack.origin);
  const recoveryKey = await web.createAccount({
    bootstrapToken: stack.bootstrapToken,
    username: USERNAME,
    password: MASTER,
  });
  for (const login of LOGINS) await web.addLogin({ ...login, password: fake() });
  for (const note of NOTES) await web.addNote(note);
  await web.waitSynced();
  console.log(`web: account and ${String(LOGINS.length + NOTES.length)} items`);

  clearAppData(SERIAL);
  reverse(SERIAL, WEB_PORT, WEB_PORT);
  reverse(SERIAL, 8081, 8081);
  appium = await startAppium(APPIUM_PORT);
  const phone = await Phone.connect({
    appiumPort: APPIUM_PORT,
    serial: SERIAL,
    artifacts: join(tmpdir(), 'ruvee-mobile-demo'),
  });
  await phone.tap('welcome-login', 60_000);
  await phone.type('server-url', stack.origin);
  await phone.tap('server-continue');
  await phone.type('signin-username', USERNAME);
  await phone.type('signin-password', MASTER);
  await phone.tap('signin-submit');
  await phone.waitFor('pair-code', 60_000);
  const code = await web.startPairing();
  await phone.type('pair-code', code);
  await phone.tap('pair-submit');
  await web.approvePairing('Android device');
  await phone.waitFor('item-count', 90_000);
  await phone.close();
  await appium.stop();
  appium = undefined;
  await web.close();

  writeFileSync(
    CREDENTIALS,
    [
      'Ruvee mobile demo (synthetic, throwaway)',
      `Server:          ${stack.origin}`,
      `Username:        ${USERNAME}`,
      `Master password: ${MASTER}`,
      `Recovery Key:    ${recoveryKey}`,
      '',
    ].join('\n'),
    { mode: 0o600 },
  );
  console.log(`phone paired and unlocked; credentials in ${CREDENTIALS}`);
  console.log('Ctrl+C stops the demo and drops its database');
} catch (error) {
  console.error('demo failed:', error);
  await stop();
}
