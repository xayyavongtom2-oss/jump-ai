import React, { useMemo, useState } from 'react';
import { Download, Play, Search, Trash2 } from 'lucide-react';
import { WorkoutMode, WorkoutSession } from '../types/workout';
import {
  exportSessionsToCsv,
  formatDuration,
  getCountingMethodLabel,
  getModeLabel,
} from '../utils/storage';

interface HistoryLogProps {
  sessions: WorkoutSession[];
  onDeleteSession: (id: string) => void;
  onGoToWorkout: () => void;
}

type FilterMode = 'all' | WorkoutMode;

export const HistoryLog: React.FC<HistoryLogProps> = ({
  sessions,
  onDeleteSession,
  onGoToWorkout,
}) => {
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  const filteredSessions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sessions.filter((s) => {
      if (filterMode !== 'all' && s.mode !== filterMode) return false;
      if (!q) return true;
      const dateStr = new Date(s.dateISO).toLocaleDateString('th-TH').toLowerCase();
      const noteStr = (s.note || '').toLowerCase();
      const modeStr = getModeLabel(s.mode).toLowerCase();
      return dateStr.includes(q) || noteStr.includes(q) || modeStr.includes(q);
    });
  }, [sessions, filterMode, searchQuery]);

  if (sessions.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 sm:p-12 text-center max-w-2xl mx-auto my-6 space-y-4">
        <h2 className="text-xl font-bold text-slate-900">ยังไม่มีประวัติการฝึกซ้อม</h2>
        <p className="text-sm text-slate-600">
          เมื่อคุณกดจบและบันทึกเซสชันจากการฝึกซ้อม ประวัติทั้งหมดจะถูกแสดงที่นี่พร้อมส่งออกเป็นไฟล์ CSV ได้
        </p>
        <button
          type="button"
          onClick={onGoToWorkout}
          className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-sm font-semibold transition-colors cursor-pointer"
        >
          <Play className="w-4 h-4 fill-current" />
          <span>ไปหน้าฝึกซ้อม</span>
        </button>
      </div>
    );
  }

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
      {/* Toolbar: Filter Tabs, Search, Export CSV */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl self-start">
          {(
            [
              { id: 'all', label: 'ทั้งหมด' },
              { id: 'free', label: 'นับอิสระ' },
              { id: 'interval', label: 'จับเวลา / HIIT' },
              { id: 'target', label: 'เป้าหมายจำนวน' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterMode(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                filterMode === tab.id
                  ? 'bg-white text-slate-900 shadow-sm font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ค้นหาบันทึกหรือวันที่..."
              className="w-full pl-9 pr-3 py-2 min-h-[40px] rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
          </div>

          <button
            type="button"
            onClick={() => exportSessionsToCsv(filteredSessions)}
            className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-4 h-4 text-slate-500" />
            <span>ส่งออก CSV</span>
          </button>
        </div>
      </div>

      {/* Responsive Table / List */}
      {filteredSessions.length === 0 ? (
        <div className="py-12 text-center text-sm text-slate-500">
          ไม่พบประวัติที่ตรงกับตัวกรองหรือคำค้นหา
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                <th className="py-3 pr-4">วันที่และเวลา</th>
                <th className="py-3 px-4">โหมดและวิธีนับ</th>
                <th className="py-3 px-4 text-right">จำนวนครั้ง</th>
                <th className="py-3 px-4 text-right">เวลา</th>
                <th className="py-3 px-4 text-right">ความเร็วเฉลี่ย</th>
                <th className="py-3 px-4 text-right">เผาผลาญ</th>
                <th className="py-3 pl-4 text-right">จัดการ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredSessions.map((session) => {
                const dt = new Date(session.dateISO);
                const dateLabel = dt.toLocaleDateString('th-TH', {
                  day: 'numeric',
                  month: 'short',
                  year: '2-digit',
                });
                const timeLabel = dt.toLocaleTimeString('th-TH', {
                  hour: '2-digit',
                  minute: '2-digit',
                });

                return (
                  <tr key={session.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3.5 pr-4 whitespace-nowrap">
                      <div className="font-medium text-slate-900 tabular-nums">{dateLabel}</div>
                      <div className="text-xs text-slate-500 tabular-nums">{timeLabel} น.</div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-medium text-slate-900">{getModeLabel(session.mode)}</div>
                      <div className="text-xs text-slate-500">
                        {getCountingMethodLabel(session.countingMethod)}
                        {session.note ? ` · ${session.note}` : ''}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                      {session.jumps.toLocaleString()}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                      {formatDuration(session.durationSeconds)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                      {session.avgRpm} รอบ/นาที
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono font-semibold text-orange-600 tabular-nums whitespace-nowrap">
                      {session.calories.toFixed(1)} kcal
                    </td>
                    <td className="py-3.5 pl-4 text-right whitespace-nowrap">
                      {pendingDeleteId === session.id ? (
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteSession(session.id);
                              setPendingDeleteId(null);
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                          >
                            ยืนยันลบ
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDeleteId(null)}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-600 hover:bg-slate-100 cursor-pointer"
                          >
                            ยกเลิก
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setPendingDeleteId(session.id)}
                          aria-label="ลบประวัติรายการนี้"
                          className="p-2 min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
