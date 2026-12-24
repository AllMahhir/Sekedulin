import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SKEDULIN_LOGO_DATA_URI } from './assets/logoDataUri';
import { FloatingDropdown } from './components/FloatingDropdown';
import {
  enablePushNotifications,
  getPushPermissionStatus,
  isBackendConfigured,
  isFcmConfigured,
  sendTestPushNotification,
  showSystemNotification,
  subscribeForegroundMessages,
  syncRemindersToBackend,
  type PushPermissionStatus,
} from './fcm';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { usePWAInstall } from './hooks/usePWAInstall';
import {
  ACCENT_OPTIONS,
  addDaysISO,
  clearNotifiedSchedule,
  DAYS,
  formatScheduleDuration,
  formatTodayLabel,
  getDefaultData,
  getMeta,
  getScheduleDurationMinutes,
  getTodayDayKey,
  HOME_TASK_OPTIONS,
  isBreakSchedule,
  loadData,
  loadNotifiedSchedules,
  loadSettings,
  mapNoteColor,
  NOTE_CATS,
  NOTE_SWATCHES,
  PRIORITIES,
  readableDate,
  REPEATS,
  saveData,
  saveNotifiedSchedules,
  saveSettings,
  toISO,
  toMinutes,
  uid,
  type AccentKey,
  type AppData,
  type AppSettings,
  type DayKey,
  type HomeTasksMode,
  type NoteCategory,
  type NoteColor,
  type NoteItem,
  type Priority,
  type ReminderItem,
  type RepeatMode,
  type ScheduleItem,
  type TabKey,
} from './types';

interface ToastItem {
  id: string;
  titlePrefix?: string;
  message: string;
  type?: 'default' | 'reminder';
  actionLabel?: string;
  onAction?: () => void;
  leaving?: boolean;
}

interface ConfirmDialogState {
  open: boolean;
  title: string;
  text: string;
  onConfirm: (() => void) | null;
}

function getInitialTabFromUrl(): TabKey {
  if (typeof window === 'undefined') return 'beranda';
  const tab = new URLSearchParams(window.location.search).get('tab');
  if (tab === 'jadwal' || tab === 'catatan' || tab === 'pengingat' || tab === 'beranda') {
    return tab;
  }
  return 'beranda';
}

async function compressImageToDataUrl(file: File, maxDimension = 960): Promise<string> {
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca gambar.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Format gambar tidak didukung.'));
    el.src = rawUrl;
  });

  const scale = Math.min(1, maxDimension / Math.max(img.width, img.height, 1));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return rawUrl;

  ctx.drawImage(img, 0, 0, width, height);
  let output = canvas.toDataURL('image/jpeg', 0.78);
  if (output.length > 360_000) {
    output = canvas.toDataURL('image/jpeg', 0.62);
  }
  return output;
}

export default function App() {
  const [data, setData] = useState<AppData>(() => loadData());
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [activeTab, setActiveTab] = useState<TabKey>(() => getInitialTabFromUrl());
  const [selectedDay, setSelectedDay] = useState<DayKey>(() => getTodayDayKey());
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  // Filters & search
  const [noteSearch, setNoteSearch] = useState<string>('');
  const [noteCategoryFilter, setNoteCategoryFilter] = useState<string>('semua');
  const [reminderStatusFilter, setReminderStatusFilter] = useState<string>('semua');
  const [reminderPriorityFilter, setReminderPriorityFilter] = useState<string>('semua');

  // Modals open flags
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [reminderModalOpen, setReminderModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [iosGuideOpen, setIosGuideOpen] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState>({
    open: false,
    title: 'Hapus Item?',
    text: 'Tindakan ini tidak dapat dibatalkan.',
    onConfirm: null,
  });

  // Schedule form state
  const [schedId, setSchedId] = useState('');
  const [schedTitle, setSchedTitle] = useState('');
  const [schedDay, setSchedDay] = useState<DayKey>(() => getTodayDayKey());
  const [schedIsBreak, setSchedIsBreak] = useState<boolean>(false);
  const [schedStart, setSchedStart] = useState('08:00');
  const [schedEnd, setSchedEnd] = useState('09:30');
  const [schedRoom, setSchedRoom] = useState('');
  const [schedInstructor, setSchedInstructor] = useState('');

  // Note form & view state
  const [expandedNoteId, setExpandedNoteId] = useState<string | null>(null);
  const [noteId, setNoteId] = useState('');
  const [noteTitle, setNoteTitle] = useState('');
  const [noteCategory, setNoteCategory] = useState<NoteCategory>('ide');
  const [noteColor, setNoteColor] = useState<NoteColor>('paper');
  const [noteContent, setNoteContent] = useState('');
  const [noteImage, setNoteImage] = useState('');
  const [noteImageLoading, setNoteImageLoading] = useState(false);
  const [lightbox, setLightbox] = useState<{ open: boolean; src: string; title: string }>({
    open: false,
    src: '',
    title: '',
  });

  // Reminder form state
  const [remId, setRemId] = useState('');
  const [remTitle, setRemTitle] = useState('');
  const [remDate, setRemDate] = useState(() => toISO(new Date()));
  const [remTime, setRemTime] = useState('09:00');
  const [remPriority, setRemPriority] = useState<Priority>('sedang');
  const [remRepeat, setRemRepeat] = useState<RepeatMode>('sekali');
  const [remNote, setRemNote] = useState('');

  // PWA & Push Notification state
  const isOnline = useOnlineStatus();
  const { canNativeInstall, isInstalled, isIOS, promptInstall } = usePWAInstall();
  const [pushStatus, setPushStatus] = useState<PushPermissionStatus>(() => getPushPermissionStatus());
  const [pushBusy, setPushBusy] = useState(false);

  // Toasts
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  // Refs for autofocus and file import
  const schedTitleRef = useRef<HTMLInputElement | null>(null);
  const noteTitleRef = useRef<HTMLInputElement | null>(null);
  const noteImageInputRef = useRef<HTMLInputElement | null>(null);
  const remTitleRef = useRef<HTMLInputElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const dataRef = useRef<AppData>(data);
  dataRef.current = data;
  const settingsRef = useRef<AppSettings>(settings);
  settingsRef.current = settings;

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 210);
  }, []);

  const showToast = useCallback(
    (
      message: string,
      options?: {
        titlePrefix?: string;
        type?: 'default' | 'reminder';
        duration?: number;
        actionLabel?: string;
        onAction?: () => void;
      }
    ) => {
      const id = uid();
      const item: ToastItem = {
        id,
        titlePrefix: options?.titlePrefix,
        message,
        type: options?.type || 'default',
        actionLabel: options?.actionLabel,
        onAction: options?.onAction,
      };
      setToasts((prev) => [...prev, item]);
      setTimeout(() => {
        dismissToast(id);
      }, options?.duration || 2600);
    },
    [dismissToast]
  );

  // Sync theme attributes & meta theme-color
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', settings.mode);
    document.documentElement.setAttribute('data-accent', settings.accent);
    const meta = document.getElementById('metaThemeColor');
    if (meta) {
      meta.setAttribute('content', settings.mode === 'dark' ? '#201E1D' : '#F1ECE3');
    }
    saveSettings(settings);
  }, [settings]);

  // Persist data to localStorage and sync active reminders & schedules to push scheduler if configured
  useEffect(() => {
    const saved = saveData(data);
    if (!saved) {
      showToast('Penyimpanan perangkat penuh. Coba hapus gambar atau catatan lama.');
    }
    void syncRemindersToBackend(data.reminders, data.schedules);
  }, [data, showToast]);

  // Escape closes lightbox first, otherwise any open modal
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightbox.open) {
          setLightbox((prev) => ({ ...prev, open: false }));
          return;
        }
        setScheduleModalOpen(false);
        setNoteModalOpen(false);
        setReminderModalOpen(false);
        setSettingsModalOpen(false);
        setIosGuideOpen(false);
        setConfirmDialog((prev) => ({ ...prev, open: false, onConfirm: null }));
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [lightbox.open]);

  // Listen for Service Worker notification clicks and FCM foreground messages
  useEffect(() => {
    const onSwMessage = (event: MessageEvent) => {
      if (event.data?.type === 'OPEN_TAB') {
        const nextTab = event.data?.tab;
        if (
          nextTab === 'beranda' ||
          nextTab === 'jadwal' ||
          nextTab === 'catatan' ||
          nextTab === 'pengingat'
        ) {
          setActiveTab(nextTab);
        }
        return;
      }
      if (event.data?.type === 'OPEN_REMINDER') {
        setActiveTab('pengingat');
      }
    };
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', onSwMessage);
    }

    let unsubscribeFcm: (() => void) | undefined;
    void subscribeForegroundMessages(({ title, body, tab, reminderId, scheduleId }) => {
      showToast(`${title}: ${body}`, {
        type: 'reminder',
        duration: 6000,
        actionLabel: tab === 'beranda' ? 'Lihat' : 'Buka',
        onAction: () => setActiveTab(tab),
      });
      void showSystemNotification({
        title,
        body,
        tag: scheduleId
          ? `skedulin-sched-${scheduleId}`
          : reminderId
          ? `skedulin-rem-${reminderId}`
          : `skedulin-fcm-${Date.now()}`,
        tab,
        reminderId,
        scheduleId,
      });
    }).then((unsub) => {
      unsubscribeFcm = unsub;
    });

    return () => {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', onSwMessage);
      }
      if (unsubscribeFcm) unsubscribeFcm();
    };
  }, [showToast]);

  // Live automatic notification checker (Jadwal sedang berlangsung & Pengingat Tugas jatuh tempo)
  const checkDueNotifications = useCallback(() => {
    const nowObj = new Date();
    const now = nowObj.getTime();
    const current = dataRef.current;
    const currentSettings = settingsRef.current;
    const todayKeyNow = getTodayDayKey();
    const todayISONow = toISO(nowObj);
    const nowMinutes = nowObj.getHours() * 60 + nowObj.getMinutes();

    // 1. Cek Pengingat Tugas yang sudah waktunya
    const dueReminders: ReminderItem[] = [];
    current.reminders.forEach((rem) => {
      if (rem.done || rem.notified) return;
      const due = new Date(`${rem.date}T${rem.time}:00`).getTime();
      if (!isNaN(due) && now >= due && now - due <= 24 * 60 * 60 * 1000) {
        dueReminders.push(rem);
      }
    });

    if (dueReminders.length > 0) {
      const dueIds = new Set(dueReminders.map((r) => r.id));
      setData((prev) => ({
        ...prev,
        reminders: prev.reminders.map((r) => (dueIds.has(r.id) ? { ...r, notified: true } : r)),
      }));

      dueReminders.forEach((rem) => {
        const bodyText = rem.note
          ? `${rem.time} · ${rem.note}`
          : `Jadwal tugas pukul ${rem.time}`;

        showToast(rem.title, {
          titlePrefix: 'Pengingat:',
          type: 'reminder',
          duration: 7000,
          actionLabel: 'Selesai',
          onAction: () => {
            setData((prev) => ({
              ...prev,
              reminders: prev.reminders.map((r) => (r.id === rem.id ? { ...r, done: true } : r)),
            }));
          },
        });

        if (currentSettings.notifyReminders !== false) {
          void showSystemNotification({
            title: `Pengingat Tugas: ${rem.title}`,
            body: bodyText,
            tag: `skedulin-rem-${rem.id}-${rem.date}T${rem.time}`,
            tab: 'pengingat',
            url: `/?tab=pengingat&reminder=${encodeURIComponent(rem.id)}`,
            reminderId: rem.id,
          });
        }
      });
    }

    // 2. Cek Jadwal (Pelajaran & Istirahat) yang sedang berlangsung
    if (currentSettings.notifySchedules !== false) {
      const notifiedMap = loadNotifiedSchedules();
      let mapChanged = false;

      current.schedules.forEach((item) => {
        if (item.day !== todayKeyNow) return;
        const startMin = toMinutes(item.start);
        const endMin = toMinutes(item.end);
        if (nowMinutes < startMin || nowMinutes >= endMin) return;

        const slotKey = `${todayISONow}T${item.start}`;
        if (notifiedMap[item.id] === slotKey) return;

        notifiedMap[item.id] = slotKey;
        mapChanged = true;

        const isBreak = isBreakSchedule(item);
        const remaining = Math.max(1, endMin - nowMinutes);
        const extra = [item.room, item.instructor].filter(Boolean).join(' · ');
        const title = isBreak
          ? `Waktu Istirahat: ${item.title}`
          : `Jadwal Berlangsung: ${item.title}`;
        const body = extra
          ? `${item.start}–${item.end} · Sisa ${remaining} menit · ${extra}`
          : `${item.start}–${item.end} · Sisa ${remaining} menit`;

        showToast(item.title, {
          titlePrefix: isBreak ? 'Istirahat:' : 'Berlangsung:',
          type: 'reminder',
          duration: 7000,
          actionLabel: 'Lihat',
          onAction: () => setActiveTab('beranda'),
        });

        void showSystemNotification({
          title,
          body,
          tag: `skedulin-sched-${item.id}-${todayISONow}`,
          tab: 'beranda',
          url: '/?tab=beranda',
          scheduleId: item.id,
        });
      });

      if (mapChanged) {
        saveNotifiedSchedules(notifiedMap);
      }
    }
  }, [showToast]);

  useEffect(() => {
    const initialTimer = setTimeout(checkDueNotifications, 1000);
    const notifInterval = setInterval(checkDueNotifications, 10000);
    const homeInterval = setInterval(() => setNowTick(Date.now()), 30000);

    const onVisibilityOrFocus = () => {
      if (!document.hidden) {
        setNowTick(Date.now());
        setPushStatus(getPushPermissionStatus());
        checkDueNotifications();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    window.addEventListener('focus', onVisibilityOrFocus);

    return () => {
      clearTimeout(initialTimer);
      clearInterval(notifInterval);
      clearInterval(homeInterval);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.removeEventListener('focus', onVisibilityOrFocus);
    };
  }, [checkDueNotifications]);

  const askDelete = (title: string, text: string, onConfirm: () => void) => {
    setConfirmDialog({ open: true, title, text, onConfirm });
  };

  /* ============================
     DERIVED DATA (HOME, JADWAL, NOTES, REMINDERS)
  ============================ */
  const nowDate = useMemo(() => new Date(nowTick), [nowTick]);
  const todayKey = useMemo(() => getTodayDayKey(), [nowTick]); // eslint-disable-line react-hooks/exhaustive-deps
  const todayISO = useMemo(() => toISO(nowDate), [nowDate]);
  const tomorrowISO = useMemo(() => addDaysISO(1), [nowTick]); // eslint-disable-line react-hooks/exhaustive-deps
  const nowMins = nowDate.getHours() * 60 + nowDate.getMinutes();

  const todaySchedules = useMemo(
    () =>
      data.schedules
        .filter((s) => s.day === todayKey)
        .sort((a, b) => a.start.localeCompare(b.start)),
    [data.schedules, todayKey]
  );

  const ongoingClass = useMemo(
    () => todaySchedules.find((s) => nowMins >= toMinutes(s.start) && nowMins < toMinutes(s.end)),
    [todaySchedules, nowMins]
  );

  const nearestClass = useMemo(() => {
    if (ongoingClass || data.schedules.length === 0) return null;
    const todayIndex = DAYS.findIndex((d) => d.key === todayKey);
    if (todayIndex === -1) return null;

    for (let offsetDays = 0; offsetDays <= 7; offsetDays++) {
      const dayObj = DAYS[(todayIndex + offsetDays) % DAYS.length];
      const daySchedules = data.schedules
        .filter((s) => s.day === dayObj.key)
        .sort((a, b) => toMinutes(a.start) - toMinutes(b.start));

      const match =
        offsetDays === 0
          ? daySchedules.find((s) => toMinutes(s.start) > nowMins)
          : daySchedules[0];

      if (match) {
        const minutesUntil = offsetDays * 1440 + toMinutes(match.start) - nowMins;
        return {
          item: match,
          offsetDays,
          dayObj,
          minutesUntil,
        };
      }
    }
    return null;
  }, [data.schedules, nowMins, ongoingClass, todayKey]);

  const homeTasks = useMemo(
    () =>
      data.reminders
        .filter((r) => {
          if (settings.homeTasks === 'today') return r.date === todayISO;
          if (settings.homeTasks === 'tomorrow') return r.date === tomorrowISO;
          return r.date === todayISO || r.date === tomorrowISO;
        })
        .sort((a, b) => {
          if (a.done !== b.done) return a.done ? 1 : -1;
          return `${a.date || ''}T${a.time || '00:00'}`.localeCompare(
            `${b.date || ''}T${b.time || '00:00'}`
          );
        }),
    [data.reminders, settings.homeTasks, todayISO, tomorrowISO]
  );

  const selectedDayObj = useMemo(
    () => DAYS.find((d) => d.key === selectedDay) || DAYS[0],
    [selectedDay]
  );

  const selectedDaySchedules = useMemo(
    () =>
      data.schedules
        .filter((s) => s.day === selectedDay)
        .sort((a, b) => a.start.localeCompare(b.start)),
    [data.schedules, selectedDay]
  );

  const filteredNotes = useMemo(() => {
    const q = noteSearch.trim().toLowerCase();
    return data.notes
      .filter((n) => {
        const matchCat = noteCategoryFilter === 'semua' || n.category === noteCategoryFilter;
        const matchQ = !q || n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q);
        return matchCat && matchQ;
      })
      .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
  }, [data.notes, noteCategoryFilter, noteSearch]);

  const reminderStats = useMemo(() => {
    const activeCount = data.reminders.filter((r) => !r.done).length;
    const doneCount = data.reminders.filter((r) => r.done).length;
    const todayCount = data.reminders.filter((r) => !r.done && r.date === todayISO).length;
    return { activeCount, doneCount, todayCount };
  }, [data.reminders, todayISO]);

  const filteredReminders = useMemo(
    () =>
      data.reminders
        .filter((r) => {
          const okStatus =
            reminderStatusFilter === 'semua' ||
            (reminderStatusFilter === 'aktif' && !r.done) ||
            (reminderStatusFilter === 'selesai' && r.done);
          const okPrio =
            reminderPriorityFilter === 'semua' || r.priority === reminderPriorityFilter;
          return okStatus && okPrio;
        })
        .sort((a, b) => {
          if (a.done !== b.done) return a.done ? 1 : -1;
          return `${a.date || ''}T${a.time || '00:00'}`.localeCompare(
            `${b.date || ''}T${b.time || '00:00'}`
          );
        }),
    [data.reminders, reminderPriorityFilter, reminderStatusFilter]
  );

  /* ============================
     MODAL OPENERS & FORM HANDLERS
  ============================ */
  const openScheduleModal = (item?: ScheduleItem) => {
    const edit = Boolean(item);
    setSchedId(edit && item ? item.id : '');
    setSchedTitle(edit && item ? item.title : '');
    setSchedDay(edit && item ? item.day : selectedDay);
    setSchedIsBreak(edit && item ? isBreakSchedule(item) : false);
    setSchedStart(edit && item ? item.start : '08:00');
    setSchedEnd(edit && item ? item.end : '09:30');
    setSchedRoom(edit && item ? item.room || '' : '');
    setSchedInstructor(edit && item ? item.instructor || '' : '');
    setScheduleModalOpen(true);
    setTimeout(() => schedTitleRef.current?.focus(), 180);
  };

  const handleScheduleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const title = schedTitle.trim();
    if (!title) return;

    const start = schedStart || '08:00';
    const end = schedEnd || '09:30';
    if (getScheduleDurationMinutes(start, end) <= 0) {
      showToast('Jam selesai harus lebih besar dari jam mulai.');
      return;
    }

    const payload: ScheduleItem = {
      id: schedId || uid(),
      day: schedDay,
      isBreak: schedIsBreak,
      start,
      end,
      title,
      room: schedRoom.trim(),
      instructor: schedInstructor.trim(),
    };

    if (schedId) {
      setData((prev) => ({
        ...prev,
        schedules: prev.schedules.map((s) => (s.id === schedId ? payload : s)),
      }));
      showToast('Jadwal berhasil diperbarui.');
    } else {
      setData((prev) => ({
        ...prev,
        schedules: [...prev.schedules, payload],
      }));
      showToast('Jadwal tetap ditambahkan.');
    }

    clearNotifiedSchedule(payload.id);
    setSelectedDay(payload.day);
    setScheduleModalOpen(false);
    setTimeout(checkDueNotifications, 250);
  };

  const openNoteModal = (note?: NoteItem) => {
    const edit = Boolean(note);
    setNoteId(edit && note ? note.id : '');
    setNoteTitle(edit && note ? note.title : '');
    setNoteCategory(edit && note ? note.category : 'ide');
    setNoteColor(edit && note ? mapNoteColor(note.color) : 'paper');
    setNoteContent(edit && note ? note.content : '');
    setNoteImage(edit && note && note.image ? note.image : '');
    setNoteImageLoading(false);
    setNoteModalOpen(true);
    setTimeout(() => noteTitleRef.current?.focus(), 180);
  };

  const handleNoteImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast('Pilih file gambar yang valid.');
      return;
    }
    setNoteImageLoading(true);
    try {
      const compressed = await compressImageToDataUrl(file);
      setNoteImage(compressed);
    } catch {
      showToast('Gagal memproses gambar. Coba file lain.');
    } finally {
      setNoteImageLoading(false);
    }
  };

  const handleNoteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const title = noteTitle.trim();
    const content = noteContent.trim();
    if (!title || !content || noteImageLoading) return;

    const cleanImage = noteImage && noteImage.startsWith('data:image/') ? noteImage : undefined;

    if (noteId) {
      setData((prev) => ({
        ...prev,
        notes: prev.notes.map((n) =>
          n.id === noteId
            ? {
                ...n,
                title,
                content,
                category: noteCategory,
                color: noteColor,
                image: cleanImage,
                updatedAt: 'Baru saja',
              }
            : n
        ),
      }));
      showToast('Catatan diperbarui.');
    } else {
      const newId = uid();
      setData((prev) => ({
        ...prev,
        notes: [
          {
            id: newId,
            title,
            content,
            category: noteCategory,
            color: noteColor,
            pinned: false,
            image: cleanImage,
            updatedAt: 'Baru saja',
          },
          ...prev.notes,
        ],
      }));
      setExpandedNoteId(null);
      showToast('Catatan tersimpan.');
    }
    setNoteModalOpen(false);
  };

  const openReminderModal = (rem?: ReminderItem) => {
    const edit = Boolean(rem);
    setRemId(edit && rem ? rem.id : '');
    setRemTitle(edit && rem ? rem.title : '');
    setRemDate(edit && rem ? rem.date : toISO(new Date()));
    setRemTime(edit && rem ? rem.time : '09:00');
    setRemPriority(edit && rem ? rem.priority : 'sedang');
    setRemRepeat(edit && rem ? rem.repeat || 'sekali' : 'sekali');
    setRemNote(edit && rem ? rem.note || '' : '');
    setReminderModalOpen(true);
    setTimeout(() => remTitleRef.current?.focus(), 180);
  };

  const handleReminderSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const title = remTitle.trim();
    if (!title) return;

    const basePayload: ReminderItem = {
      id: remId || uid(),
      title,
      date: remDate || toISO(new Date()),
      time: remTime || '09:00',
      priority: remPriority,
      repeat: remRepeat,
      note: remNote.trim(),
      done: false,
      notified: false,
    };

    if (remId) {
      setData((prev) => ({
        ...prev,
        reminders: prev.reminders.map((r) =>
          r.id === remId ? { ...basePayload, done: r.done } : r
        ),
      }));
      showToast('Pengingat diperbarui.');
    } else {
      setData((prev) => ({
        ...prev,
        reminders: [...prev.reminders, basePayload],
      }));
      showToast('Pengingat ditambahkan.');
    }
    setReminderModalOpen(false);
    setTimeout(checkDueNotifications, 250);
  };

  const toggleReminderDone = (id: string) => {
    setData((prev) => ({
      ...prev,
      reminders: prev.reminders.map((r) => (r.id === id ? { ...r, done: !r.done } : r)),
    }));
  };

  /* ============================
     SETTINGS: EXPORT / IMPORT / RESET / CLEAR / PUSH / INSTALL
  ============================ */
  const handleExportData = () => {
    try {
      const backup = {
        app: 'Skedul.In',
        version: 2,
        exportedAt: new Date().toISOString(),
        settings,
        data,
      };
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `skedulin-backup-${toISO(new Date())}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('Cadangan data berhasil diunduh.');
    } catch {
      showToast('Gagal mengekspor data.');
    }
  };

  const handleImportFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(String(ev.target?.result || ''));
        const payload = parsed.data ? parsed.data : parsed;
        if (
          !payload ||
          !Array.isArray(payload.schedules) ||
          !Array.isArray(payload.notes) ||
          !Array.isArray(payload.reminders)
        ) {
          showToast('Format file cadangan tidak sesuai.');
          return;
        }
        payload.notes.forEach((n: NoteItem) => {
          n.color = mapNoteColor(n.color);
          if (typeof n.image !== 'string' || !n.image.startsWith('data:image/')) {
            delete n.image;
          }
        });
        setData({
          schedules: payload.schedules,
          notes: payload.notes,
          reminders: payload.reminders,
        });
        if (parsed.settings) {
          setSettings((prev) => ({
            mode:
              parsed.settings.mode === 'dark' || parsed.settings.mode === 'light'
                ? parsed.settings.mode
                : prev.mode,
            accent: ['terakota', 'cobalt', 'plum', 'amber', 'grafit'].includes(parsed.settings.accent)
              ? parsed.settings.accent
              : prev.accent,
            homeTasks: ['today', 'tomorrow', 'both'].includes(parsed.settings.homeTasks)
              ? parsed.settings.homeTasks
              : prev.homeTasks,
            notifySchedules:
              typeof parsed.settings.notifySchedules === 'boolean'
                ? parsed.settings.notifySchedules
                : prev.notifySchedules,
            notifyReminders:
              typeof parsed.settings.notifyReminders === 'boolean'
                ? parsed.settings.notifyReminders
                : prev.notifyReminders,
          }));
        }
        setSettingsModalOpen(false);
        showToast('Data berhasil dipulihkan.');
      } catch {
        showToast('File JSON tidak valid.');
      }
    };
    reader.readAsText(file);
  };

  const handleEnablePush = async () => {
    if (pushBusy) return;
    setPushBusy(true);
    try {
      const result = await enablePushNotifications(data.reminders, data.schedules);
      setPushStatus(result.status);
      showToast(result.message, { duration: 4800 });
      if (result.status === 'Aktif') {
        setTimeout(checkDueNotifications, 300);
      }
    } finally {
      setPushBusy(false);
    }
  };

  const handleTestPush = async () => {
    const ok = await sendTestPushNotification();
    if (ok) {
      showToast('Notifikasi uji coba dikirim.');
    } else {
      showToast('Aktifkan izin notifikasi terlebih dahulu.');
    }
  };

  const handleInstallApp = async () => {
    if (isIOS) {
      setSettingsModalOpen(false);
      setIosGuideOpen(true);
      return;
    }
    const outcome = await promptInstall();
    if (outcome === 'accepted') {
      showToast('Skedul.In berhasil dipasang ke layar utama.');
    } else if (outcome === 'unavailable') {
      showToast('Gunakan menu browser "Tambahkan ke layar utama" untuk memasang PWA.');
    }
  };

  const homeTaskTitleMap: Record<HomeTasksMode, string> = {
    today: 'Tugas Hari Ini',
    tomorrow: 'Tugas Besok',
    both: 'Tugas Hari Ini & Besok',
  };

  const pushBadgeClass =
    pushStatus === 'Aktif'
      ? 'push-badge is-active'
      : pushStatus === 'Ditolak'
      ? 'push-badge is-denied'
      : 'push-badge is-pending';

  return (
    <>
      {/* Toast Stack */}
      <div className="toast-stack" id="toastStack" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`toast${t.type === 'reminder' ? ' reminder' : ''}${t.leaving ? ' out' : ''}`}
          >
            <div style={{ flex: 1, minWidth: 0 }}>
              {t.titlePrefix && (
                <>
                  <strong>{t.titlePrefix}</strong>{' '}
                </>
              )}
              {t.message}
            </div>
            {t.actionLabel && t.onAction && (
              <button
                type="button"
                className="toast-btn"
                onClick={() => {
                  t.onAction?.();
                  dismissToast(t.id);
                }}
              >
                {t.actionLabel}
              </button>
            )}
          </div>
        ))}
      </div>

      <div className="app-shell">
        {/* Masthead */}
        <header className="masthead">
          <div className="brand-row" style={{ gap: '11px', alignItems: 'center' }}>
            <div className="brand-logo" aria-hidden="true" style={{ padding: 0, overflow: 'hidden' }}>
              <img
                src={SKEDULIN_LOGO_DATA_URI}
                alt="Skedul.In Logo"
                style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
              />
            </div>
            <div className="brand-block">
              <div className="brand-title">
                Skedul<span className="dot-accent">.</span>In
              </div>
              <div className="brand-date" id="todayLabel">
                {formatTodayLabel(nowDate)}
              </div>
            </div>
          </div>

          <button
            className="gear-btn"
            id="btnOpenSettings"
            type="button"
            aria-label="Pengaturan"
            title="Pengaturan"
            onClick={() => {
              setPushStatus(getPushPermissionStatus());
              setSettingsModalOpen(true);
            }}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.09a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.09a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </button>
        </header>

        {!isOnline && (
          <div className="offline-banner" role="status">
            <span>Mode Offline — Data jadwal &amp; catatan tetap tersimpan di perangkat.</span>
          </div>
        )}

        {/* Desktop Navigation */}
        <nav className="desktop-nav" aria-label="Navigasi utama">
          <button
            className={`nav-btn${activeTab === 'beranda' ? ' active' : ''}`}
            type="button"
            onClick={() => setActiveTab('beranda')}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M3 10.5L12 3l9 7.5" />
              <path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5" />
            </svg>
            <span>Beranda</span>
          </button>
          <button
            className={`nav-btn${activeTab === 'jadwal' ? ' active' : ''}`}
            type="button"
            onClick={() => setActiveTab('jadwal')}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="3" y="4" width="18" height="18" rx="2" />
              <line x1="16" y1="2" x2="16" y2="6" />
              <line x1="8" y1="2" x2="8" y2="6" />
              <line x1="3" y1="10" x2="21" y2="10" />
            </svg>
            <span>Jadwal</span>
          </button>
          <button
            className={`nav-btn${activeTab === 'catatan' ? ' active' : ''}`}
            type="button"
            onClick={() => setActiveTab('catatan')}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <polyline points="14 2 14 8 20 8" />
              <line x1="8" y1="13" x2="16" y2="13" />
              <line x1="8" y1="17" x2="13" y2="17" />
            </svg>
            <span>Catatan</span>
          </button>
          <button
            className={`nav-btn${activeTab === 'pengingat' ? ' active' : ''}`}
            type="button"
            onClick={() => setActiveTab('pengingat')}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
              <path d="M13.73 21a2 2 0 0 1-3.46 0" />
            </svg>
            <span>Pengingat</span>
            {reminderStats.activeCount > 0 && (
              <span className="nav-badge" id="desktopReminderBadge">
                {reminderStats.activeCount}
              </span>
            )}
          </button>
        </nav>

        <main>
          {/* VIEW 0: BERANDA */}
          <section
            className={`view-panel${activeTab === 'beranda' ? ' active' : ''}`}
            id="view-beranda"
            aria-label="Beranda"
          >
            <div id="homeLiveCard">
              {ongoingClass ? (
                (() => {
                  const isBreak = isBreakSchedule(ongoingClass);
                  const durationText = formatScheduleDuration(ongoingClass.start, ongoingClass.end);
                  const rem = Math.max(1, toMinutes(ongoingClass.end) - nowMins);
                  const extra = [ongoingClass.room, ongoingClass.instructor].filter(Boolean);
                  return (
                    <div className={`live-card${isBreak ? ' is-break' : ''}`}>
                      <div className="live-label">
                        <span className="live-dot" />
                        <span>{isBreak ? 'Sedang Istirahat' : 'Sedang Berlangsung'}</span>
                      </div>
                      <div className="live-title">{ongoingClass.title}</div>
                      <div className="live-meta">
                        <span className="time-pill">
                          {ongoingClass.start} – {ongoingClass.end}
                        </span>
                        {isBreak && <span className="break-badge">Istirahat</span>}
                        {durationText && <span className="duration-pill">{durationText}</span>}
                        <span>Sisa {rem} menit</span>
                        {extra.length > 0 && <span>· {extra.join(' · ')}</span>}
                      </div>
                    </div>
                  );
                })()
              ) : nearestClass ? (
                (() => {
                  const { item, offsetDays, dayObj, minutesUntil } = nearestClass;
                  const isBreak = isBreakSchedule(item);
                  const durationText = formatScheduleDuration(item.start, item.end);
                  const extra = [item.room, item.instructor].filter(Boolean);
                  const labelText =
                    offsetDays === 0
                      ? 'Jadwal Terdekat · Hari Ini'
                      : offsetDays === 1
                      ? 'Jadwal Terdekat · Besok'
                      : offsetDays === 7
                      ? `Jadwal Terdekat · ${dayObj.full} Depan`
                      : `Jadwal Terdekat · ${dayObj.full}`;

                  let waitText: string;
                  if (minutesUntil < 60) {
                    waitText = `Mulai dalam ${Math.max(1, minutesUntil)} menit`;
                  } else if (minutesUntil < 24 * 60) {
                    const h = Math.floor(minutesUntil / 60);
                    const m = minutesUntil % 60;
                    waitText = `Mulai dalam ${h} jam${m ? ` ${m} mnt` : ''}`;
                  } else {
                    const days = Math.floor(minutesUntil / (24 * 60));
                    const remHours = Math.floor((minutesUntil % (24 * 60)) / 60);
                    waitText =
                      remHours > 0
                        ? `Mulai dalam ${days} hari ${remHours} jam`
                        : `Mulai dalam ${days} hari`;
                  }

                  return (
                    <div className={`live-card${isBreak ? ' is-break' : ''}`}>
                      <div className="live-label">
                        <span>{labelText}</span>
                      </div>
                      <div className="live-title">{item.title}</div>
                      <div className="live-meta">
                        <span className="time-pill">
                          {offsetDays > 0 ? `${dayObj.full} · ` : ''}
                          {item.start} – {item.end}
                        </span>
                        {isBreak && <span className="break-badge">Istirahat</span>}
                        {durationText && <span className="duration-pill">{durationText}</span>}
                        <span>{waitText}</span>
                        {extra.length > 0 && <span>· {extra.join(' · ')}</span>}
                      </div>
                    </div>
                  );
                })()
              ) : (
                <div className="live-card">
                  <div className="live-label">
                    <span>Status Saat Ini</span>
                  </div>
                  <div className="live-title">Belum ada jadwal tetap</div>
                  <div className="live-meta">
                    <span>Tambahkan mata pelajaran atau kuliah di halaman Jadwal.</span>
                  </div>
                </div>
              )}
            </div>

            <div className="home-block">
              <div className="home-block-head">
                <h2 className="home-block-title">Jadwal Hari Ini</h2>
                <button
                  className="link-btn"
                  id="homeGotoJadwal"
                  type="button"
                  onClick={() => {
                    setSelectedDay(getTodayDayKey());
                    setActiveTab('jadwal');
                  }}
                >
                  Lihat Semua
                </button>
              </div>
              <div id="homeTodaySchedule">
                {todaySchedules.length === 0 ? (
                  <div className="empty-box" style={{ padding: '20px 14px' }}>
                    <div className="empty-desc" style={{ margin: 0 }}>
                      Tidak ada mata pelajaran atau kuliah hari ini.
                    </div>
                  </div>
                ) : (
                  <div className="ledger">
                    {todaySchedules.map((item) => {
                      const isBreak = isBreakSchedule(item);
                      const durationText = formatScheduleDuration(item.start, item.end);
                      const isNow = Boolean(ongoingClass && ongoingClass.id === item.id);
                      const sub = [item.room, item.instructor].filter(Boolean);
                      const isGenericBreak = item.title.trim().toLowerCase() === 'istirahat';
                      const breakLabel = isGenericBreak
                        ? sub.join(' · ') || 'Waktu Istirahat'
                        : item.title;
                      const breakExtra = isGenericBreak ? '' : sub.join(' · ');
                      return (
                        <div
                          key={item.id}
                          className={`ledger-row${isBreak ? ' is-break' : ''}`}
                          style={!isBreak && isNow ? { background: 'var(--accent-soft)' } : undefined}
                        >
                          <div className="ledger-time">
                            <span className={`ledger-rail${isBreak ? '' : ' d-accent'}`} />
                            <span className="t-start">{item.start}</span>
                            <span className="t-end">{item.end}</span>
                            {!isBreak && durationText && <span className="t-dur">{durationText}</span>}
                          </div>
                          {isBreak ? (
                            <div className="ledger-main break-inline">
                              <span className="break-badge">Istirahat</span>
                              {isNow && <span className="kind-badge c-wajib">Berlangsung</span>}
                              <span className="ledger-title">{breakLabel}</span>
                              {durationText && <span className="break-dur">· {durationText}</span>}
                              {breakExtra && <span className="break-sub">· {breakExtra}</span>}
                            </div>
                          ) : (
                            <div className="ledger-main">
                              <div className="ledger-title">{item.title}</div>
                              {(isNow || sub.length > 0) && (
                                <div className="ledger-meta">
                                  {isNow && <span className="kind-badge c-wajib">Berlangsung</span>}
                                  {sub.length > 0 && <span>{sub.join(' · ')}</span>}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="home-block">
              <div className="home-block-head">
                <h2 className="home-block-title" id="homeTasksTitle">
                  {homeTaskTitleMap[settings.homeTasks]}
                </h2>
                <button
                  className="link-btn"
                  id="homeGotoTasks"
                  type="button"
                  onClick={() => setActiveTab('pengingat')}
                >
                  Kelola Tugas
                </button>
              </div>
              <div id="homeTasksContainer">
                {homeTasks.length === 0 ? (
                  <div className="empty-box" style={{ padding: '20px 14px' }}>
                    <div className="empty-desc" style={{ margin: 0 }}>
                      {settings.homeTasks === 'tomorrow'
                        ? 'Tidak ada tugas untuk besok.'
                        : settings.homeTasks === 'both'
                        ? 'Tidak ada tugas untuk hari ini maupun besok.'
                        : 'Tidak ada tugas untuk hari ini.'}
                    </div>
                  </div>
                ) : (
                  <div className="task-list">
                    {homeTasks.map((rem) => {
                      const prio = getMeta(PRIORITIES, rem.priority);
                      return (
                        <div key={rem.id} className={`task-row${rem.done ? ' done' : ''}`}>
                          <button
                            className="check-box"
                            type="button"
                            aria-label="Tandai selesai"
                            onClick={() => toggleReminderDone(rem.id)}
                          >
                            <CheckIcon />
                          </button>
                          <div className="task-body">
                            <div className="task-title">{rem.title}</div>
                            <div className="task-meta">
                              <span className="time-pill">
                                {readableDate(rem.date)} · {rem.time}
                              </span>
                              <span className={`kind-badge ${prio.chip}`}>{prio.label}</span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* VIEW 1: JADWAL PELAJARAN / KULIAH */}
          <section
            className={`view-panel${activeTab === 'jadwal' ? ' active' : ''}`}
            id="view-jadwal"
            aria-label="Jadwal Pelajaran dan Kuliah"
          >
            <div
              className="day-grid"
              id="dayBar"
              role="tablist"
              aria-label="Pilih hari dari Senin sampai Ahad"
            >
              {DAYS.map((day) => {
                const count = data.schedules.filter((s) => s.day === day.key).length;
                const active = selectedDay === day.key;
                return (
                  <button
                    key={day.key}
                    type="button"
                    className={`day-cell${active ? ' active' : ''}`}
                    role="tab"
                    aria-selected={active ? 'true' : 'false'}
                    aria-label={`${day.full}, ${count} jadwal`}
                    onClick={() => setSelectedDay(day.key)}
                  >
                    {day.key === todayKey && <span className="today-pip" title="Hari ini" />}
                    <span className="day-short">{day.short}</span>
                    <span className="day-num">{count}</span>
                  </button>
                );
              })}
            </div>

            <div className="section-head">
              <div>
                <h2 className="section-title" id="selectedDayTitle">
                  {selectedDayObj.full}
                  {selectedDayObj.key === todayKey ? ' — Hari Ini' : ''}
                </h2>
                <div className="section-sub" id="selectedDayMeta">
                  {selectedDaySchedules.length === 0
                    ? 'Tidak ada jadwal tetap'
                    : `${selectedDaySchedules.length} jadwal · Ketuk baris untuk edit`}
                </div>
              </div>
              <button
                className="btn-primary"
                id="btnAddSchedule"
                type="button"
                onClick={() => openScheduleModal()}
              >
                <PlusIcon />
                <span>Tambah</span>
              </button>
            </div>

            <div id="scheduleContainer">
              {selectedDaySchedules.length === 0 ? (
                <div className="empty-box">
                  <div className="empty-title">Kosong untuk {selectedDayObj.full}</div>
                  <div className="empty-desc">
                    Tambahkan mata pelajaran, kuliah, atau waktu istirahat untuk hari ini.
                  </div>
                  <button
                    className="btn-primary"
                    type="button"
                    onClick={() => openScheduleModal()}
                  >
                    Tambah Jadwal
                  </button>
                </div>
              ) : (
                <div className="ledger">
                  {selectedDaySchedules.map((item, idx) => {
                    const isBreak = isBreakSchedule(item);
                    const durationText = formatScheduleDuration(item.start, item.end);
                    const sub = [item.room, item.instructor].filter(Boolean);
                    const isGenericBreak = item.title.trim().toLowerCase() === 'istirahat';
                    const breakLabel = isGenericBreak
                      ? sub.join(' · ') || 'Waktu Istirahat'
                      : item.title;
                    const breakExtra = isGenericBreak ? '' : sub.join(' · ');
                    return (
                      <div
                        key={item.id}
                        className={`ledger-row is-clickable${isBreak ? ' is-break' : ''}`}
                        style={{ animationDelay: `${idx * 24}ms` }}
                        role="button"
                        tabIndex={0}
                        aria-label={`Edit ${item.title}`}
                        onClick={() => openScheduleModal(item)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            openScheduleModal(item);
                          }
                        }}
                      >
                        <div className="ledger-time">
                          <span className={`ledger-rail${isBreak ? '' : ' d-accent'}`} />
                          <span className="t-start">{item.start}</span>
                          <span className="t-end">{item.end}</span>
                          {!isBreak && durationText && <span className="t-dur">{durationText}</span>}
                        </div>
                        {isBreak ? (
                          <div className="ledger-main break-inline">
                            <span className="break-badge">Istirahat</span>
                            <span className="ledger-title">{breakLabel}</span>
                            {durationText && <span className="break-dur">· {durationText}</span>}
                            {breakExtra && <span className="break-sub">· {breakExtra}</span>}
                          </div>
                        ) : (
                          <div className="ledger-main">
                            <div className="ledger-title">{item.title}</div>
                            {sub.length > 0 && (
                              <div className="ledger-meta">
                                <span>{sub.join(' · ')}</span>
                              </div>
                            )}
                          </div>
                        )}
                        <div className="ledger-actions">
                          <button
                            className="icon-btn danger btn-del"
                            type="button"
                            aria-label="Hapus jadwal"
                            onClick={(e) => {
                              e.stopPropagation();
                              askDelete(
                                'Hapus Jadwal?',
                                `Hapus "${item.title}" dari jadwal tetap hari ${selectedDayObj.full}?`,
                                () => {
                                  setData((prev) => ({
                                    ...prev,
                                    schedules: prev.schedules.filter((s) => s.id !== item.id),
                                  }));
                                  showToast('Jadwal berhasil dihapus.');
                                }
                              );
                            }}
                          >
                            <TrashIcon />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* VIEW 2: CATATAN */}
          <section
            className={`view-panel${activeTab === 'catatan' ? ' active' : ''}`}
            id="view-catatan"
            aria-label="Catatan"
          >
            <div className="section-head">
              <div>
                <h2 className="section-title">Catatan</h2>
                <div className="section-sub" id="notesMeta">
                  {data.notes.length === 0
                    ? 'Belum ada catatan'
                    : `${data.notes.length} catatan tersimpan`}
                </div>
              </div>
              <button
                className="btn-primary"
                id="btnAddNote"
                type="button"
                onClick={() => openNoteModal()}
              >
                <PlusIcon />
                <span>Catatan Baru</span>
              </button>
            </div>

            <div className="filter-bar with-search">
              <div className="search-wrap">
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                >
                  <circle cx="11" cy="11" r="8" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
                <input
                  type="text"
                  className="search-input"
                  id="noteSearch"
                  placeholder="Cari judul atau isi catatan..."
                  value={noteSearch}
                  onChange={(e) => setNoteSearch(e.target.value)}
                />
              </div>
              <FloatingDropdown
                id="noteCategoryFilter"
                options={[{ value: 'semua', label: 'Semua Kategori', dot: 'd-muted' }, ...NOTE_CATS]}
                value={noteCategoryFilter}
                onChange={setNoteCategoryFilter}
              />
            </div>

            <div className="notes-grid" id="notesList">
              {filteredNotes.length === 0 ? (
                <div className="empty-box" style={{ gridColumn: '1 / -1' }}>
                  <div className="empty-title">Belum ada catatan</div>
                  <div className="empty-desc">
                    Simpan ringkasan materi, daftar tugas, atau ide penting.
                  </div>
                  <button
                    className="btn-primary"
                    type="button"
                    onClick={() => openNoteModal()}
                  >
                    Buat Catatan
                  </button>
                </div>
              ) : (
                filteredNotes.map((note, idx) => {
                  const cat = getMeta(NOTE_CATS, note.category);
                  const isExpanded = expandedNoteId === note.id;
                  const toggleExpand = () =>
                    setExpandedNoteId((prev) => (prev === note.id ? null : note.id));
                  return (
                    <article
                      key={note.id}
                      className={`note-card nbg-${mapNoteColor(note.color)}${isExpanded ? ' expanded' : ''}`}
                      style={{ animationDelay: `${idx * 30}ms` }}
                    >
                      <div
                        className="note-head"
                        role="button"
                        tabIndex={0}
                        aria-expanded={isExpanded}
                        aria-label={`${isExpanded ? 'Tutup' : 'Buka'} catatan ${note.title}`}
                        onClick={toggleExpand}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            toggleExpand();
                          }
                        }}
                      >
                        <div className="note-title-wrap">
                          <div className="note-title">{note.title}</div>
                        </div>
                        <div className="note-head-actions">
                          {note.image && (
                            <span
                              className="note-img-indicator"
                              title="Memiliki gambar"
                              aria-label="Catatan memiliki gambar"
                            >
                              <ImageIcon />
                            </span>
                          )}
                          <button
                            className={`icon-btn btn-pin${note.pinned ? ' pinned' : ''}`}
                            type="button"
                            aria-label="Sematkan catatan"
                            onClick={(e) => {
                              e.stopPropagation();
                              setData((prev) => ({
                                ...prev,
                                notes: prev.notes.map((n) =>
                                  n.id === note.id ? { ...n, pinned: !n.pinned } : n
                                ),
                              }));
                              showToast(note.pinned ? 'Semat dilepas.' : 'Catatan disematkan.');
                            }}
                          >
                            <PinIcon />
                          </button>
                          <span className="note-chevron" aria-hidden="true">
                            <ChevronDownIcon />
                          </span>
                        </div>
                      </div>
                      <div className="note-body" aria-hidden={!isExpanded}>
                        <div className="note-body-clip">
                          <div className="note-body-inner">
                            <div className="note-content">{note.content}</div>
                            {note.image && (
                              <div className="note-thumb-row">
                                <button
                                  type="button"
                                  className="note-thumb-btn"
                                  aria-label={`Perbesar gambar catatan ${note.title}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setLightbox({
                                      open: true,
                                      src: note.image!,
                                      title: note.title,
                                    });
                                  }}
                                >
                                  <img src={note.image} alt={`Lampiran ${note.title}`} />
                                </button>
                                <span className="note-thumb-hint">Ketuk untuk memperbesar</span>
                              </div>
                            )}
                            <div className="note-foot">
                              <span className={`kind-badge ${cat.chip}`}>{cat.label}</span>
                              <div className="note-foot-right">
                                <span className="note-foot-date">
                                  {note.updatedAt || 'Hari ini'}
                                </span>
                                <button
                                  className="icon-btn"
                                  type="button"
                                  aria-label="Edit catatan"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openNoteModal(note);
                                  }}
                                >
                                  <EditIcon />
                                </button>
                                <button
                                  className="icon-btn danger btn-del"
                                  type="button"
                                  aria-label="Hapus catatan"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    askDelete(
                                      'Hapus Catatan?',
                                      `Hapus catatan "${note.title}"?`,
                                      () => {
                                        setData((prev) => ({
                                          ...prev,
                                          notes: prev.notes.filter((n) => n.id !== note.id),
                                        }));
                                        setExpandedNoteId((prev) =>
                                          prev === note.id ? null : prev
                                        );
                                        showToast('Catatan berhasil dihapus.');
                                      }
                                    );
                                  }}
                                >
                                  <TrashIcon />
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          </section>

          {/* VIEW 3: PENGINGAT TUGAS */}
          <section
            className={`view-panel${activeTab === 'pengingat' ? ' active' : ''}`}
            id="view-pengingat"
            aria-label="Pengingat Tugas"
          >
            <div className="section-head">
              <div>
                <h2 className="section-title">Pengingat Tugas</h2>
                <div className="section-sub" id="remindersMeta">
                  {reminderStats.activeCount === 0
                    ? 'Semua tugas selesai'
                    : `${reminderStats.activeCount} tugas aktif menunggu`}
                </div>
              </div>
              <button
                className="btn-primary"
                id="btnAddReminder"
                type="button"
                onClick={() => openReminderModal()}
              >
                <PlusIcon />
                <span>Tugas Baru</span>
              </button>
            </div>

            <div className="stats-row">
              <div className="stat-cell">
                <div className="stat-num accent" id="statActive">
                  {reminderStats.activeCount}
                </div>
                <div className="stat-lbl">Aktif</div>
              </div>
              <div className="stat-cell">
                <div className="stat-num amber" id="statToday">
                  {reminderStats.todayCount}
                </div>
                <div className="stat-lbl">Hari Ini</div>
              </div>
              <div className="stat-cell">
                <div className="stat-num" id="statDone">
                  {reminderStats.doneCount}
                </div>
                <div className="stat-lbl">Selesai</div>
              </div>
            </div>

            <div className="filter-bar">
              <FloatingDropdown
                id="reminderStatusFilter"
                options={[
                  { value: 'semua', label: 'Semua Status', dot: 'd-muted' },
                  { value: 'aktif', label: 'Aktif', dot: 'd-accent' },
                  { value: 'selesai', label: 'Selesai', dot: 'd-cobalt' },
                ]}
                value={reminderStatusFilter}
                onChange={setReminderStatusFilter}
              />
              <FloatingDropdown
                id="reminderPriorityFilter"
                options={[{ value: 'semua', label: 'Semua Prioritas', dot: 'd-muted' }, ...PRIORITIES]}
                value={reminderPriorityFilter}
                onChange={setReminderPriorityFilter}
              />
            </div>

            <div id="remindersContainer">
              {filteredReminders.length === 0 ? (
                <div className="empty-box">
                  <div className="empty-title">Tidak ada pengingat tugas</div>
                  <div className="empty-desc">
                    Tambahkan tenggat tugas agar selalu teringat tepat waktu.
                  </div>
                  <button
                    className="btn-primary"
                    type="button"
                    onClick={() => openReminderModal()}
                  >
                    Tambah Tugas
                  </button>
                </div>
              ) : (
                <div className="task-list">
                  {filteredReminders.map((rem, idx) => {
                    const prio = getMeta(PRIORITIES, rem.priority);
                    const rep = getMeta(REPEATS, rem.repeat || 'sekali');
                    const due = new Date(`${rem.date || todayISO}T${rem.time || '00:00'}:00`);
                    const isOverdue = !rem.done && due.getTime() < nowDate.getTime();
                    const isToday = !rem.done && !isOverdue && rem.date === todayISO;
                    return (
                      <div
                        key={rem.id}
                        className={`task-row${rem.done ? ' done' : ''}`}
                        style={{ animationDelay: `${idx * 30}ms` }}
                      >
                        <button
                          className="check-box"
                          type="button"
                          aria-label="Tandai selesai"
                          onClick={() => toggleReminderDone(rem.id)}
                        >
                          <CheckIcon />
                        </button>
                        <div className="task-body">
                          <div className="task-title">{rem.title}</div>
                          <div className="task-meta">
                            <span
                              className={`time-pill${
                                isOverdue ? ' overdue' : isToday ? ' today' : ''
                              }`}
                            >
                              {readableDate(rem.date)} · {rem.time}
                              {isOverdue ? ' (Lewat)' : ''}
                            </span>
                            <span className={`kind-badge ${prio.chip}`}>{prio.label}</span>
                            {rem.repeat && rem.repeat !== 'sekali' && (
                              <span className="time-pill">{rep.label}</span>
                            )}
                          </div>
                          {rem.note && <div className="task-note">{rem.note}</div>}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '2px', flexShrink: 0 }}>
                          <button
                            className="icon-btn btn-edit"
                            type="button"
                            aria-label="Edit tugas"
                            onClick={() => openReminderModal(rem)}
                          >
                            <EditIcon />
                          </button>
                          <button
                            className="icon-btn danger btn-del"
                            type="button"
                            aria-label="Hapus tugas"
                            onClick={() =>
                              askDelete('Hapus Pengingat?', `Hapus tugas "${rem.title}"?`, () => {
                                setData((prev) => ({
                                  ...prev,
                                  reminders: prev.reminders.filter((r) => r.id !== rem.id),
                                }));
                                showToast('Pengingat tugas dihapus.');
                              })
                            }
                          >
                            <TrashIcon />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        </main>
      </div>

      {/* Mobile Bottom Dock */}
      <nav className="mobile-nav" aria-label="Navigasi bawah">
        <button
          className={`nav-btn${activeTab === 'beranda' ? ' active' : ''}`}
          type="button"
          onClick={() => setActiveTab('beranda')}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M3 10.5L12 3l9 7.5" />
            <path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5" />
          </svg>
          <span>Beranda</span>
        </button>
        <button
          className={`nav-btn${activeTab === 'jadwal' ? ' active' : ''}`}
          type="button"
          onClick={() => setActiveTab('jadwal')}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="3" y="4" width="18" height="18" rx="2" />
            <line x1="16" y1="2" x2="16" y2="6" />
            <line x1="8" y1="2" x2="8" y2="6" />
            <line x1="3" y1="10" x2="21" y2="10" />
          </svg>
          <span>Jadwal</span>
        </button>
        <button
          className={`nav-btn${activeTab === 'catatan' ? ' active' : ''}`}
          type="button"
          onClick={() => setActiveTab('catatan')}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
            <polyline points="14 2 14 8 20 8" />
            <line x1="8" y1="13" x2="16" y2="13" />
            <line x1="8" y1="17" x2="13" y2="17" />
          </svg>
          <span>Catatan</span>
        </button>
        <button
          className={`nav-btn${activeTab === 'pengingat' ? ' active' : ''}`}
          type="button"
          onClick={() => setActiveTab('pengingat')}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
            <path d="M13.73 21a2 2 0 0 1-3.46 0" />
          </svg>
          <span>Pengingat</span>
          {reminderStats.activeCount > 0 && (
            <span className="nav-badge" id="mobileReminderBadge">
              {reminderStats.activeCount}
            </span>
          )}
        </button>
      </nav>

      {/* Modal: Jadwal */}
      <div
        className={`modal-backdrop${scheduleModalOpen ? ' open' : ''}`}
        id="modalSchedule"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modalScheduleTitle"
        onClick={(e) => {
          if (e.target === e.currentTarget) setScheduleModalOpen(false);
        }}
      >
        <div className="modal-sheet">
          <div className="sheet-grip" />
          <div className="modal-head">
            <h3 className="modal-title" id="modalScheduleTitle">
              {schedId ? 'Edit Mata Pelajaran / Kuliah' : 'Tambah Mata Pelajaran / Kuliah'}
            </h3>
            <button
              className="icon-btn"
              type="button"
              aria-label="Tutup"
              onClick={() => setScheduleModalOpen(false)}
            >
              <CloseIcon />
            </button>
          </div>
          <form id="formSchedule" className="form-stack" onSubmit={handleScheduleSubmit}>
            <div>
              <label className="field-lbl" htmlFor="schedTitle">
                {schedIsBreak ? 'Nama Waktu Istirahat' : 'Mata Pelajaran / Kuliah'}
              </label>
              <input
                ref={schedTitleRef}
                className="field-input"
                id="schedTitle"
                type="text"
                placeholder={
                  schedIsBreak
                    ? 'Contoh: Istirahat & Sholat Dzuhur'
                    : 'Contoh: Algoritma & Pemrograman'
                }
                value={schedTitle}
                onChange={(e) => setSchedTitle(e.target.value)}
                required
              />
            </div>
            <div className="form-2">
              <div>
                <label className="field-lbl">Hari</label>
                <FloatingDropdown
                  id="schedDayDropdown"
                  options={DAYS.map((d) => ({ value: d.key, label: d.full, dot: 'd-accent' }))}
                  value={schedDay}
                  onChange={(v) => setSchedDay(v as DayKey)}
                />
              </div>
              <div>
                <label className="field-lbl">Kategori Slot</label>
                <div className="mode-switch">
                  <button
                    type="button"
                    className={`mode-opt${!schedIsBreak ? ' active' : ''}`}
                    onClick={() => setSchedIsBreak(false)}
                  >
                    Pelajaran
                  </button>
                  <button
                    type="button"
                    className={`mode-opt break-opt${schedIsBreak ? ' active' : ''}`}
                    onClick={() => setSchedIsBreak(true)}
                  >
                    Istirahat
                  </button>
                </div>
              </div>
            </div>
            <div className="form-2">
              <div>
                <label className="field-lbl" htmlFor="schedStart">
                  Mulai
                </label>
                <input
                  className="field-input mono"
                  id="schedStart"
                  type="time"
                  value={schedStart}
                  onChange={(e) => setSchedStart(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="field-lbl" htmlFor="schedEnd">
                  Selesai
                </label>
                <input
                  className="field-input mono"
                  id="schedEnd"
                  type="time"
                  value={schedEnd}
                  onChange={(e) => setSchedEnd(e.target.value)}
                  required
                />
              </div>
            </div>
            {(() => {
              const mins = getScheduleDurationMinutes(schedStart, schedEnd);
              return (
                <div className={`duration-preview${mins <= 0 ? ' is-invalid' : ''}`}>
                  <span>Durasi Waktu</span>
                  <strong>
                    {mins > 0 ? `${mins} menit` : 'Jam selesai harus setelah jam mulai'}
                  </strong>
                </div>
              );
            })()}
            <div className="form-2">
              <div>
                <label className="field-lbl" htmlFor="schedRoom">
                  {schedIsBreak ? 'Lokasi (opsional)' : 'Ruang / Kelas'}
                </label>
                <input
                  className="field-input"
                  id="schedRoom"
                  type="text"
                  placeholder={schedIsBreak ? 'Contoh: Kantin / Musholla' : 'Contoh: R. 204'}
                  value={schedRoom}
                  onChange={(e) => setSchedRoom(e.target.value)}
                />
              </div>
              <div>
                <label className="field-lbl" htmlFor="schedInstructor">
                  {schedIsBreak ? 'Keterangan (opsional)' : 'Dosen / Guru'}
                </label>
                <input
                  className="field-input"
                  id="schedInstructor"
                  type="text"
                  placeholder={schedIsBreak ? 'Contoh: Sholat berjamaah' : 'Contoh: Bu Rina'}
                  value={schedInstructor}
                  onChange={(e) => setSchedInstructor(e.target.value)}
                />
              </div>
            </div>
            <div className="modal-foot">
              <button
                className="btn-secondary"
                type="button"
                onClick={() => setScheduleModalOpen(false)}
              >
                Batal
              </button>
              <button className="btn-primary" type="submit">
                Simpan
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Modal: Catatan */}
      <div
        className={`modal-backdrop${noteModalOpen ? ' open' : ''}`}
        id="modalNote"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modalNoteTitle"
        onClick={(e) => {
          if (e.target === e.currentTarget) setNoteModalOpen(false);
        }}
      >
        <div className="modal-sheet">
          <div className="sheet-grip" />
          <div className="modal-head">
            <h3 className="modal-title" id="modalNoteTitle">
              {noteId ? 'Edit Catatan' : 'Catatan Baru'}
            </h3>
            <button
              className="icon-btn"
              type="button"
              aria-label="Tutup"
              onClick={() => setNoteModalOpen(false)}
            >
              <CloseIcon />
            </button>
          </div>
          <form id="formNote" className="form-stack" onSubmit={handleNoteSubmit}>
            <div>
              <label className="field-lbl" htmlFor="noteTitle">
                Judul
              </label>
              <input
                ref={noteTitleRef}
                className="field-input"
                id="noteTitle"
                type="text"
                placeholder="Judul catatan..."
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                required
              />
            </div>
            <div className="form-2">
              <div>
                <label className="field-lbl">Kategori</label>
                <FloatingDropdown
                  id="noteCategoryDropdown"
                  options={NOTE_CATS}
                  value={noteCategory}
                  onChange={(v) => setNoteCategory(v as NoteCategory)}
                />
              </div>
              <div>
                <label className="field-lbl">Warna Kertas</label>
                <div className="swatch-row">
                  {NOTE_SWATCHES.map((s) => (
                    <button
                      key={s.color}
                      type="button"
                      className={`swatch-btn${noteColor === s.color ? ' active' : ''}`}
                      style={{ background: s.varBg }}
                      aria-label={s.aria}
                      onClick={() => setNoteColor(s.color)}
                    />
                  ))}
                </div>
              </div>
            </div>
            <div>
              <label className="field-lbl" htmlFor="noteContent">
                Isi Catatan
              </label>
              <textarea
                className="field-textarea"
                id="noteContent"
                placeholder="Tulis poin kuliah, ringkasan, atau ide..."
                value={noteContent}
                onChange={(e) => setNoteContent(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="field-lbl">Gambar Kecil (Opsional)</label>
              <input
                ref={noteImageInputRef}
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={handleNoteImageChange}
              />
              <div className={`note-image-picker${noteImage ? ' has-image' : ''}`}>
                {noteImage ? (
                  <>
                    <button
                      type="button"
                      className="note-modal-thumb"
                      aria-label="Pratinjau gambar catatan"
                      onClick={() =>
                        setLightbox({
                          open: true,
                          src: noteImage,
                          title: noteTitle.trim() || 'Pratinjau Gambar',
                        })
                      }
                    >
                      <img src={noteImage} alt="Pratinjau lampiran catatan" />
                    </button>
                    <div className="note-image-meta">
                      <span className="note-image-label">Gambar terlampir</span>
                      <span className="note-image-sub">Ketuk gambar untuk memperbesar</span>
                    </div>
                    <div className="note-image-actions">
                      <button
                        type="button"
                        className="note-img-action-btn"
                        disabled={noteImageLoading}
                        onClick={() => noteImageInputRef.current?.click()}
                      >
                        Ganti
                      </button>
                      <button
                        type="button"
                        className="note-img-action-btn danger"
                        onClick={() => setNoteImage('')}
                      >
                        Hapus
                      </button>
                    </div>
                  </>
                ) : (
                  <button
                    type="button"
                    className="note-image-add-btn"
                    disabled={noteImageLoading}
                    onClick={() => noteImageInputRef.current?.click()}
                  >
                    <ImageIcon />
                    <span>
                      {noteImageLoading ? 'Memproses gambar...' : 'Tambah gambar kecil'}
                    </span>
                  </button>
                )}
              </div>
            </div>
            <div className="modal-foot">
              <button
                className="btn-secondary"
                type="button"
                onClick={() => setNoteModalOpen(false)}
              >
                Batal
              </button>
              <button className="btn-primary" type="submit" disabled={noteImageLoading}>
                Simpan
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Modal: Pengingat Tugas */}
      <div
        className={`modal-backdrop${reminderModalOpen ? ' open' : ''}`}
        id="modalReminder"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modalReminderTitle"
        onClick={(e) => {
          if (e.target === e.currentTarget) setReminderModalOpen(false);
        }}
      >
        <div className="modal-sheet">
          <div className="sheet-grip" />
          <div className="modal-head">
            <h3 className="modal-title" id="modalReminderTitle">
              {remId ? 'Edit Pengingat' : 'Pengingat Baru'}
            </h3>
            <button
              className="icon-btn"
              type="button"
              aria-label="Tutup"
              onClick={() => setReminderModalOpen(false)}
            >
              <CloseIcon />
            </button>
          </div>
          <form id="formReminder" className="form-stack" onSubmit={handleReminderSubmit}>
            <div>
              <label className="field-lbl" htmlFor="remTitle">
                Nama Tugas
              </label>
              <input
                ref={remTitleRef}
                className="field-input"
                id="remTitle"
                type="text"
                placeholder="Contoh: Kumpulkan tugas Basis Data"
                value={remTitle}
                onChange={(e) => setRemTitle(e.target.value)}
                required
              />
            </div>
            <div className="form-2">
              <div>
                <label className="field-lbl" htmlFor="remDate">
                  Tanggal
                </label>
                <input
                  className="field-input mono"
                  id="remDate"
                  type="date"
                  value={remDate}
                  onChange={(e) => setRemDate(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="field-lbl" htmlFor="remTime">
                  Jam
                </label>
                <input
                  className="field-input mono"
                  id="remTime"
                  type="time"
                  value={remTime}
                  onChange={(e) => setRemTime(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="form-2">
              <div>
                <label className="field-lbl">Prioritas</label>
                <FloatingDropdown
                  id="remPriorityDropdown"
                  options={PRIORITIES}
                  value={remPriority}
                  onChange={(v) => setRemPriority(v as Priority)}
                />
              </div>
              <div>
                <label className="field-lbl">Pengulangan</label>
                <FloatingDropdown
                  id="remRepeatDropdown"
                  options={REPEATS}
                  value={remRepeat}
                  onChange={(v) => setRemRepeat(v as RepeatMode)}
                />
              </div>
            </div>
            <div>
              <label className="field-lbl" htmlFor="remNote">
                Keterangan (opsional)
              </label>
              <input
                className="field-input"
                id="remNote"
                type="text"
                placeholder="Detail singkat tugas..."
                value={remNote}
                onChange={(e) => setRemNote(e.target.value)}
              />
            </div>
            <div className="modal-foot">
              <button
                className="btn-secondary"
                type="button"
                onClick={() => setReminderModalOpen(false)}
              >
                Batal
              </button>
              <button className="btn-primary" type="submit">
                Simpan
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Modal: Konfirmasi Hapus */}
      <div
        className={`modal-backdrop${confirmDialog.open ? ' open' : ''}`}
        id="modalConfirm"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modalConfirmTitle"
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            setConfirmDialog((prev) => ({ ...prev, open: false, onConfirm: null }));
          }
        }}
      >
        <div className="modal-sheet">
          <div className="sheet-grip" />
          <div className="modal-head">
            <h3 className="modal-title" id="modalConfirmTitle">
              {confirmDialog.title}
            </h3>
          </div>
          <p
            style={{ margin: '0 0 18px', fontSize: '0.9rem', color: 'var(--text-secondary)' }}
            id="modalConfirmText"
          >
            {confirmDialog.text}
          </p>
          <div className="modal-foot" style={{ borderTop: 'none', paddingTop: 0, marginTop: 0 }}>
            <button
              className="btn-secondary"
              type="button"
              onClick={() =>
                setConfirmDialog((prev) => ({ ...prev, open: false, onConfirm: null }))
              }
            >
              Batal
            </button>
            <button
              className="btn-danger"
              id="btnConfirmDelete"
              type="button"
              onClick={() => {
                confirmDialog.onConfirm?.();
                setConfirmDialog((prev) => ({ ...prev, open: false, onConfirm: null }));
              }}
            >
              Hapus
            </button>
          </div>
        </div>
      </div>

      {/* Modal: Pengaturan */}
      <div
        className={`modal-backdrop${settingsModalOpen ? ' open' : ''}`}
        id="modalSettings"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modalSettingsTitle"
        onClick={(e) => {
          if (e.target === e.currentTarget) setSettingsModalOpen(false);
        }}
      >
        <div className="modal-sheet">
          <div className="sheet-grip" />
          <div className="modal-head">
            <h3 className="modal-title" id="modalSettingsTitle">
              Pengaturan
            </h3>
            <button
              className="icon-btn"
              type="button"
              aria-label="Tutup"
              onClick={() => setSettingsModalOpen(false)}
            >
              <CloseIcon />
            </button>
          </div>
          <div className="form-stack">
            <div>
              <label className="field-lbl">Mode Tampilan</label>
              <div className="mode-switch">
                <button
                  type="button"
                  className={`mode-opt${settings.mode === 'light' ? ' active' : ''}`}
                  data-mode="light"
                  onClick={() => setSettings((prev) => ({ ...prev, mode: 'light' }))}
                >
                  Cerah
                </button>
                <button
                  type="button"
                  className={`mode-opt${settings.mode === 'dark' ? ' active' : ''}`}
                  data-mode="dark"
                  onClick={() => setSettings((prev) => ({ ...prev, mode: 'dark' }))}
                >
                  Gelap
                </button>
              </div>
            </div>

            <div>
              <label className="field-lbl">Warna Aksen Tema</label>
              <div className="accent-grid" id="accentGrid">
                {ACCENT_OPTIONS.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    className={`accent-opt${settings.accent === opt.key ? ' active' : ''}`}
                    data-accent-pick={opt.key}
                    onClick={() =>
                      setSettings((prev) => ({ ...prev, accent: opt.key as AccentKey }))
                    }
                  >
                    <span className="accent-chip" style={{ background: opt.color }} />
                    <span>{opt.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="field-lbl">Tugas di Beranda</label>
              <FloatingDropdown
                id="settingHomeTasksDropdown"
                options={HOME_TASK_OPTIONS}
                value={settings.homeTasks}
                onChange={(val) =>
                  setSettings((prev) => ({ ...prev, homeTasks: val as HomeTasksMode }))
                }
              />
            </div>

            <div className="settings-divider" />

            {/* Notifikasi Push Otomatis (Jadwal & Tugas) */}
            <div>
              <label className="field-lbl">Notifikasi Otomatis (Jadwal &amp; Tugas)</label>
              <div className="push-card">
                <div className="push-status-row">
                  <span className="push-status-label">Status Izin Notifikasi</span>
                  <span className={pushBadgeClass} id="pushPermissionStatus">
                    {pushStatus}
                  </span>
                </div>
                <div className="push-toggle-grid">
                  <label className="push-toggle-item">
                    <span>Jadwal berlangsung</span>
                    <input
                      type="checkbox"
                      checked={settings.notifySchedules}
                      onChange={(e) => {
                        const next = e.target.checked;
                        setSettings((prev) => ({ ...prev, notifySchedules: next }));
                        if (next) setTimeout(checkDueNotifications, 250);
                      }}
                    />
                  </label>
                  <label className="push-toggle-item">
                    <span>Pengingat tugas</span>
                    <input
                      type="checkbox"
                      checked={settings.notifyReminders}
                      onChange={(e) => {
                        const next = e.target.checked;
                        setSettings((prev) => ({ ...prev, notifyReminders: next }));
                        if (next) setTimeout(checkDueNotifications, 250);
                      }}
                    />
                  </label>
                </div>
                <div className="push-actions-row">
                  <button
                    type="button"
                    className={pushStatus === 'Aktif' ? 'btn-secondary' : 'btn-primary'}
                    id="btnEnablePush"
                    disabled={pushBusy || pushStatus === 'Tidak Didukung'}
                    onClick={handleEnablePush}
                  >
                    <BellSmallIcon />
                    <span>
                      {pushBusy
                        ? 'Mengaktifkan...'
                        : pushStatus === 'Aktif'
                        ? isFcmConfigured()
                          ? 'Perbarui Token Push'
                          : 'Izin Notifikasi Aktif'
                        : 'Aktifkan Push Notification'}
                    </span>
                  </button>
                  {pushStatus === 'Aktif' && (
                    <button
                      type="button"
                      className="btn-secondary"
                      id="btnTestPush"
                      onClick={handleTestPush}
                    >
                      Tes Notifikasi
                    </button>
                  )}
                </div>
                <div className="settings-hint">
                  {pushStatus === 'Ditolak'
                    ? 'Izin notifikasi diblokir. Buka pengaturan situs browser Android/Chrome Anda untuk mengizinkan notifikasi.'
                    : isFcmConfigured() && isBackendConfigured()
                    ? 'Notifikasi jadwal & tugas otomatis dikirim saat aplikasi dibuka maupun saat browser ditutup.'
                    : 'Notifikasi jadwal & tugas berjalan otomatis di perangkat ini saat aplikasi dibuka atau berjalan di latar belakang. Untuk push saat browser ditutup penuh, isi kredensial FCM & URL backend penjadwal di src/fcm.ts.'}
                </div>
              </div>
            </div>

            {/* Pemasangan PWA (tersembunyi otomatis bila sudah mode standalone) */}
            {!isInstalled && (canNativeInstall || isIOS) && (
              <div>
                <label className="field-lbl">Aplikasi di Perangkat (PWA)</label>
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ width: '100%' }}
                  id="btnInstallPWA"
                  onClick={handleInstallApp}
                >
                  <InstallIcon />
                  <span>Pasang ke Layar Utama</span>
                </button>
                <div className="settings-hint">
                  Buka Skedul.In langsung dari layar utama tanpa bilah alamat browser.
                </div>
              </div>
            )}

            <div className="settings-divider" />

            <div>
              <label className="field-lbl">Cadangkan &amp; Pulihkan Data</label>
              <div className="data-btn-row">
                <button
                  type="button"
                  className="btn-secondary"
                  id="btnExportData"
                  onClick={handleExportData}
                >
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.1"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="7 10 12 15 17 10" />
                    <line x1="12" y1="15" x2="12" y2="3" />
                  </svg>
                  <span>Ekspor JSON</span>
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  id="btnImportData"
                  onClick={() => {
                    if (importInputRef.current) {
                      importInputRef.current.value = '';
                      importInputRef.current.click();
                    }
                  }}
                >
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.1"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="17 8 12 3 7 8" />
                    <line x1="12" y1="3" x2="12" y2="15" />
                  </svg>
                  <span>Impor JSON</span>
                </button>
              </div>
              <input
                ref={importInputRef}
                type="file"
                id="importFileInput"
                accept=".json,application/json"
                style={{ display: 'none' }}
                onChange={handleImportFileChange}
              />
              <div className="settings-hint">
                Simpan cadangan jadwal, catatan, dan pengingat langsung ke perangkat Anda.
              </div>
            </div>

            <div>
              <label className="field-lbl">Kelola Data Awal</label>
              <div className="data-btn-row">
                <button
                  type="button"
                  className="btn-secondary"
                  id="btnResetSample"
                  onClick={() => {
                    setSettingsModalOpen(false);
                    askDelete(
                      'Ulang ke Data Contoh?',
                      'Seluruh jadwal, catatan, dan pengingat saat ini akan diganti dengan data contoh bawaan.',
                      () => {
                        setData(getDefaultData());
                        showToast('Data dikembalikan ke contoh.');
                      }
                    );
                  }}
                >
                  Ulang ke Contoh
                </button>
                <button
                  type="button"
                  className="btn-ghost-danger"
                  id="btnClearAll"
                  onClick={() => {
                    setSettingsModalOpen(false);
                    askDelete(
                      'Kosongkan Semua Data?',
                      'Semua jadwal pelajaran/kuliah, catatan, dan pengingat akan dihapus. Disarankan ekspor cadangan terlebih dahulu.',
                      () => {
                        setData({ schedules: [], notes: [], reminders: [] });
                        showToast('Semua data telah dikosongkan.');
                      }
                    );
                  }}
                >
                  Kosongkan Semua
                </button>
              </div>
            </div>
          </div>
          <div className="modal-foot">
            <button
              className="btn-primary"
              type="button"
              onClick={() => setSettingsModalOpen(false)}
            >
              Selesai
            </button>
          </div>
        </div>
      </div>

      {/* Modal: Panduan Pasang iOS Safari */}
      <div
        className={`modal-backdrop${iosGuideOpen ? ' open' : ''}`}
        id="modalIOSInstall"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modalIOSTitle"
        onClick={(e) => {
          if (e.target === e.currentTarget) setIosGuideOpen(false);
        }}
      >
        <div className="modal-sheet">
          <div className="sheet-grip" />
          <div className="modal-head">
            <h3 className="modal-title" id="modalIOSTitle">
              Pasang Skedul.In di iPhone / iPad
            </h3>
            <button
              className="icon-btn"
              type="button"
              aria-label="Tutup"
              onClick={() => setIosGuideOpen(false)}
            >
              <CloseIcon />
            </button>
          </div>
          <ol className="ios-steps">
            <li>
              Ketuk ikon <strong>Bagikan (Share)</strong> pada bilah Safari di bagian bawah layar.
            </li>
            <li>
              Gulir ke bawah dan pilih <strong>Tambahkan ke Layar Utama (Add to Home Screen)</strong>.
            </li>
            <li>
              Ketuk <strong>Tambah (Add)</strong> di pojok kanan atas untuk membuka Skedul.In
              sebagai aplikasi mandiri.
            </li>
          </ol>
          <div className="modal-foot" style={{ borderTop: 'none', paddingTop: 0, marginTop: 0 }}>
            <button
              className="btn-primary"
              type="button"
              onClick={() => setIosGuideOpen(false)}
            >
              Mengerti
            </button>
          </div>
        </div>
      </div>

      {/* Lightbox: Perbesar Gambar Catatan */}
      <div
        className={`lightbox-backdrop${lightbox.open ? ' open' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={lightbox.title || 'Pratinjau gambar'}
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            setLightbox((prev) => ({ ...prev, open: false }));
          }
        }}
      >
        <div className="lightbox-dialog">
          <div className="lightbox-head">
            <span className="lightbox-title">{lightbox.title}</span>
            <button
              type="button"
              className="lightbox-close"
              aria-label="Tutup gambar"
              onClick={() => setLightbox((prev) => ({ ...prev, open: false }))}
            >
              <CloseIcon />
            </button>
          </div>
          {lightbox.src && (
            <div className="lightbox-frame">
              <img src={lightbox.src} alt={lightbox.title || 'Gambar catatan'} />
            </div>
          )}
        </div>
      </div>
    </>
  );
}

/* ============================
   INLINE SVG ICONS (EXACT MATCH)
============================ */
function PlusIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.6"
      strokeLinecap="round"
    >
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
    >
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="3.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

function EditIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
      <path d="M10 11v6M14 11v6" />
      <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
    </svg>
  );
}

function PinIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 17v5" />
      <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 1 1 0 0 0 1-1V4a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v1a1 1 0 0 0 1 1 1 1 0 0 1 1 1z" />
    </svg>
  );
}

function BellSmallIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  );
}

function InstallIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="5" y="2" width="14" height="20" rx="2" ry="2" />
      <line x1="12" y1="18" x2="12.01" y2="18" />
    </svg>
  );
}

function ImageIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
      <circle cx="8.5" cy="8.5" r="1.5" />
      <polyline points="21 15 16 10 5 21" />
    </svg>
  );
}

function ChevronDownIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <polyline points="6 9 12 15 18 9" />
    </svg>
  );
}
