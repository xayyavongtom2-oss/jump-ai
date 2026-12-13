import React, { useMemo, useState } from 'react';
import { BarChart3, Flame, Play, Sparkles, Timer, Trophy } from 'lucide-react';
import { UserSettings, WorkoutSession } from '../types/workout';
import {
  calculateStreakDays,
  formatDurationThai,
  getLocalDayKey,
} from '../utils/storage';

interface StatsDashboardProps {
  sessions: WorkoutSession[];
  settings: UserSettings;
  onGoToWorkout: () => void;
  onLoadSampleData: () => void;
}

type ChartRange = 7 | 30;
type ChartMetric = 'jumps' | 'minutes' | 'calories';

interface DayBucket {
  key: string;
  labelShort: string;
  labelFull: string;
  jumps: number;
  minutes: number;
  calories: number;
  sessionsCount: number;
}

export const StatsDashboard: React.FC<StatsDashboardProps> = ({
  sessions,
  settings,
  onGoToWorkout,
  onLoadSampleData,
}) => {
  const [range, setRange] = useState<ChartRange>(7);
  const [metric, setMetric] = useState<ChartMetric>('jumps');
  const [hoveredDayKey, setHoveredDayKey] = useState<string | null>(null);

  const summary = useMemo(() => {
    const totalJumps = sessions.reduce((acc, s) => acc + s.jumps, 0);
    const totalSeconds = sessions.reduce((acc, s) => acc + s.durationSeconds, 0);
    const totalCalories = sessions.reduce((acc, s) => acc + s.calories, 0);
    const bestJumps = sessions.reduce((max, s) => Math.max(max, s.jumps), 0);
    const bestRpm = sessions.reduce((max, s) => Math.max(max, s.peakRpm || s.avgRpm), 0);
    const longestSeconds = sessions.reduce((max, s) => Math.max(max, s.durationSeconds), 0);
    const streak = calculateStreakDays(sessions);

    const todayKey = getLocalDayKey(new Date());
    const todayJumps = sessions
      .filter((s) => getLocalDayKey(new Date(s.dateISO)) === todayKey)
      .reduce((acc, s) => acc + s.jumps, 0);

    return {
      totalJumps,
      totalSeconds,
      totalCalories,
      bestJumps,
      bestRpm,
      longestSeconds,
      streak,
      todayJumps,
    };
  }, [sessions]);

  const buckets: DayBucket[] = useMemo(() => {
    const dayMap = new Map<string, DayBucket>();
    const today = new Date();

    for (let i = range - 1; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const key = getLocalDayKey(d);
      const labelShort = d.toLocaleDateString('th-TH', {
        day: 'numeric',
        month: 'short',
      });
      const labelFull = d.toLocaleDateString('th-TH', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      });
      dayMap.set(key, {
        key,
        labelShort,
        labelFull,
        jumps: 0,
        minutes: 0,
        calories: 0,
        sessionsCount: 0,
      });
    }

    sessions.forEach((s) => {
      const key = getLocalDayKey(new Date(s.dateISO));
      const existing = dayMap.get(key);
      if (existing) {
        existing.jumps += s.jumps;
        existing.minutes += Math.round((s.durationSeconds / 60) * 10) / 10;
        existing.calories += Math.round(s.calories * 10) / 10;
        existing.sessionsCount += 1;
      }
    });

    return Array.from(dayMap.values());
  }, [sessions, range]);

  const maxMetricValue = useMemo(() => {
    const maxVal = buckets.reduce((m, b) => Math.max(m, b[metric]), 0);
    if (metric === 'jumps') return Math.max(maxVal, settings.dailyJumpGoal, 100);
    if (metric === 'minutes') return Math.max(maxVal, 10);
    return Math.max(maxVal, 100);
  }, [buckets, metric, settings.dailyJumpGoal]);

  const activeBucket = useMemo(() => {
    if (hoveredDayKey) {
      return buckets.find((b) => b.key === hoveredDayKey) || null;
    }
    return buckets[buckets.length - 1] || null;
  }, [buckets, hoveredDayKey]);

  const goalRatio = Math.min(
    1,
    settings.dailyJumpGoal > 0 ? summary.todayJumps / settings.dailyJumpGoal : 0
  );
  const goalRadius = 56;
  const goalCirc = 2 * Math.PI * goalRadius;
  const goalOffset = goalCirc * (1 - goalRatio);

  if (sessions.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 sm:p-12 text-center max-w-2xl mx-auto my-6 space-y-5">
        <div className="w-14 h-14 rounded-2xl bg-orange-50 text-orange-600 flex items-center justify-center mx-auto">
          <BarChart3 className="w-7 h-7" />
        </div>
        <div className="space-y-2">
          <h2 className="text-xl font-bold text-slate-900">ยังไม่มีสถิติการกระโดดเชือก</h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
            เริ่มฝึกซ้อมและบันทึกเซสชันแรกของคุณเพื่อดูกราฟพัฒนาการรายวัน แคลอรี่ที่เผาผลาญ และสถิติสูงสุดส่วนตัว
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={onGoToWorkout}
            className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>เริ่มฝึกซ้อมทันที</span>
          </button>
          <button
            type="button"
            onClick={onLoadSampleData}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-medium transition-colors cursor-pointer"
          >
            <Sparkles className="w-4 h-4 text-slate-500" />
            <span>ลองดูข้อมูลตัวอย่าง 7 วัน</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>จำนวนกระโดดรวม</span>
            <Trophy className="w-4 h-4 text-orange-600" />
          </div>
          <div className="mt-2 text-3xl font-bold text-slate-900 font-mono tabular-nums">
            {summary.totalJumps.toLocaleString()}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            ทั้งหมด {sessions.length} เซสชัน
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>เวลาฝึกสะสม</span>
            <Timer className="w-4 h-4 text-slate-500" />
          </div>
          <div className="mt-2 text-3xl font-bold text-slate-900 font-mono tabular-nums">
            {formatDurationThai(summary.totalSeconds)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            นานสุด {formatDurationThai(summary.longestSeconds)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>เผาผลาญสะสม</span>
            <Flame className="w-4 h-4 text-orange-600" />
          </div>
          <div className="mt-2 text-3xl font-bold text-orange-600 font-mono tabular-nums">
            {Math.round(summary.totalCalories).toLocaleString()}{' '}
            <span className="text-sm font-sans font-medium text-slate-500">kcal</span>
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            คำนวณจากน้ำหนัก {settings.weightKg} กก.
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>ความต่อเนื่องและสถิติ</span>
            <BarChart3 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-3xl font-bold text-slate-900 font-mono tabular-nums">
            {summary.streak}{' '}
            <span className="text-sm font-sans font-medium text-slate-500">วันติดกัน</span>
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            สูงสุด {summary.bestJumps.toLocaleString()} ครั้ง · {summary.bestRpm} รอบ/นาที
          </div>
        </div>
      </div>

      {/* Main Chart + Daily Goal Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Interactive Bar Chart (8 cols) */}
        <section className="lg:col-span-8 bg-white border border-slate-200 rounded-2xl p-6 flex flex-col justify-between gap-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">แนวโน้มการฝึกซ้อมรายวัน</h2>
              {activeBucket && (
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  {activeBucket.labelFull} · {activeBucket.jumps.toLocaleString()} ครั้ง ·{' '}
                  {activeBucket.minutes} นาที · {activeBucket.calories} kcal
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Metric Switch */}
              <div className="inline-flex p-1 bg-slate-100 rounded-xl">
                {(
                  [
                    { id: 'jumps', label: 'จำนวนครั้ง' },
                    { id: 'minutes', label: 'นาที' },
                    { id: 'calories', label: 'แคลอรี่' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMetric(m.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      metric === m.id
                        ? 'bg-white text-slate-900 shadow-sm font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {/* Range Switch */}
              <div className="inline-flex p-1 bg-slate-100 rounded-xl">
                {([7, 30] as ChartRange[]).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRange(r)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      range === r
                        ? 'bg-white text-slate-900 shadow-sm font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {r} วัน
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Responsive Bar Chart Area */}
          <div className="relative pt-4">
            {/* Daily Goal Reference Line when viewing jumps */}
            {metric === 'jumps' && settings.dailyJumpGoal <= maxMetricValue && (
              <div
                className="absolute left-0 right-0 border-t border-dashed border-orange-400/80 pointer-events-none z-10 flex justify-end"
                style={{
                  bottom: `${Math.round((settings.dailyJumpGoal / maxMetricValue) * 192) + 28}px`,
                }}
              >
                <span className="text-[10px] font-mono font-semibold text-orange-700 bg-orange-50 px-1.5 py-0.5 rounded -mt-3">
                  เป้า {settings.dailyJumpGoal.toLocaleString()}
                </span>
              </div>
            )}

            <div className="h-56 flex items-end gap-1.5 sm:gap-2">
              {buckets.map((bucket, idx) => {
                const val = bucket[metric];
                const heightPct = maxMetricValue > 0 ? Math.max(4, (val / maxMetricValue) * 100) : 4;
                const isHovered = activeBucket?.key === bucket.key;
                const showTickLabel =
                  range === 7 || idx === 0 || idx === buckets.length - 1 || idx % 5 === 0;

                return (
                  <button
                    key={bucket.key}
                    type="button"
                    onMouseEnter={() => setHoveredDayKey(bucket.key)}
                    onFocus={() => setHoveredDayKey(bucket.key)}
                    onClick={() => setHoveredDayKey(bucket.key)}
                    className="flex-1 h-full flex flex-col justify-end items-center group cursor-pointer focus:outline-none"
                    aria-label={`${bucket.labelFull}: ${val}`}
                  >
                    <div className="w-full h-48 flex items-end justify-center px-0.5">
                      <div
                        className={`w-full max-w-[36px] rounded-t-lg transition-all duration-150 ${
                          val === 0
                            ? 'bg-slate-100'
                            : isHovered
                            ? 'bg-orange-600'
                            : 'bg-orange-400/90 group-hover:bg-orange-500'
                        }`}
                        style={{ height: `${val === 0 ? 4 : heightPct}%` }}
                      />
                    </div>
                    <span
                      className={`mt-2 text-[10px] font-mono tabular-nums whitespace-nowrap ${
                        showTickLabel
                          ? isHovered
                            ? 'text-slate-900 font-semibold'
                            : 'text-slate-500'
                          : 'text-transparent select-none'
                      }`}
                    >
                      {bucket.labelShort}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Right Side: Today Goal Progress & Personal Records (4 cols) */}
        <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl p-6 flex flex-col justify-between gap-6">
          <div>
            <h2 className="text-base font-bold text-slate-900">เป้าหมายประจำวันนี้</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              สะสมวันนี้ {summary.todayJumps.toLocaleString()} /{' '}
              {settings.dailyJumpGoal.toLocaleString()} ครั้ง
            </p>
          </div>

          <div className="flex items-center justify-center py-2">
            <div className="relative w-36 h-36 flex items-center justify-center">
              <svg className="w-full h-full -rotate-90" viewBox="0 0 140 140" aria-hidden="true">
                <circle
                  cx="70"
                  cy="70"
                  r={goalRadius}
                  fill="none"
                  strokeWidth="12"
                  className="stroke-slate-100"
                />
                <circle
                  cx="70"
                  cy="70"
                  r={goalRadius}
                  fill="none"
                  strokeWidth="12"
                  strokeLinecap="round"
                  strokeDasharray={goalCirc}
                  strokeDashoffset={goalOffset}
                  className={goalRatio >= 1 ? 'stroke-emerald-600' : 'stroke-orange-600'}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-2xl font-extrabold text-slate-900 font-mono tabular-nums">
                  {Math.round(goalRatio * 100)}%
                </span>
                <span className="text-[11px] text-slate-500">
                  {goalRatio >= 1 ? 'บรรลุเป้าหมายแล้ว' : 'ความคืบหน้า'}
                </span>
              </div>
            </div>
          </div>

          <div className="border-t border-slate-100 pt-4 space-y-2.5 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-slate-600">กระโดดสูงสุดต่อครั้ง</span>
              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                {summary.bestJumps.toLocaleString()} ครั้ง
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-600">จังหวะเร็วสุดที่ทำได้</span>
              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                {summary.bestRpm} รอบ/นาที
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-600">เวลาต่อครั้งนานสุด</span>
              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                {formatDurationThai(summary.longestSeconds)}
              </span>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
