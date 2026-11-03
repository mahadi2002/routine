import type { SupabaseClient } from '@supabase/supabase-js';
import type { PushNote } from '../engine/pushPlan';
import { b64url, encryptPush, type PushKeys } from './pushCrypto';

/**
 * Phone notifications on this device: subscribe with the browser's push service, then keep the next week's reminders
 * scheduled on the server, each encrypted for this device only (see pushCrypto.ts). The subscription's keys stay on
 * the device; the server gets only the push address and ciphertext.
 */
export const VAPID_PUBLIC_KEY = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined) ?? '';
const LOCAL = 'routine-push';

interface Saved {
  /** push_subscriptions.id on the server. */
  id: string;
  userId: string;
  endpoint: string;
  keys: PushKeys;
}

export type PushSupport = 'ok' | 'no-key' | 'unsupported' | 'ios-install' | 'denied';

/** Whether this browser can get notifications from রুটিন, and if not, why. */
export function pushSupport(): PushSupport {
  if (!VAPID_PUBLIC_KEY) return 'no-key';
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const installed = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return ios && !installed ? 'ios-install' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return 'ok';
}

export function savedPush(userId: string | undefined): Saved | null {
  try {
    const s = JSON.parse(localStorage.getItem(LOCAL) ?? 'null') as Saved | null;
    return s && s.userId === userId ? s : null;
  } catch {
    return null;
  }
}
const save = (s: Saved | null) => {
  try {
    if (s) localStorage.setItem(LOCAL, JSON.stringify(s));
    else localStorage.removeItem(LOCAL);
  } catch {
    // Storage blocked: notifications stay on but this device won't remember it.
  }
};

const plain = (e: { message: string; code?: string }) => new Error(e.code === 'P0001' || e.code === 'P0002' || e.code === '42501' ? e.message : 'Couldn’t reach the server. Try again.');

/** Asks permission, subscribes this browser and registers it. */
export async function turnOnPush(c: SupabaseClient, userId: string): Promise<Saved> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error(permission === 'denied' ? 'Notifications are blocked for রুটিন. Allow them in your browser’s site settings, then try again.' : 'Notifications weren’t allowed.');
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64url.decode(VAPID_PUBLIC_KEY) as BufferSource }));
  const json = sub.toJSON() as unknown as { endpoint: string; keys: PushKeys };
  // Re-registering the same browser replaces its old row.
  await c.from('push_subscriptions').delete().eq('endpoint', json.endpoint);
  const { data, error } = await c.from('push_subscriptions').insert({ endpoint: json.endpoint }).select('id').single();
  if (error) {
    await sub.unsubscribe().catch(() => false);
    throw plain(error);
  }
  const saved = { id: (data as { id: string }).id, userId, endpoint: json.endpoint, keys: json.keys };
  save(saved);
  return saved;
}

/** Stops notifications on this device (the server's scheduled ones go with the subscription). */
export async function turnOffPush(c: SupabaseClient, userId: string): Promise<void> {
  const s = savedPush(userId);
  if (s) await c.from('push_subscriptions').delete().eq('id', s.id);
  const reg = await navigator.serviceWorker?.getRegistration();
  await (await reg?.pushManager.getSubscription())?.unsubscribe().catch(() => false);
  save(null);
}

/** Encrypts the notes for this device and replaces what's scheduled on the server. Returns how many were scheduled. */
export async function schedulePush(c: SupabaseClient, s: Saved, notes: readonly PushNote[]): Promise<number> {
  const items = await Promise.all(
    notes.map(async (n) => ({
      send_at: n.sendAt,
      ttl: n.ttl,
      urgency: 'normal',
      body: b64url.encode(await encryptPush(new TextEncoder().encode(JSON.stringify({ title: n.title, body: n.body, url: n.url, tag: n.tag })), s.keys)),
    })),
  );
  const { data, error } = await c.rpc('push_schedule', { subscription: s.id, items });
  if (error) {
    // The server no longer knows this device (turned off elsewhere, or too many failures): forget it here too.
    if (error.code === 'P0002') save(null);
    throw plain(error);
  }
  return data as number;
}
