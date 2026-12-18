# Panduan Konfigurasi FCM, Backend Penjadwal, dan Deploy PWA Skedul.In (HTTPS)

Agar **Skedul.In** dapat di-install ke layar utama Android (Chrome PWA) dan mengirim **Push Notification latar belakang** (tetap muncul meski browser ditutup atau layar Android terkunci), ikuti langkah-langkah berikut:

---

## 1. Isi Konfigurasi Firebase Cloud Messaging (FCM Web Push)

1. Buka [Firebase Console](https://console.firebase.google.com/) → buat atau pilih proyek Anda.
2. Masuk ke **Project Settings (ikon roda gigi) → General** → tambahkan Web App (`</>`) untuk mendapatkan:
   - `apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`
3. Masuk ke tab **Cloud Messaging → Web configuration → Web Push certificates** → klik **Generate key pair** untuk mendapatkan **Public VAPID Key** (`vapidKey`).
4. Masukkan nilai-nilai tersebut ke `src/fcm.ts` (atau melalui file `.env` berbasis `VITE_FCM_*` dan `VITE_PUSH_BACKEND_URL`):
   - `FCM_CONFIG` (`apiKey`, `projectId`, `messagingSenderId`, `appId`, dst.)
   - `FCM_VAPID_KEY`
   - `PUSH_BACKEND_URL`

---

## 2. Deploy Backend Penjadwal Pengingat Tugas

Setiap kali pengguna menambah/mengubah pengingat tugas atau mengaktifkan notifikasi, frontend mengirim daftar pengingat ke `POST <PUSH_BACKEND_URL>/api/push/sync-reminders`.

### Opsi A — Cloudflare Workers (Gratis & Cepat dengan Cron Trigger)

1. Masuk ke folder `backend/`:
   ```bash
   cd backend
   npx wrangler kv namespace create SKEDULIN_KV
   ```
2. Salin `id` KV namespace ke `backend/wrangler.toml`, serta isi `FIREBASE_PROJECT_ID`.
3. Generate Service Account JSON di **Firebase Console → Project Settings → Service accounts → Generate new private key**, lalu simpan kredensialnya sebagai secret Cloudflare:
   ```bash
   npx wrangler secret put FIREBASE_CLIENT_EMAIL
   npx wrangler secret put FIREBASE_PRIVATE_KEY
   ```
4. Deploy Worker:
   ```bash
   npx wrangler deploy
   ```
5. Salin URL Worker (mis. `https://skedulin-push-scheduler.<subdomain>.workers.dev`) ke `PUSH_BACKEND_URL` di `src/fcm.ts`.

### Opsi B — Firebase Cloud Functions v2

1. Aktifkan Firestore Database & paket Blaze di Firebase Console.
2. Gunakan `backend/firebase-functions.ts` dan `backend/package.json` di direktori `functions/` proyek Firebase Anda:
   ```bash
   npm install
   npm run build
   firebase deploy --only functions
   ```
3. Gunakan URL function `syncReminders` sebagai `PUSH_BACKEND_URL` (atau rewrite `/api/push/**` di `firebase.json`).

---

## 3. Deploy Frontend ke HTTPS (Wajib untuk PWA & Service Worker)

Service Worker dan Push API hanya berjalan di konteks **HTTPS** (atau `localhost` saat pengembangan).

### Opsi A — Deploy ke Vercel

1. Buat file `vercel.json` di root proyek agar `/sw.js` tidak di-cache secara agresif dan routing tetap mengarah ke `index.html`:
   ```json
   {
     "headers": [
       {
         "source": "/sw.js",
         "headers": [{ "key": "Cache-Control", "value": "no-cache, no-store, must-revalidate" }]
       },
       {
         "source": "/manifest.json",
         "headers": [{ "key": "Cache-Control", "value": "no-cache" }]
       }
     ],
     "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }]
   }
   ```
2. Jalankan build & deploy:
   ```bash
   npm run build
   npx vercel --prod
   ```

### Opsi B — Deploy ke Firebase Hosting

1. Install Firebase CLI & login:
   ```bash
   npm install -g firebase-tools
   firebase login
   firebase init hosting
   ```
   - Pilih folder public: `dist`
   - Konfigurasi sebagai single-page app: `Yes`
2. Pastikan `firebase.json` memiliki header `no-cache` untuk `/sw.js`:
   ```json
   {
     "hosting": {
       "public": "dist",
       "ignore": ["firebase.json", "**/.*", "**/node_modules/**"],
       "headers": [
         {
           "source": "/sw.js",
           "headers": [{ "key": "Cache-Control", "value": "no-cache, no-store, must-revalidate" }]
         }
       ],
       "rewrites": [{ "source": "**", "destination": "/index.html" }]
     }
   }
   ```
3. Build dan deploy:
   ```bash
   npm run build
   firebase deploy --only hosting
   ```

---

## 4. Install ke Layar Utama Android & Uji Push Notification

1. Buka URL HTTPS aplikasi di **Google Chrome Android**.
2. Ketuk menu titik tiga (`⋮`) → pilih **"Instal aplikasi"** / **"Tambahkan ke Layar Utama"** (atau tekan tombol **"Pasang Aplikasi"** di dalam Modal Pengaturan Skedul.In).
3. Buka aplikasi dari ikon **Skedul.In** di layar utama Android.
4. Buka **Pengaturan (ikon gerigi)** → gulir ke bagian **Notifikasi Latar Belakang** → ketuk **"Aktifkan Push Notification"** → tekan **Izinkan**.
5. Pastikan status berubah menjadi **Aktif**, buat pengingat tugas dengan jam 1–2 menit ke depan, lalu tutup aplikasi dan kunci layar Android untuk memverifikasi notifikasi latar belakang.
