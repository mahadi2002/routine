import type { Page } from '@playwright/test';
import { decryptPush } from '../../src/sync/pushCrypto';
import { expect, test, unlockWhenAsked } from '../test';
import { addUser, install, newServer, type Server } from './staffMock';

/**
 * Phone notifications, against the stand-in server, with the browser's push service stubbed: the device registers,
 * schedules the week's reminders encrypted for itself, and the server only ever gets ciphertext.
 */
test.use({ autoProfile: false });

const NOW = new Date('2026-11-03T04:00:00Z');
const STUDENT = { email: 'test+push-student@routine.test', password: 'test only push student' };

/** A browser that can subscribe: Notification permission and a push subscription with real keys made in the page. */
async function stubPush(page: Page) {
  await page.addInitScript(() => {
    const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const w = window as unknown as Record<string, unknown>;
    let permission = 'default';
    w.Notification = { get permission() { return permission; }, requestPermission: async () => (permission = 'granted') };
    w.PushManager ??= function PushManager() {};
    const made = (async () => {
      const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
      const pub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
      const auth = crypto.getRandomValues(new Uint8Array(16));
      w.__pushDevice = { jwk: await crypto.subtle.exportKey('jwk', kp.privateKey), pub: b64(pub), auth: b64(auth) };
      return { endpoint: 'https://fcm.googleapis.com/fcm/send/TEST-DEVICE', toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/TEST-DEVICE', keys: { p256dh: b64(pub), auth: b64(auth) } }), unsubscribe: async () => true };
    })();
    let current: unknown = null;
    const pushManager = { getSubscription: async () => current, subscribe: async () => (current = await made) };
    const reg = { pushManager, addEventListener() {}, update: async () => {} };
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { ready: Promise.resolve(reg), getRegistration: async () => reg, register: async () => reg, addEventListener() {}, controller: null },
    });
  });
}

async function asStudent(page: Page, s: Server) {
  await stubPush(page);
  await unlockWhenAsked(page, STUDENT.password);
  await page.clock.setFixedTime(NOW);
  await install(page, s);
  await page.goto('/');
  await page.getByLabel('Email').fill(STUDENT.email);
  await page.getByLabel('Password', { exact: true }).fill(STUDENT.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByLabel('Full name').fill('Test Student');
  await page.getByLabel('Student ID').fill('999000320');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Programme', { exact: true }).selectOption('cse');
  await page.getByLabel('Which trimester are you in now?').fill('4');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Start my term' }).click();
  await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening)/, level: 1 })).toBeVisible();
}

test('turning on notifications schedules the week’s reminders encrypted for this device only; turning off removes them', async ({ page }) => {
  const s = newServer();
  addUser(s, STUDENT.email, STUDENT.password, undefined, false);
  await asStudent(page, s);
  await page.goto('/#/settings');
  const reminders = page.getByRole('region', { name: 'Reminders' });
  await reminders.getByRole('button', { name: 'Reminders' }).click();
  const control = reminders.getByRole('group', { name: 'Phone notifications' });
  await expect(control).toContainText('the রুটিন server can’t read them');
  await control.getByRole('button', { name: 'Turn on for this device' }).click();
  await expect(page.getByText('Notifications are on. Reminders follow the choices above.')).toBeVisible();
  expect([...s.pushSubs.values()].map((x) => x.endpoint)).toEqual(['https://fcm.googleapis.com/fcm/send/TEST-DEVICE']);

  // A moment later the week's reminders are scheduled: this week's official deadlines, at least.
  await expect.poll(() => [...s.pushScheduled.values()][0]?.length ?? 0, { timeout: 30_000 }).toBeGreaterThan(0);
  const items = [...s.pushScheduled.values()][0]!;
  for (const i of items) {
    expect(i.body).toMatch(/^[A-Za-z0-9_-]{100,}$/);
    expect(Buffer.from(i.body, 'base64url').toString('latin1')).not.toMatch(/Last day|deadline|installment/i);
  }
  // Only this device's own key opens them.
  const device = (await page.evaluate(() => (window as unknown as { __pushDevice: { jwk: JsonWebKey; pub: string; auth: string } }).__pushDevice))!;
  const keys: CryptoKeyPair = {
    privateKey: await crypto.subtle.importKey('jwk', device.jwk, { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']),
    publicKey: await crypto.subtle.importKey('raw', Buffer.from(device.pub, 'base64url'), { name: 'ECDH', namedCurve: 'P-256' }, true, []),
  };
  const notes = await Promise.all(items.map(async (i) => JSON.parse(new TextDecoder().decode(await decryptPush(Buffer.from(i.body, 'base64url'), keys, Buffer.from(device.auth, 'base64url')))) as { title: string; body: string; url: string }));
  expect(notes.find((n) => /Last day to apply for grade change/.test(n.title))).toMatchObject({ body: 'Tomorrow: Wed, 4 Nov', url: '#/today' });
  expect(items.every((i) => i.send_at >= NOW.toISOString())).toBe(true);

  await control.getByRole('button', { name: 'Turn off on this device' }).click();
  await expect(page.getByText('Notifications are off on this device.')).toBeVisible();
  expect(s.pushSubs.size).toBe(0);
  expect(s.pushScheduled.size).toBe(0);
});
