import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getMessaging, getToken, isSupported, onMessage, type MessagePayload } from 'firebase/messaging';
import type { ReminderItem } from './types';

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
 * yang menyimpan token FCM & pengingat tugas agar dikirim di latar belakang.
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
  if (typeof window === 'undefined' || !('Notification' in window) || !('serviceWorker' in navigator)) {
    return 'Tidak Didukung';
  }
  if (Notification.permission === 'denied') {
    return 'Ditolak';
  }
  if (Notification.permission === 'granted') {
    try {
      const enabled = localStorage.getItem(PUSH_ENABLED_KEY) === '1';
      const hasToken = Boolean(localStorage.getItem(FCM_TOKEN_KEY));
      if (enabled || hasToken) return 'Aktif';
    } catch {
      return 'Aktif';
    }
  }
  return 'Belum Aktif';
}

function getFirebaseApp(): FirebaseApp {
  if (getApps().length > 0) {
    return getApps()[0];
  }
  return initializeApp(FCM_CONFIG);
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
 * Meminta izin notifikasi, mengambil token FCM dengan vapidKey & serviceWorkerRegistration,
 * lalu menyinkronkan token + jadwal pengingat tugas ke backend penjadwal.
 */
export async function enablePushNotifications(reminders: ReminderItem[]): Promise<EnablePushResult> {
  if (typeof window === 'undefined' || !('Notification' in window) || !('serviceWorker' in navigator)) {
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

  const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  await navigator.serviceWorker.ready;

  try {
    localStorage.setItem(PUSH_ENABLED_KEY, '1');
  } catch {
    /* ignore */
  }

  // Jika konfigurasi placeholder belum diisi, aktifkan mode notifikasi Service Worker lokal
  // agar izin tetap tercatat dan pengguna tahu konfigurasi FCM perlu diisi sebelum deploy.
  if (!isFcmConfigured()) {
    return {
      ok: true,
      status: 'Aktif',
      token: null,
      mode: 'local-sw',
      message:
        'Izin notifikasi aktif. Isi konfigurasi FCM (apiKey, projectId, messagingSenderId, appId, vapidKey) di src/fcm.ts untuk push latar belakang penuh.',
    };
  }

  try {
    const supported = await isSupported();
    if (!supported) {
      return {
        ok: true,
        status: 'Aktif',
        token: null,
        mode: 'local-sw',
        message: 'Izin browser aktif, namun FCM Messaging tidak didukung pada browser/mode ini.',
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
        status: 'Belum Aktif',
        token: null,
        mode: 'error',
        message: 'Gagal mendapatkan token FCM. Periksa kembali VAPID key Anda.',
      };
    }

    try {
      localStorage.setItem(FCM_TOKEN_KEY, token);
    } catch {
      /* ignore */
    }

    if (isBackendConfigured()) {
      await syncRemindersToBackend(reminders, token);
    }

    return {
      ok: true,
      status: 'Aktif',
      token,
      mode: 'fcm',
      message: 'Push Notification FCM aktif dan siap mengirim pengingat latar belakang.',
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Terjadi kesalahan saat inisialisasi FCM.';
    return {
      ok: false,
      status: 'Belum Aktif',
      token: null,
      mode: 'error',
      message: `Gagal menghubungkan FCM: ${detail}`,
    };
  }
}

/**
 * Menyinkronkan daftar pengingat tugas aktif ke backend penjadwal (Cloudflare Workers / Cloud Functions).
 */
export async function syncRemindersToBackend(
  reminders: ReminderItem[],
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

  try {
    const res = await fetch(`${PUSH_BACKEND_URL.replace(/\/$/, '')}/api/push/sync-reminders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token,
        timeZone,
        reminders: activeReminders,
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
  if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') {
    return false;
  }
  const registration = await navigator.serviceWorker.ready;
  await registration.showNotification('Skedul.In — Uji Notifikasi Latar Belakang', {
    body: 'Push notification berfungsi! Pengingat tugas akan tetap muncul saat layar Android terkunci.',
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: 'skedulin-test-notif',
    renotify: true,
    vibrate: [200, 100, 200],
    data: { url: '/?tab=pengingat' },
  } as NotificationOptions);
  return true;
}

/**
 * Berlangganan pesan FCM saat aplikasi sedang terbuka (foreground)
 */
export async function subscribeForegroundMessages(
  onPayload: (title: string, body: string, reminderId?: string) => void
): Promise<(() => void) | undefined> {
  if (typeof window === 'undefined' || !isFcmConfigured()) return undefined;
  try {
    const supported = await isSupported();
    if (!supported) return undefined;
    const messaging = getMessaging(getFirebaseApp());
    return onMessage(messaging, (payload: MessagePayload) => {
      const title = payload.notification?.title || payload.data?.title || 'Pengingat Tugas';
      const body = payload.notification?.body || payload.data?.body || 'Cek daftar pengingat tugas Anda.';
      onPayload(title, body, payload.data?.reminderId);
    });
  } catch {
    return undefined;
  }
}
