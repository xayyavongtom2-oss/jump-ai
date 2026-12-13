import React, { useState } from 'react';
import { FileArchive, Sparkles, Trash2 } from 'lucide-react';
import { UserSettings } from '../types/workout';
import { downloadProjectZip } from '../utils/exportZip';

interface SettingsPanelProps {
  settings: UserSettings;
  sessionCount: number;
  onUpdateSettings: (partial: Partial<UserSettings>) => void;
  onLoadSampleData: () => void;
  onClearAllData: () => void;
}

const GOAL_PRESETS = [300, 500, 1000, 1500];

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  settings,
  sessionCount,
  onUpdateSettings,
  onLoadSampleData,
  onClearAllData,
}) => {
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [exportingZip, setExportingZip] = useState(false);

  const handleDownloadZip = async () => {
    setExportingZip(true);
    try {
      await downloadProjectZip();
    } finally {
      setExportingZip(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      {/* Personal Calibration */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
        <div>
          <h2 className="text-base font-bold text-slate-900">ข้อมูลส่วนตัวและเป้าหมาย</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            ใช้สำหรับคำนวณการเผาผลาญพลังงาน (kcal) และติดตามเป้าหมายรายวันของคุณ
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <div>
            <label htmlFor="weight-input" className="block text-sm font-medium text-slate-700 mb-1.5">
              น้ำหนักตัว (กิโลกรัม)
            </label>
            <input
              id="weight-input"
              type="number"
              min={25}
              max={250}
              value={settings.weightKg}
              onChange={(e) =>
                onUpdateSettings({
                  weightKg: Math.max(25, Math.min(250, Number(e.target.value) || 65)),
                })
              }
              className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-200 font-mono tabular-nums text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
          </div>

          <div>
            <label htmlFor="goal-input" className="block text-sm font-medium text-slate-700 mb-1.5">
              เป้าหมายกระโดดต่อวัน (ครั้ง)
            </label>
            <input
              id="goal-input"
              type="number"
              min={50}
              max={20000}
              step={50}
              value={settings.dailyJumpGoal}
              onChange={(e) =>
                onUpdateSettings({
                  dailyJumpGoal: Math.max(50, Math.min(20000, Number(e.target.value) || 500)),
                })
              }
              className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-200 font-mono tabular-nums text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
            <div className="flex flex-wrap gap-2 mt-2">
              {GOAL_PRESETS.map((goal) => (
                <button
                  key={goal}
                  type="button"
                  onClick={() => onUpdateSettings({ dailyJumpGoal: goal })}
                  className={`px-2.5 py-1 rounded-lg text-xs font-mono border transition-colors cursor-pointer ${
                    settings.dailyJumpGoal === goal
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {goal.toLocaleString()}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-slate-900">เสียงสัญญาณและจังหวะ</div>
            <div className="text-xs text-slate-500">
              เปิดเสียงนับถอยหลัง เสียงเตือนเปลี่ยนรอบ HIIT และเสียงคลิกเมโทรนอม
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.soundEnabled}
            onClick={() => onUpdateSettings({ soundEnabled: !settings.soundEnabled })}
            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
              settings.soundEnabled ? 'bg-orange-600' : 'bg-slate-300'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${
                settings.soundEnabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      </section>

      {/* Local Data Management */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">การจัดการข้อมูลในเครื่อง</h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            บันทึกไว้ในเบราว์เซอร์ของคุณทั้งหมด {sessionCount} เซสชัน
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={exportingZip}
            onClick={handleDownloadZip}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            <FileArchive className="w-4 h-4" />
            <span>{exportingZip ? 'กำลังสร้างไฟล์ ZIP...' : 'ดาวน์โหลดโค้ดทั้งหมด (.zip)'}</span>
          </button>

          <button
            type="button"
            onClick={onLoadSampleData}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-200 hover:bg-slate-50 text-sm font-medium text-slate-700 transition-colors cursor-pointer"
          >
            <Sparkles className="w-4 h-4 text-slate-500" />
            <span>เพิ่มข้อมูลตัวอย่าง 7 วัน</span>
          </button>

          <button
            type="button"
            disabled={sessionCount === 0}
            onClick={() => setConfirmClearOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 disabled:opacity-40 disabled:pointer-events-none text-sm font-semibold text-rose-700 transition-colors cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
            <span>ล้างประวัติทั้งหมด</span>
          </button>
        </div>
      </section>

      {confirmClearOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="clear-data-title"
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-sm w-full p-6 space-y-4 shadow-xl">
            <h3 id="clear-data-title" className="text-lg font-bold text-slate-900">
              ยืนยันการล้างข้อมูลทั้งหมด?
            </h3>
            <p className="text-sm text-slate-600">
              ประวัติการกระโดดเชือกและสถิติทั้งหมดจะถูกลบออกจากเบราว์เซอร์นี้และไม่สามารถกู้คืนได้
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConfirmClearOpen(false)}
                className="px-4 py-2 min-h-[40px] rounded-xl border border-slate-200 hover:bg-slate-50 text-sm font-medium text-slate-700 cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={() => {
                  onClearAllData();
                  setConfirmClearOpen(false);
                }}
                className="px-4 py-2 min-h-[40px] rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold cursor-pointer"
              >
                ลบข้อมูลทั้งหมด
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
