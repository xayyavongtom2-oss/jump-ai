import { CountingMethod, UserSettings, WorkoutMode, WorkoutSession } from '../types/workout';

const SESSIONS_KEY = 'skippulse_sessions_v1';
const SETTINGS_KEY = 'skippulse_settings_v1';

export const DEFAULT_SETTINGS: UserSettings = {
  weightKg: 65,
  dailyJumpGoal: 500,
  soundEnabled: true,
  defaultCountingMethod: 'manual',
  cameraSensitivity: 55,
  cameraFacing: 'user',
  micSensitivity: 45,
  motionSensitivity: 17,
  cadenceBpm: 120,
};

export function loadSettings(): UserSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<UserSettings>;
    return { ...DEFAULT_SETTINGS, ...parsed };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: UserSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSessions(): WorkoutSession[] {
  try {
    const raw = localStorage.getItem(SESSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.sort(
      (a: WorkoutSession, b: WorkoutSession) =>
        new Date(b.dateISO).getTime() - new Date(a.dateISO).getTime()
    );
  } catch {
    return [];
  }
}

export function saveSessions(sessions: WorkoutSession[]): void {
  try {
    localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Estimates calories burned using MET values for rope jumping:
 * <100 RPM: ~8.8 MET
 * 100-120 RPM: ~11.8 MET
 * >120 RPM: ~12.3 MET
 */
export function estimateCalories(
  weightKg: number,
  activeSeconds: number,
  avgRpm: number
): number {
  if (activeSeconds <= 0 || weightKg <= 0) return 0;
  let met = 11.0;
  if (avgRpm > 0 && avgRpm < 100) met = 8.8;
  else if (avgRpm >= 100 && avgRpm <= 125) met = 11.8;
  else if (avgRpm > 125) met = 12.3;

  const hours = activeSeconds / 3600;
  return Math.round(met * weightKg * hours * 10) / 10;
}

export function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatDurationThai(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs} ชม. ${mins} นาที`;
  }
  if (mins > 0) {
    return `${mins} นาที ${secs} วิ`;
  }
  return `${secs} วินาที`;
}

export function getLocalDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function calculateStreakDays(sessions: WorkoutSession[]): number {
  if (sessions.length === 0) return 0;
  const activeDays = new Set(
    sessions.map((s) => getLocalDayKey(new Date(s.dateISO)))
  );

  const today = new Date();
  const todayKey = getLocalDayKey(today);
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const yesterdayKey = getLocalDayKey(yesterday);

  if (!activeDays.has(todayKey) && !activeDays.has(yesterdayKey)) {
    return 0;
  }

  let streak = 0;
  const cursor = new Date(activeDays.has(todayKey) ? today : yesterday);
  while (activeDays.has(getLocalDayKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function getModeLabel(mode: WorkoutMode): string {
  switch (mode) {
    case 'free':
      return 'นับอิสระ';
    case 'interval':
      return 'จับเวลา / HIIT';
    case 'target':
      return 'เป้าหมายจำนวน';
  }
}

export function getCountingMethodLabel(method: CountingMethod): string {
  switch (method) {
    case 'manual':
      return 'แตะหน้าจอ / Spacebar';
    case 'camera':
      return 'กล้องตรวจจับการกระโดด';
    case 'mic':
      return 'ตรวจจับเสียงไมโครโฟน';
    case 'motion':
      return 'เซ็นเซอร์แรงสั่นสะเทือน';
    case 'cadence':
      return 'จังหวะเมโทรนอม';
  }
}

export function exportSessionsToCsv(sessions: WorkoutSession[]): void {
  const header = [
    'วันที่และเวลา',
    'โหมด',
    'วิธีนับ',
    'จำนวนกระโดด (ครั้ง)',
    'ระยะเวลารวม (วินาที)',
    'จังหวะเฉลี่ย (รอบ/นาที)',
    'จังหวะสูงสุด (รอบ/นาที)',
    'แคลอรี่ (kcal)',
    'บันทึกเพิ่มเติม',
  ];

  const escapeCsv = (val: string | number) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = sessions.map((s) => [
    new Date(s.dateISO).toLocaleString('th-TH'),
    getModeLabel(s.mode),
    getCountingMethodLabel(s.countingMethod),
    s.jumps,
    s.durationSeconds,
    s.avgRpm,
    s.peakRpm,
    s.calories,
    s.note ?? '',
  ]);

  const csvContent =
    '\uFEFF' +
    [header, ...rows].map((row) => row.map(escapeCsv).join(',')).join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `jump-rope-stats-${getLocalDayKey(new Date())}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function createSampleWeekSessions(weightKg: number): WorkoutSession[] {
  const now = new Date();
  const sampleDays = [
    { daysAgo: 6, jumps: 420, secs: 240, mode: 'free' as WorkoutMode, method: 'manual' as CountingMethod, note: 'วอร์มอัพตอนเช้า' },
    { daysAgo: 5, jumps: 680, secs: 390, mode: 'interval' as WorkoutMode, method: 'cadence' as CountingMethod, note: 'HIIT 45/15 x 6 รอบ' },
    { daysAgo: 4, jumps: 500, secs: 280, mode: 'target' as WorkoutMode, method: 'manual' as CountingMethod, note: 'ทำเวลาเป้าหมาย 500 ครั้ง' },
    { daysAgo: 2, jumps: 850, secs: 460, mode: 'interval' as WorkoutMode, method: 'cadence' as CountingMethod, note: 'เร่งจังหวะรอบท้าย' },
    { daysAgo: 1, jumps: 610, secs: 330, mode: 'free' as WorkoutMode, method: 'mic' as CountingMethod, note: 'ซ้อมคุมความสม่ำเสมอ' },
    { daysAgo: 0, jumps: 340, secs: 185, mode: 'target' as WorkoutMode, method: 'manual' as CountingMethod, note: 'รอบเย็นสั้นๆ' },
  ];

  return sampleDays.map((d, idx) => {
    const dt = new Date(now);
    dt.setDate(now.getDate() - d.daysAgo);
    dt.setHours(18 - (idx % 3), 15, 0, 0);
    const avgRpm = Math.round((d.jumps / d.secs) * 60);
    return {
      id: `sample-${dt.getTime()}-${idx}`,
      dateISO: dt.toISOString(),
      mode: d.mode,
      countingMethod: d.method,
      jumps: d.jumps,
      durationSeconds: d.secs,
      activeSeconds: d.secs,
      avgRpm,
      peakRpm: avgRpm + 18,
      calories: estimateCalories(weightKg, d.secs, avgRpm),
      targetJumps: d.mode === 'target' ? 500 : undefined,
      roundsCompleted: d.mode === 'interval' ? 6 : undefined,
      totalRounds: d.mode === 'interval' ? 6 : undefined,
      note: d.note,
    };
  }).sort((a, b) => new Date(b.dateISO).getTime() - new Date(a.dateISO).getTime());
}
