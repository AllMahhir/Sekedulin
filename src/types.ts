export type TabKey = 'beranda' | 'jadwal' | 'catatan' | 'pengingat';
export type DayKey = 'senin' | 'selasa' | 'rabu' | 'kamis' | 'jumat' | 'sabtu' | 'ahad';
export type ScheduleType = 'wajib' | 'praktikum' | 'pilihan' | 'seminar' | 'ekskul';
export type NoteCategory = 'ide' | 'pekerjaan' | 'belajar' | 'pribadi' | 'daftar';
export type NoteColor = 'paper' | 'sand' | 'blush' | 'sky' | 'lavender';
export type Priority = 'tinggi' | 'sedang' | 'rendah';
export type RepeatMode = 'sekali' | 'harian' | 'mingguan';
export type ThemeMode = 'light' | 'dark';
export type AccentKey = 'terakota' | 'cobalt' | 'plum' | 'amber' | 'grafit';
export type HomeTasksMode = 'today' | 'tomorrow' | 'both';

export interface ScheduleItem {
  id: string;
  day: DayKey;
  start: string;
  end: string;
  title: string;
  category?: ScheduleType;
  isBreak?: boolean;
  room?: string;
  instructor?: string;
}

export interface NoteItem {
  id: string;
  title: string;
  category: NoteCategory;
  color: NoteColor;
  pinned: boolean;
  content: string;
  image?: string;
  updatedAt: string;
}

export interface ReminderItem {
  id: string;
  title: string;
  date: string;
  time: string;
  priority: Priority;
  repeat: RepeatMode;
  note?: string;
  done: boolean;
  notified: boolean;
}

export interface AppData {
  schedules: ScheduleItem[];
  notes: NoteItem[];
  reminders: ReminderItem[];
}

export interface AppSettings {
  mode: ThemeMode;
  accent: AccentKey;
  homeTasks: HomeTasksMode;
  notifySchedules: boolean;
  notifyReminders: boolean;
}

export interface DropdownOption {
  value: string;
  label: string;
  dot?: string;
  chip?: string;
}

export const STORAGE_KEY = 'rutinku_app_data_v2';
export const OLD_STORAGE_KEY = 'rutinku_app_data_v1';
export const THEME_KEY = 'rutinku_theme_v1';
export const SETTINGS_KEY = 'skedulin_settings_v1';
export const NOTIFIED_SCHEDULES_KEY = 'skedulin_notified_schedules_v1';

export const DAYS: { key: DayKey; short: string; full: string }[] = [
  { key: 'senin', short: 'Sen', full: 'Senin' },
  { key: 'selasa', short: 'Sel', full: 'Selasa' },
  { key: 'rabu', short: 'Rab', full: 'Rabu' },
  { key: 'kamis', short: 'Kam', full: 'Kamis' },
  { key: 'jumat', short: 'Jum', full: "Jum'at" },
  { key: 'sabtu', short: 'Sab', full: 'Sabtu' },
  { key: 'ahad', short: 'Ahd', full: 'Ahad' },
];

export const SCHEDULE_TYPES: DropdownOption[] = [
  { value: 'wajib', label: 'Wajib', dot: 'd-accent', chip: 'c-wajib' },
  { value: 'praktikum', label: 'Praktikum', dot: 'd-cobalt', chip: 'c-praktikum' },
  { value: 'pilihan', label: 'Pilihan', dot: 'd-plum', chip: 'c-pilihan' },
  { value: 'seminar', label: 'Seminar', dot: 'd-amber', chip: 'c-seminar' },
  { value: 'ekskul', label: 'Ekskul / Olahraga', dot: 'd-slate', chip: 'c-ekskul' },
];

export const NOTE_CATS: DropdownOption[] = [
  { value: 'ide', label: 'Ide', dot: 'd-amber', chip: 'c-ide' },
  { value: 'pekerjaan', label: 'Tugas', dot: 'd-cobalt', chip: 'c-pekerjaan' },
  { value: 'belajar', label: 'Materi', dot: 'd-plum', chip: 'c-belajar' },
  { value: 'pribadi', label: 'Pribadi', dot: 'd-accent', chip: 'c-pribadi' },
  { value: 'daftar', label: 'Daftar', dot: 'd-slate', chip: 'c-daftar' },
];

export const PRIORITIES: DropdownOption[] = [
  { value: 'tinggi', label: 'Tinggi', dot: 'd-danger', chip: 'p-tinggi' },
  { value: 'sedang', label: 'Sedang', dot: 'd-amber', chip: 'p-sedang' },
  { value: 'rendah', label: 'Rendah', dot: 'd-cobalt', chip: 'p-rendah' },
];

export const REPEATS: DropdownOption[] = [
  { value: 'sekali', label: 'Sekali saja', dot: 'd-muted' },
  { value: 'harian', label: 'Setiap hari', dot: 'd-accent' },
  { value: 'mingguan', label: 'Setiap minggu', dot: 'd-cobalt' },
];

export const HOME_TASK_OPTIONS: DropdownOption[] = [
  { value: 'today', label: 'Tugas Hari Ini', dot: 'd-accent' },
  { value: 'tomorrow', label: 'Tugas Besok', dot: 'd-amber' },
  { value: 'both', label: 'Hari Ini & Besok', dot: 'd-cobalt' },
];

export const ACCENT_OPTIONS: { key: AccentKey; label: string; color: string }[] = [
  { key: 'terakota', label: 'Terakota', color: '#B84A32' },
  { key: 'cobalt', label: 'Biru', color: '#2D5278' },
  { key: 'plum', label: 'Plum', color: '#6D4468' },
  { key: 'amber', label: 'Amber', color: '#A86D18' },
  { key: 'grafit', label: 'Grafit', color: '#3F434A' },
];

export const NOTE_SWATCHES: { color: NoteColor; varBg: string; aria: string }[] = [
  { color: 'paper', varBg: 'var(--note-paper)', aria: 'Kertas krem' },
  { color: 'sand', varBg: 'var(--note-sand)', aria: 'Pasir hangat' },
  { color: 'blush', varBg: 'var(--note-blush)', aria: 'Terakota lembut' },
  { color: 'sky', varBg: 'var(--note-sky)', aria: 'Biru tinta lembut' },
  { color: 'lavender', varBg: 'var(--note-lavender)', aria: 'Plum lembut' },
];

export function uid(): string {
  return 'id_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
}

export function getTodayDayKey(): DayKey {
  const jsDay = new Date().getDay();
  return jsDay === 0 ? 'ahad' : DAYS[jsDay - 1].key;
}

export function toISO(date: Date): string {
  return (
    date.getFullYear() +
    '-' +
    String(date.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(date.getDate()).padStart(2, '0')
  );
}

export function addDaysISO(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return toISO(d);
}

export function readableDate(iso: string): string {
  if (!iso) return '';
  if (iso === toISO(new Date())) return 'Hari ini';
  if (iso === addDaysISO(1)) return 'Besok';
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  return parseInt(parts[2], 10) + ' ' + (months[parseInt(parts[1], 10) - 1] || '') + ' ' + parts[0];
}

export function formatTodayLabel(date = new Date()): string {
  const months = [
    'Januari',
    'Februari',
    'Maret',
    'April',
    'Mei',
    'Juni',
    'Juli',
    'Agustus',
    'September',
    'Oktober',
    'November',
    'Desember',
  ];
  const jsDay = date.getDay();
  const key = jsDay === 0 ? 'ahad' : DAYS[jsDay - 1].key;
  const dayObj = DAYS.find((d) => d.key === key) || DAYS[0];
  return `${dayObj.full}, ${date.getDate()} ${months[date.getMonth()]} ${date.getFullYear()}`;
}

export function getMeta(list: DropdownOption[], val: string): DropdownOption {
  return list.find((i) => i.value === val) || list[0];
}

export function mapNoteColor(color?: string): NoteColor {
  const map: Record<string, NoteColor> = {
    cream: 'paper',
    sage: 'sand',
    amber: 'sand',
    rose: 'blush',
    sky: 'sky',
    paper: 'paper',
    sand: 'sand',
    blush: 'blush',
    lavender: 'lavender',
  };
  return (color && map[color]) || 'paper';
}

export function toMinutes(hhmm: string): number {
  const parts = String(hhmm || '00:00').split(':');
  return (parseInt(parts[0], 10) || 0) * 60 + (parseInt(parts[1], 10) || 0);
}

export function getScheduleDurationMinutes(start: string, end: string): number {
  const diff = toMinutes(end) - toMinutes(start);
  return diff > 0 ? diff : 0;
}

export function formatScheduleDuration(start: string, end: string): string {
  const mins = getScheduleDurationMinutes(start, end);
  return mins > 0 ? `${mins} menit` : '';
}

export function isBreakSchedule(item: Pick<ScheduleItem, 'isBreak' | 'title'>): boolean {
  if (typeof item.isBreak === 'boolean') return item.isBreak;
  return /\b(istirahat|ishoma|break)\b/i.test(item.title || '');
}

export function getDefaultData(): AppData {
  return {
    schedules: [
      { id: uid(), day: 'senin', start: '07:30', end: '09:00', title: 'Matematika Diskrit', room: 'R. 204', instructor: 'Pak Hendra' },
      { id: uid(), day: 'senin', start: '09:00', end: '09:30', title: 'Istirahat Pagi', isBreak: true },
      { id: uid(), day: 'senin', start: '09:30', end: '11:00', title: 'Bahasa Indonesia', room: 'R. 102', instructor: 'Bu Lestari' },
      { id: uid(), day: 'senin', start: '13:00', end: '14:30', title: 'Praktikum Algoritma', room: 'Lab Komputer B', instructor: 'Pak Dimas' },
      { id: uid(), day: 'selasa', start: '08:00', end: '09:30', title: 'Struktur Data', room: 'R. 301', instructor: 'Bu Rina' },
      { id: uid(), day: 'selasa', start: '09:30', end: '10:00', title: 'Istirahat', isBreak: true },
      { id: uid(), day: 'selasa', start: '10:00', end: '11:30', title: 'Basis Data', room: 'R. 205', instructor: 'Pak Adi' },
      { id: uid(), day: 'rabu', start: '07:30', end: '09:00', title: 'Bahasa Inggris Akademik', room: 'R. 104', instructor: 'Bu Maya' },
      { id: uid(), day: 'rabu', start: '13:30', end: '15:00', title: 'Desain Antarmuka', room: 'Studio Multimedia', instructor: 'Bu Sari' },
      { id: uid(), day: 'kamis', start: '08:00', end: '09:30', title: 'Jaringan Komputer', room: 'R. 302', instructor: 'Pak Fajar' },
      { id: uid(), day: 'kamis', start: '10:00', end: '11:30', title: 'Praktikum Basis Data', room: 'Lab Sistem A', instructor: 'Pak Adi' },
      { id: uid(), day: 'jumat', start: '07:30', end: '09:00', title: 'Pendidikan Agama & Etika', room: 'Auditorium Mini', instructor: 'Pak Yusuf' },
      { id: uid(), day: 'jumat', start: '09:00', end: '09:30', title: 'Istirahat & Sholat', isBreak: true },
      { id: uid(), day: 'jumat', start: '09:30', end: '11:00', title: 'Seminar & Diskusi Topik', room: 'R. Seminar 1', instructor: 'Tim Dosen' },
      { id: uid(), day: 'sabtu', start: '08:00', end: '09:30', title: 'Olahraga / UKM Kampus', room: 'Lapangan Utama', instructor: 'Pembina UKM' },
    ],
    notes: [
      {
        id: uid(),
        title: 'Ringkasan Normalisasi Basis Data',
        category: 'belajar',
        color: 'sky',
        pinned: true,
        content: '1NF: Pastikan setiap kolom bernilai atomik.\n2NF: Hilangkan ketergantungan parsial.\n3NF: Hilangkan ketergantungan transitif.',
        updatedAt: 'Hari ini',
      },
      {
        id: uid(),
        title: 'Perlengkapan Praktikum',
        category: 'daftar',
        color: 'sand',
        pinned: false,
        content: '- Flashdisk cadangan\n- Modul praktikum pertemuan 4\n- Buku catatan kecil & pena\n- Charger laptop',
        updatedAt: 'Kemarin',
      },
      {
        id: uid(),
        title: 'Ide Topik Presentasi',
        category: 'ide',
        color: 'blush',
        pinned: false,
        content: 'Bahas perbandingan tata letak aplikasi mobile ramah satu tangan untuk pelajar dan mahasiswa, lengkap dengan contoh jadwal harian.',
        updatedAt: '2 hari lalu',
      },
    ],
    reminders: [
      {
        id: uid(),
        title: 'Kumpulkan laporan Praktikum Algoritma',
        date: addDaysISO(0),
        time: '21:00',
        priority: 'tinggi',
        repeat: 'sekali',
        note: 'Format PDF, cek ulang nama & NIM',
        done: false,
        notified: false,
      },
      {
        id: uid(),
        title: 'Bawa modul Bahasa Inggris Akademik',
        date: addDaysISO(1),
        time: '07:00',
        priority: 'sedang',
        repeat: 'mingguan',
        note: 'Halaman 42–55',
        done: false,
        notified: false,
      },
      {
        id: uid(),
        title: 'Ulangi materi Struktur Data',
        date: addDaysISO(2),
        time: '19:30',
        priority: 'rendah',
        repeat: 'sekali',
        note: 'Fokus bagian stack & queue',
        done: false,
        notified: false,
      },
      {
        id: uid(),
        title: 'Cek jadwal UTS minggu depan',
        date: addDaysISO(0),
        time: '15:00',
        priority: 'rendah',
        repeat: 'sekali',
        note: 'Sudah dicek di grup kelas',
        done: true,
        notified: true,
      },
    ],
  };
}

export function loadData(): AppData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      if (p && Array.isArray(p.schedules) && Array.isArray(p.notes) && Array.isArray(p.reminders)) {
        p.notes.forEach((n: NoteItem) => {
          n.color = mapNoteColor(n.color);
          if (typeof n.image !== 'string' || !n.image.startsWith('data:image/')) {
            delete n.image;
          }
        });
        return p as AppData;
      }
    }
    const oldRaw = localStorage.getItem(OLD_STORAGE_KEY);
    if (oldRaw) {
      const oldP = JSON.parse(oldRaw);
      const fresh = getDefaultData();
      if (oldP && Array.isArray(oldP.notes)) {
        fresh.notes = oldP.notes.map((n: NoteItem) => ({
          ...n,
          color: mapNoteColor(n.color),
          image:
            typeof n.image === 'string' && n.image.startsWith('data:image/')
              ? n.image
              : undefined,
        }));
      }
      if (oldP && Array.isArray(oldP.reminders)) {
        fresh.reminders = oldP.reminders;
      }
      return fresh;
    }
  } catch {
    /* ignore */
  }
  return getDefaultData();
}

export function saveData(data: AppData): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export function loadSettings(): AppSettings {
  const defaults: AppSettings = {
    mode: 'light',
    accent: 'terakota',
    homeTasks: 'today',
    notifySchedules: true,
    notifyReminders: true,
  };
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      if (p.mode === 'dark' || p.mode === 'light') defaults.mode = p.mode;
      if (['terakota', 'cobalt', 'plum', 'amber', 'grafit'].includes(p.accent)) defaults.accent = p.accent;
      if (['today', 'tomorrow', 'both'].includes(p.homeTasks)) defaults.homeTasks = p.homeTasks;
      if (typeof p.notifySchedules === 'boolean') defaults.notifySchedules = p.notifySchedules;
      if (typeof p.notifyReminders === 'boolean') defaults.notifyReminders = p.notifyReminders;
      return defaults;
    }
    const s = localStorage.getItem(THEME_KEY);
    if (s === 'dark' || s === 'light') defaults.mode = s;
  } catch {
    /* ignore */
  }
  return defaults;
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* ignore */
  }
  try {
    localStorage.setItem(THEME_KEY, settings.mode);
  } catch {
    /* ignore */
  }
}

export function loadNotifiedSchedules(): Record<string, string> {
  try {
    const raw = localStorage.getItem(NOTIFIED_SCHEDULES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function saveNotifiedSchedules(map: Record<string, string>): void {
  try {
    localStorage.setItem(NOTIFIED_SCHEDULES_KEY, JSON.stringify(map));
  } catch {
    /* ignore */
  }
}

export function clearNotifiedSchedule(scheduleId: string): void {
  if (!scheduleId) return;
  const map = loadNotifiedSchedules();
  if (scheduleId in map) {
    delete map[scheduleId];
    saveNotifiedSchedules(map);
  }
}

