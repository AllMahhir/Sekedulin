/**
 * Skedul.In — Backend Penjadwal Push Notification (Cloudflare Workers + KV + Cron Trigger)
 *
 * Endpoints:
 *   GET    /health                    -> Cek status worker
 *   POST   /api/push/sync-reminders   -> Simpan / perbarui token FCM + daftar pengingat & jadwal aktif
 *   POST   /api/push/subscribe        -> Alias untuk sinkronisasi token, pengingat & jadwal
 *   DELETE /api/push/unsubscribe      -> Hapus token FCM dari penyimpanan
 *
 * Cron Trigger (* * * * *):
 *   Berjalan setiap 1 menit, memeriksa pengingat tugas & jadwal (pelajaran/istirahat) yang
 *   tanggal/hari & jam lokalnya cocok, lalu mengirim Web Push melalui FCM HTTP v1 API
 *   (tetap tampil saat browser ditutup / layar terkunci).
 *
 * Environment Variables / Secrets yang dibutuhkan di Cloudflare Workers:
 *   - SKEDULIN_KV          (Workers KV Namespace binding)
 *   - FIREBASE_PROJECT_ID  (Project ID Firebase Anda)
 *   - FIREBASE_CLIENT_EMAIL (client_email dari Firebase Service Account JSON)
 *   - FIREBASE_PRIVATE_KEY (private_key dari Firebase Service Account JSON)
 *   - ALLOWED_ORIGIN       (Opsional, mis. "https://skedulin.vercel.app" atau "*")
 */

const KV_PREFIX = 'sub:';
const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';

function corsHeaders(env, request) {
  const origin = request?.headers?.get('Origin') || '*';
  const allowed = env.ALLOWED_ORIGIN && env.ALLOWED_ORIGIN !== '*' ? env.ALLOWED_ORIGIN : origin;
  return {
    'Access-Control-Allow-Origin': allowed || '*',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
  };
}

function jsonResponse(data, status = 200, env = {}, request = null) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders(env, request),
    },
  });
}

async function sha256Hex(input) {
  const bytes = new TextEncoder().encode(input);
  const hashBuffer = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function base64UrlEncode(input) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : new Uint8Array(input);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function pemToArrayBuffer(pem) {
  const cleaned = pem
    .replace(/\\n/g, '\n')
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

/**
 * Membuat Google OAuth2 Access Token menggunakan Service Account JWT (RS256)
 */
async function getGoogleAccessToken(env) {
  if (!env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY) {
    throw new Error('FIREBASE_CLIENT_EMAIL atau FIREBASE_PRIVATE_KEY belum dikonfigurasi.');
  }

  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT' };
  const claimSet = {
    iss: env.FIREBASE_CLIENT_EMAIL,
    scope: FCM_SCOPE,
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  };

  const unsignedJwt = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(
    JSON.stringify(claimSet)
  )}`;

  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(env.FIREBASE_PRIVATE_KEY),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    new TextEncoder().encode(unsignedJwt)
  );

  const signedJwt = `${unsignedJwt}.${base64UrlEncode(signature)}`;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: signedJwt,
    }),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text();
    throw new Error(`Gagal memperoleh access token Google: ${tokenRes.status} ${errText}`);
  }

  const tokenJson = await tokenRes.json();
  return tokenJson.access_token;
}

const DAY_MAP = {
  Mon: 'senin',
  Tue: 'selasa',
  Wed: 'rabu',
  Thu: 'kamis',
  Fri: 'jumat',
  Sat: 'sabtu',
  Sun: 'ahad',
};

const VALID_DAYS = new Set(Object.values(DAY_MAP));

/**
 * Mengambil tanggal (YYYY-MM-DD), jam (HH:mm), & kunci hari Indonesia (senin..ahad) saat ini
 * sesuai timezone pengguna.
 */
function getZonedDateTime(dateObj, timeZone) {
  let tz = timeZone || 'Asia/Jakarta';
  let parts;
  let weekdayShort;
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
    weekdayShort = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      weekday: 'short',
    }).format(dateObj);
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
    weekdayShort = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      weekday: 'short',
    }).format(dateObj);
  }

  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const hour = map.hour === '24' ? '00' : map.hour;
  return {
    localDate: `${map.year}-${map.month}-${map.day}`,
    localTime: `${hour}:${map.minute}`,
    localDayKey: DAY_MAP[weekdayShort] || 'senin',
  };
}

function addDaysToIsoDate(isoDate, days) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + days));
  const yy = utc.getUTCFullYear();
  const mm = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(utc.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

async function sendFcmPayload(
  env,
  accessToken,
  token,
  { title, body, tag, url, tab, reminderId = '', scheduleId = '', priority = 'sedang' }
) {
  const endpoint = `https://fcm.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/messages:send`;

  const payload = {
    message: {
      token,
      notification: {
        title,
        body,
      },
      data: {
        title,
        body,
        tab: String(tab || 'beranda'),
        reminderId: String(reminderId || ''),
        scheduleId: String(scheduleId || ''),
        priority: String(priority || 'sedang'),
        url: String(url || '/'),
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
          tag: String(tag || 'skedulin-notif'),
          renotify: true,
          requireInteraction: true,
        },
        fcm_options: {
          link: String(url || '/'),
        },
      },
    },
  };

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (res.ok) {
    return { ok: true, unregistered: false };
  }

  const errBody = await res.text();
  const unregistered =
    res.status === 404 ||
    errBody.includes('UNREGISTERED') ||
    errBody.includes('INVALID_ARGUMENT');
  return { ok: false, unregistered, detail: errBody };
}

async function sendFcmReminderNotification(env, accessToken, token, reminder) {
  const priorityLabel =
    reminder.priority === 'tinggi'
      ? 'Prioritas Tinggi'
      : reminder.priority === 'rendah'
      ? 'Prioritas Rendah'
      : 'Prioritas Sedang';

  const title = `Pengingat Tugas: ${reminder.title}`;
  const body = reminder.note
    ? `${reminder.time} · ${reminder.note} (${priorityLabel})`
    : `Jadwal pukul ${reminder.time} · ${priorityLabel}`;
  const url = `/?tab=pengingat&reminder=${encodeURIComponent(reminder.id)}`;

  return sendFcmPayload(env, accessToken, token, {
    title,
    body,
    tag: `skedulin-rem-${reminder.id}`,
    url,
    tab: 'pengingat',
    reminderId: reminder.id,
    priority: reminder.priority || 'sedang',
  });
}

async function sendFcmScheduleNotification(env, accessToken, token, sched) {
  const isBreak = Boolean(sched.isBreak);
  const title = isBreak
    ? `Waktu Istirahat: ${sched.title}`
    : `Jadwal Berlangsung: ${sched.title}`;
  const meta = [sched.room, sched.instructor].filter(Boolean).join(' · ');
  const body = meta
    ? `${sched.start}–${sched.end} · ${meta}`
    : `${sched.start}–${sched.end}${isBreak ? ' · Waktunya istirahat sejenak.' : ''}`;
  const url = `/?tab=beranda&schedule=${encodeURIComponent(sched.id)}`;

  return sendFcmPayload(env, accessToken, token, {
    title,
    body,
    tag: `skedulin-sched-${sched.id}-${sched.start}`,
    url,
    tab: 'beranda',
    scheduleId: sched.id,
    priority: isBreak ? 'rendah' : 'tinggi',
  });
}

async function listAllSubscriptionKeys(kv) {
  const keys = [];
  let cursor = undefined;
  do {
    const page = await kv.list({ prefix: KV_PREFIX, cursor });
    for (const k of page.keys) {
      keys.push(k.name);
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return keys;
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(env, request) });
    }

    const url = new URL(request.url);

    if (request.method === 'GET' && url.pathname === '/health') {
      return jsonResponse({ ok: true, service: 'skedulin-push-scheduler' }, 200, env, request);
    }

    if (
      request.method === 'POST' &&
      (url.pathname === '/api/push/sync-reminders' || url.pathname === '/api/push/subscribe')
    ) {
      let body;
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ ok: false, error: 'Payload JSON tidak valid.' }, 400, env, request);
      }

      const token = typeof body?.token === 'string' ? body.token.trim() : '';
      if (!token) {
        return jsonResponse({ ok: false, error: 'Token FCM wajib diisi.' }, 400, env, request);
      }

      const timeZone =
        typeof body?.timeZone === 'string' && body.timeZone.trim()
          ? body.timeZone.trim()
          : 'Asia/Jakarta';
      const incoming = Array.isArray(body?.reminders) ? body.reminders : [];
      const incomingSchedules = Array.isArray(body?.schedules) ? body.schedules : [];

      const key = `${KV_PREFIX}${await sha256Hex(token)}`;
      const existingRaw = await env.SKEDULIN_KV.get(key);
      const existing = existingRaw ? JSON.parse(existingRaw) : null;
      const prevMap = new Map((existing?.reminders || []).map((r) => [r.id, r]));
      const prevSchedMap = new Map((existing?.schedules || []).map((s) => [s.id, s]));

      const normalizedReminders = incoming
        .filter((r) => r && r.id && r.title && r.date && r.time && !r.done)
        .map((r) => {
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

      const normalizedSchedules = incomingSchedules
        .filter((s) => s && s.id && s.title && VALID_DAYS.has(s.day) && s.start && s.end)
        .map((s) => {
          const prev = prevSchedMap.get(String(s.id));
          return {
            id: String(s.id),
            day: String(s.day),
            start: String(s.start),
            end: String(s.end),
            title: String(s.title).slice(0, 160),
            isBreak: Boolean(s.isBreak),
            room: typeof s.room === 'string' ? s.room.slice(0, 120) : '',
            instructor: typeof s.instructor === 'string' ? s.instructor.slice(0, 120) : '',
            lastSentKey: prev?.lastSentKey || null,
          };
        });

      const record = {
        token,
        timeZone,
        reminders: normalizedReminders,
        schedules: normalizedSchedules,
        updatedAt: new Date().toISOString(),
      };

      await env.SKEDULIN_KV.put(key, JSON.stringify(record));
      return jsonResponse(
        {
          ok: true,
          count: normalizedReminders.length,
          scheduleCount: normalizedSchedules.length,
          timeZone,
        },
        200,
        env,
        request
      );
    }

    if (request.method === 'DELETE' && url.pathname === '/api/push/unsubscribe') {
      let body;
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ ok: false, error: 'Payload JSON tidak valid.' }, 400, env, request);
      }

      const token = typeof body?.token === 'string' ? body.token.trim() : '';
      if (!token) {
        return jsonResponse({ ok: false, error: 'Token FCM wajib diisi.' }, 400, env, request);
      }

      const key = `${KV_PREFIX}${await sha256Hex(token)}`;
      await env.SKEDULIN_KV.delete(key);
      return jsonResponse({ ok: true }, 200, env, request);
    }

    return jsonResponse({ ok: false, error: 'Endpoint tidak ditemukan.' }, 404, env, request);
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(
      (async () => {
        if (!env.SKEDULIN_KV || !env.FIREBASE_PROJECT_ID) return;

        const now = new Date(event.scheduledTime || Date.now());
        const keys = await listAllSubscriptionKeys(env.SKEDULIN_KV);
        if (keys.length === 0) return;

        let accessToken = null;

        for (const key of keys) {
          const raw = await env.SKEDULIN_KV.get(key);
          if (!raw) continue;

          let sub;
          try {
            sub = JSON.parse(raw);
          } catch {
            continue;
          }

          const reminders = Array.isArray(sub?.reminders) ? sub.reminders : [];
          const schedules = Array.isArray(sub?.schedules) ? sub.schedules : [];
          if (!sub?.token || (reminders.length === 0 && schedules.length === 0)) {
            continue;
          }

          const { localDate, localTime, localDayKey } = getZonedDateTime(now, sub.timeZone);
          const currentKey = `${localDate}T${localTime}`;
          let mutated = false;
          let tokenInvalid = false;

          for (const rem of reminders) {
            if (rem.done || rem.lastSentKey === currentKey) continue;
            if (rem.date !== localDate || rem.time !== localTime) continue;

            if (!accessToken) {
              accessToken = await getGoogleAccessToken(env);
            }

            const result = await sendFcmReminderNotification(env, accessToken, sub.token, rem);
            if (result.unregistered) {
              tokenInvalid = true;
              break;
            }

            if (result.ok) {
              rem.lastSentKey = currentKey;
              rem.notified = true;
              if (rem.repeat === 'harian') {
                rem.date = addDaysToIsoDate(rem.date, 1);
              } else if (rem.repeat === 'mingguan') {
                rem.date = addDaysToIsoDate(rem.date, 7);
              }
              mutated = true;
            }
          }

          if (!tokenInvalid) {
            for (const sched of schedules) {
              if (sched.day !== localDayKey || sched.start !== localTime) continue;
              const schedKey = `${localDate}T${sched.start}`;
              if (sched.lastSentKey === schedKey) continue;

              if (!accessToken) {
                accessToken = await getGoogleAccessToken(env);
              }

              const result = await sendFcmScheduleNotification(env, accessToken, sub.token, sched);
              if (result.unregistered) {
                tokenInvalid = true;
                break;
              }

              if (result.ok) {
                sched.lastSentKey = schedKey;
                mutated = true;
              }
            }
          }

          if (tokenInvalid) {
            await env.SKEDULIN_KV.delete(key);
          } else if (mutated) {
            sub.updatedAt = new Date().toISOString();
            await env.SKEDULIN_KV.put(key, JSON.stringify(sub));
          }
        }
      })()
    );
  },
};
