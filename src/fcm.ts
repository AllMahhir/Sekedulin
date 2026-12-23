import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getMessaging, getToken, isSupported, onMessage, type MessagePayload } from 'firebase/messaging';
import { isBreakSchedule, type ReminderItem, type ScheduleItem, type TabKey } from './types';

/**
 * ============================================================
 * KONFIGURASI FIREBASE CLOUD MESSAGING (FCM) WEB PUSH
 * Ganti seluruh nilai placeholder di bawah ini dengan kredensial
 * proyek Firebase Anda (Project Settings > Cloud Messaging).
 * ============================================================
 */
export const FCM_CONFIG = {
  apiKey: import.meta.env.VITE_FCM_API_KEY || 'YOUR_FIREBASE_API_KEY',
  authDomain: import.meta.env.VITE_FCM_AUTH_DOMAIN || 'YOUR_PROJECT_ID.firebaseapp.com',
  projectId: import.meta.env.VITE_FCM_PROJECT_ID || 'YOUR_FIREBASE_PROJECT_ID',
  storageBucket: import.meta.env.VITE_FCM_STORAGE_BUCKET || 'YOUR_PROJECT_ID.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FCM_MESSAGING_SENDER_ID || 'YOUR_MESSAGING_SENDER_ID',
  appId: import.meta.env.VITE_FCM_APP_ID || 'YOUR_FIREBASE_APP_ID',
};

/**
 * Public VAPID Key dari Firebase Console:
 * Project Settings > Cloud Messaging > Web configuration > Web Push certificates
 */
export const FCM_VAPID_KEY = import.meta.env.VITE_FCM_VAPID_KEY || 'YOUR_WEB_PUSH_VAPID_PUBLIC_KEY';

/**
 * URL endpoint backend penjadwal (Firebase Cloud Functions / Cloudflare Worker)
 * yang menyimpan token FCM, jadwal tetap, & pengingat tugas agar dikirim di latar belakang.
 */
export const PUSH_BACKEND_URL =
  import.meta.env.VITE_PUSH_BACKEND_URL || 'https://your-skedulin-scheduler.workers.dev';

export const FCM_TOKEN_KEY = 'skedulin_fcm_token_v1';
export const PUSH_ENABLED_KEY = 'skedulin_push_enabled_v1';

export type PushPermissionStatus = 'Aktif' | 'Belum Aktif' | 'Ditolak' | 'Tidak Didukung';

export function isFcmConfigured(): boolean {
  return (
    !FCM_CONFIG.apiKey.startsWith('YOUR_') &&
    !FCM_CONFIG.projectId.startsWith('YOUR_') &&
    !FCM_CONFIG.messagingSenderId.startsWith('YOUR_') &&
    !FCM_CONFIG.appId.startsWith('YOUR_') &&
    !FCM_VAPID_KEY.startsWith('YOUR_')
  );
}

export function isBackendConfigured(): boolean {
  return (
    Boolean(PUSH_BACKEND_URL) &&
    !PUSH_BACKEND_URL.includes('your-skedulin-scheduler') &&
    !PUSH_BACKEND_URL.includes('your-scheduler-worker')
  );
}

export function getStoredFcmToken(): string | null {
  try {
    return localStorage.getItem(FCM_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function getPushPermissionStatus(): PushPermissionStatus {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'Tidak Didukung';
  }
  if (Notification.permission === 'denied') {
    return 'Ditolak';
  }
  if (Notification.permission === 'granted') {
    return 'Aktif';
  }
  return 'Belum Aktif';
}

function getFirebaseApp(): FirebaseApp {
  if (getApps().length > 0) {
    return getApps()[0];
  }
  return initializeApp(FCM_CONFIG);
}

export interface SystemNotificationPayload {
  title: string;
  body: string;
  tag: string;
  tab?: TabKey;
  url?: string;
  reminderId?: string;
  scheduleId?: string;
}

/**
 * Menampilkan notifikasi sistem/OS secara otomatis melalui Service Worker (/sw.js)
 * dengan fallback ke Notification API standar bila SW belum siap.
 * Berjalan baik saat aplikasi terbuka maupun di latar belakang tab.
 */
export async function showSystemNotification(payload: SystemNotificationPayload): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') {
    return false;
  }

  const targetTab: TabKey = payload.tab || 'pengingat';
  const targetUrl = payload.url || `/?tab=${targetTab}`;
  const actionTitle = targetTab === 'beranda' || targetTab === 'jadwal' ? 'Buka Jadwal' : 'Buka Pengingat';

  const notifOptions = {
    body: payload.body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: payload.tag,
    renotify: true,
    requireInteraction: true,
    vibrate: [200, 100, 200],
    timestamp: Date.now(),
    data: {
      url: targetUrl,
      tab: targetTab,
      reminderId: payload.reminderId || null,
      scheduleId: payload.scheduleId || null,
    },
    actions: [
      { action: 'open', title: actionTitle },
      { action: 'dismiss', title: 'Tutup' },
    ],
  } as NotificationOptions;

  if ('serviceWorker' in navigator) {
    try {
      const registration =
        (await navigator.serviceWorker.getRegistration('/')) ||
        (await navigator.serviceWorker.ready);
      if (registration) {
        await registration.showNotification(payload.title, notifOptions);
        return true;
      }
    } catch {
      /* fallback ke postMessage / Notification API */
    }

    if (navigator.serviceWorker.controller) {
      try {
        navigator.serviceWorker.controller.postMessage({
          type: 'SHOW_LOCAL_NOTIFICATION',
          title: payload.title,
          body: payload.body,
          tag: payload.tag,
          tab: targetTab,
          url: targetUrl,
          reminderId: payload.reminderId || null,
          scheduleId: payload.scheduleId || null,
        });
        return true;
      } catch {
        /* fallback ke Notification API */
      }
    }
  }

  try {
    const n = new Notification(payload.title, {
      body: payload.body,
      icon: '/pwa-192x192.png',
      tag: payload.tag,
    });
    n.onclick = () => {
      window.focus();
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}

export interface EnablePushResult {
  ok: boolean;
  status: PushPermissionStatus;
  token: string | null;
  mode: 'fcm' | 'local-sw' | 'error';
  message: string;
}

/**
 * Mengaktifkan Push Notification via Service Worker /sw.js + FCM Web Push.
 * Meminta izin notifikasi, mengambil token FCM bila sudah dikonfigurasi,
 * lalu menyinkronkan token + jadwal tetap + pengingat tugas ke backend penjadwal.
 */
export async function enablePushNotifications(
  reminders: ReminderItem[],
  schedules: ScheduleItem[] = []
): Promise<EnablePushResult> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return {
      ok: false,
      status: 'Tidak Didukung',
      token: null,
      mode: 'error',
      message: 'Browser ini belum mendukung Web Push Notification.',
    };
  }

  let permission: NotificationPermission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }

  if (permission === 'denied') {
    try {
      localStorage.removeItem(PUSH_ENABLED_KEY);
    } catch {
      /* ignore */
    }
    return {
      ok: false,
      status: 'Ditolak',
      token: null,
      mode: 'error',
      message: 'Izin notifikasi ditolak. Aktifkan lewat setelan situs browser Anda.',
    };
  }

  if (permission !== 'granted') {
    return {
      ok: false,
      status: 'Belum Aktif',
      token: null,
      mode: 'error',
      message: 'Izin notifikasi belum diberikan.',
    };
  }

  let registration: ServiceWorkerRegistration | undefined;
  if ('serviceWorker' in navigator) {
    try {
      registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      await navigator.serviceWorker.ready;
    } catch {
      /* lanjut tanpa crash bila SW tidak dapat didaftarkan */
    }
  }

  try {
    localStorage.setItem(PUSH_ENABLED_KEY, '1');
  } catch {
    /* ignore */
  }

  // Mode lokal otomatis lewat Service Worker bila konfigurasi placeholder FCM belum diisi
  if (!isFcmConfigured()) {
    return {
      ok: true,
      status: 'Aktif',
      token: null,
      mode: 'local-sw',
      message:
        'Notifikasi otomatis aktif untuk jadwal & tugas saat aplikasi dibuka/latar belakang. Isi kredensial FCM di src/fcm.ts untuk push saat browser ditutup penuh.',
    };
  }

  try {
    const supported = await isSupported();
    if (!supported || !registration) {
      return {
        ok: true,
        status: 'Aktif',
        token: null,
        mode: 'local-sw',
        message: 'Izin notifikasi aktif (mode lokal Service Worker).',
      };
    }

    const app = getFirebaseApp();
    const messaging = getMessaging(app);
    const token = await getToken(messaging, {
      vapidKey: FCM_VAPID_KEY,
      serviceWorkerRegistration: registration,
    });

    if (!token) {
      return {
        ok: false,
        status: 'Aktif',
        token: null,
        mode: 'local-sw',
        message: 'Izin aktif, namun gagal mendapatkan token FCM. Periksa VAPID key Anda.',
      };
    }

    try {
      localStorage.setItem(FCM_TOKEN_KEY, token);
    } catch {
      /* ignore */
    }

    if (isBackendConfigured()) {
      await syncRemindersToBackend(reminders, schedules, token);
    }

    return {
      ok: true,
      status: 'Aktif',
      token,
      mode: 'fcm',
      message: 'Push Notification FCM aktif untuk jadwal & tugas.',
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Terjadi kesalahan saat inisialisasi FCM.';
    return {
      ok: true,
      status: 'Aktif',
      token: null,
      mode: 'local-sw',
      message: `Notifikasi lokal aktif, namun FCM gagal terhubung: ${detail}`,
    };
  }
}

/**
 * Menyinkronkan daftar pengingat tugas aktif & jadwal tetap ke backend penjadwal.
 */
export async function syncRemindersToBackend(
  reminders: ReminderItem[],
  schedules: ScheduleItem[] = [],
  explicitToken?: string | null
): Promise<boolean> {
  const token = explicitToken ?? getStoredFcmToken();
  if (!token || !isBackendConfigured()) return false;

  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Jakarta';
  const activeReminders = reminders
    .filter((r) => !r.done)
    .map((r) => ({
      id: r.id,
      title: r.title,
      date: r.date,
      time: r.time,
      priority: r.priority,
      repeat: r.repeat || 'sekali',
      note: r.note || '',
      done: r.done,
      notified: r.notified,
    }));

  const normalizedSchedules = schedules.map((s) => ({
    id: s.id,
    day: s.day,
    start: s.start,
    end: s.end,
    title: s.title,
    isBreak: isBreakSchedule(s),
    room: s.room || '',
    instructor: s.instructor || '',
  }));

  try {
    const res = await fetch(`${PUSH_BACKEND_URL.replace(/\/$/, '')}/api/push/sync-reminders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token,
        timeZone,
        reminders: activeReminders,
        schedules: normalizedSchedules,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Menampilkan notifikasi uji coba via Service Worker (/sw.js)
 */
export async function sendTestPushNotification(): Promise<boolean> {
  return showSystemNotification({
    title: 'Skedul.In — Uji Notifikasi',
    body: 'Notifikasi otomatis siap memberi tahu saat jadwal berlangsung atau tugas jatuh tempo.',
    tag: 'skedulin-test-notif',
    tab: 'beranda',
    url: '/?tab=beranda',
  });
}

/**
 * Berlangganan pesan FCM saat aplikasi sedang terbuka (foreground)
 */
export async function subscribeForegroundMessages(
  onPayload: (payload: {
    title: string;
    body: string;
    tab: TabKey;
    reminderId?: string;
    scheduleId?: string;
  }) => void
): Promise<(() => void) | undefined> {
  if (typeof window === 'undefined' || !isFcmConfigured()) return undefined;
  try {
    const supported = await isSupported();
    if (!supported) return undefined;
    const messaging = getMessaging(getFirebaseApp());
    return onMessage(messaging, (payload: MessagePayload) => {
      const title = payload.notification?.title || payload.data?.title || 'Pengingat Skedul.In';
      const body = payload.notification?.body || payload.data?.body || 'Cek jadwal atau tugas Anda sekarang.';
      const rawTab = payload.data?.tab;
      const tab: TabKey =
        rawTab === 'beranda' || rawTab === 'jadwal' || rawTab === 'catatan' || rawTab === 'pengingat'
          ? rawTab
          : payload.data?.scheduleId
          ? 'beranda'
          : 'pengingat';
      onPayload({
        title,
        body,
        tab,
        reminderId: payload.data?.reminderId,
        scheduleId: payload.data?.scheduleId,
      });
    });
  } catch {
    return undefined;
  }
}
