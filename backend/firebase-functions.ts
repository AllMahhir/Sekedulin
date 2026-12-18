/**
 * Skedul.In — Backend Penjadwal Push Notification (Firebase Cloud Functions v2 + Firestore)
 *
 * Ekspor fungsi:
 *   1. syncReminders               -> HTTP Endpoint (POST /syncReminders atau rewrite /api/push/sync-reminders)
 *   2. dispatchScheduledReminders  -> Cloud Scheduler (berjalan setiap 1 menit)
 *
 * Pastikan di firebase.json Anda mengarahkan rewrite `/api/push/**` ke function `syncReminders`
 * jika di-hosting bersamaan pada Firebase Hosting, atau gunakan URL Cloud Functions langsung.
 */

import crypto from 'node:crypto';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { onRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';

if (getApps().length === 0) {
  initializeApp();
}

const db = getFirestore();
const messaging = getMessaging();
const COLLECTION = 'pushSubscriptions';

interface StoredReminder {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:mm
  priority: 'tinggi' | 'sedang' | 'rendah';
  repeat: 'sekali' | 'harian' | 'mingguan';
  note: string;
  done: boolean;
  notified: boolean;
  lastSentKey?: string | null;
}

interface SubscriptionDoc {
  token: string;
  timeZone: string;
  reminders: StoredReminder[];
  updatedAt: string;
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function getZonedDateTime(dateObj: Date, timeZone: string): { localDate: string; localTime: string } {
  let tz = timeZone || 'Asia/Jakarta';
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(dateObj);
  } catch {
    tz = 'Asia/Jakarta';
    parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(dateObj);
  }

  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const hour = map.hour === '24' ? '00' : map.hour;
  return {
    localDate: `${map.year}-${map.month}-${map.day}`,
    localTime: `${hour}:${map.minute}`,
  };
}

function addDaysToIsoDate(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + days));
  const yy = utc.getUTCFullYear();
  const mm = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(utc.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export const syncReminders = onRequest(
  { region: 'asia-southeast2', cors: true },
  async (req, res) => {
    if (req.method === 'DELETE' || req.path.endsWith('/unsubscribe')) {
      const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
      if (!token) {
        res.status(400).json({ ok: false, error: 'Token FCM wajib diisi.' });
        return;
      }
      await db.collection(COLLECTION).doc(hashToken(token)).delete();
      res.status(200).json({ ok: true });
      return;
    }

    if (req.method !== 'POST') {
      res.status(405).json({ ok: false, error: 'Gunakan metode POST atau DELETE.' });
      return;
    }

    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    if (!token) {
      res.status(400).json({ ok: false, error: 'Token FCM wajib diisi.' });
      return;
    }

    const timeZone =
      typeof req.body?.timeZone === 'string' && req.body.timeZone.trim()
        ? req.body.timeZone.trim()
        : 'Asia/Jakarta';
    const incoming = Array.isArray(req.body?.reminders) ? req.body.reminders : [];

    const docRef = db.collection(COLLECTION).doc(hashToken(token));
    const snap = await docRef.get();
    const existing = snap.exists ? (snap.data() as SubscriptionDoc) : null;
    const prevMap = new Map((existing?.reminders || []).map((r) => [r.id, r]));

    const normalizedReminders: StoredReminder[] = incoming
      .filter((r: any) => r && r.id && r.title && r.date && r.time && !r.done)
      .map((r: any) => {
        const prev = prevMap.get(String(r.id));
        return {
          id: String(r.id),
          title: String(r.title).slice(0, 160),
          date: String(r.date),
          time: String(r.time),
          priority: ['tinggi', 'sedang', 'rendah'].includes(r.priority) ? r.priority : 'sedang',
          repeat: ['sekali', 'harian', 'mingguan'].includes(r.repeat) ? r.repeat : 'sekali',
          note: typeof r.note === 'string' ? r.note.slice(0, 300) : '',
          done: Boolean(r.done),
          notified: Boolean(r.notified),
          lastSentKey: prev?.lastSentKey || null,
        };
      });

    await docRef.set(
      {
        token,
        timeZone,
        reminders: normalizedReminders,
        updatedAt: new Date().toISOString(),
        serverTimestamp: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    res.status(200).json({ ok: true, count: normalizedReminders.length, timeZone });
  }
);

export const dispatchScheduledReminders = onSchedule(
  {
    schedule: 'every 1 minutes',
    timeZone: 'Asia/Jakarta',
    region: 'asia-southeast2',
  },
  async () => {
    const now = new Date();
    const snapshot = await db.collection(COLLECTION).get();
    if (snapshot.empty) return;

    for (const docSnap of snapshot.docs) {
      const sub = docSnap.data() as SubscriptionDoc;
      if (!sub?.token || !Array.isArray(sub.reminders) || sub.reminders.length === 0) {
        continue;
      }

      const { localDate, localTime } = getZonedDateTime(now, sub.timeZone);
      const currentKey = `${localDate}T${localTime}`;
      let mutated = false;
      let tokenInvalid = false;

      for (const rem of sub.reminders) {
        if (rem.done || rem.lastSentKey === currentKey) continue;
        if (rem.date !== localDate || rem.time !== localTime) continue;

        const priorityLabel =
          rem.priority === 'tinggi'
            ? 'Prioritas Tinggi'
            : rem.priority === 'rendah'
            ? 'Prioritas Rendah'
            : 'Prioritas Sedang';
        const title = `Pengingat Tugas: ${rem.title}`;
        const body = rem.note
          ? `${rem.time} · ${rem.note} (${priorityLabel})`
          : `Jadwal pukul ${rem.time} · ${priorityLabel}`;
        const targetUrl = `/?tab=pengingat&reminder=${encodeURIComponent(rem.id)}`;

        try {
          await messaging.send({
            token: sub.token,
            notification: {
              title,
              body,
            },
            data: {
              title,
              body,
              reminderId: rem.id,
              priority: rem.priority,
              url: targetUrl,
            },
            webpush: {
              headers: {
                Urgency: 'high',
                TTL: '86400',
              },
              notification: {
                title,
                body,
                icon: '/pwa-192x192.png',
                badge: '/pwa-192x192.png',
                tag: `skedulin-rem-${rem.id}`,
                renotify: true,
                requireInteraction: true,
              },
              fcmOptions: {
                link: targetUrl,
              },
            },
          });

          rem.lastSentKey = currentKey;
          rem.notified = true;
          if (rem.repeat === 'harian') {
            rem.date = addDaysToIsoDate(rem.date, 1);
          } else if (rem.repeat === 'mingguan') {
            rem.date = addDaysToIsoDate(rem.date, 7);
          }
          mutated = true;
        } catch (err: any) {
          const code = err?.errorInfo?.code || err?.code || '';
          if (
            code === 'messaging/registration-token-not-registered' ||
            code === 'messaging/invalid-registration-token'
          ) {
            tokenInvalid = true;
            break;
          }
        }
      }

      if (tokenInvalid) {
        await docSnap.ref.delete();
      } else if (mutated) {
        await docSnap.ref.update({
          reminders: sub.reminders,
          updatedAt: new Date().toISOString(),
        });
      }
    }
  }
);
