import { useCallback, useMemo, useState } from 'react';
import { HistoryLog } from './components/HistoryLog';
import { SettingsPanel } from './components/SettingsPanel';
import { StatsDashboard } from './components/StatsDashboard';
import { TopBar } from './components/TopBar';
import { WorkoutStudio } from './components/WorkoutStudio';
import { AppTab, UserSettings, WorkoutSession } from './types/workout';
import {
  createSampleWeekSessions,
  getLocalDayKey,
  loadSessions,
  loadSettings,
  saveSessions,
  saveSettings,
} from './utils/storage';

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('workout');
  const [sessions, setSessions] = useState<WorkoutSession[]>(() => loadSessions());
  const [settings, setSettings] = useState<UserSettings>(() => loadSettings());
  const [isWorkoutActive, setIsWorkoutActive] = useState(false);
  const [quickStartSignal, setQuickStartSignal] = useState(0);

  const todayJumps = useMemo(() => {
    const todayKey = getLocalDayKey(new Date());
    return sessions
      .filter((s) => getLocalDayKey(new Date(s.dateISO)) === todayKey)
      .reduce((sum, s) => sum + s.jumps, 0);
  }, [sessions]);

  const handleUpdateSettings = useCallback((partial: Partial<UserSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...partial };
      saveSettings(next);
      return next;
    });
  }, []);

  const handleSaveSession = useCallback((session: WorkoutSession) => {
    setSessions((prev) => {
      const next = [session, ...prev].sort(
        (a, b) => new Date(b.dateISO).getTime() - new Date(a.dateISO).getTime()
      );
      saveSessions(next);
      return next;
    });
  }, []);

  const handleDeleteSession = useCallback((id: string) => {
    setSessions((prev) => {
      const next = prev.filter((s) => s.id !== id);
      saveSessions(next);
      return next;
    });
  }, []);

  const handleLoadSampleData = useCallback(() => {
    const samples = createSampleWeekSessions(settings.weightKg);
    setSessions((prev) => {
      const existingIds = new Set(prev.map((s) => s.id));
      const merged = [...prev, ...samples.filter((s) => !existingIds.has(s.id))].sort(
        (a, b) => new Date(b.dateISO).getTime() - new Date(a.dateISO).getTime()
      );
      saveSessions(merged);
      return merged;
    });
    setActiveTab('stats');
  }, [settings.weightKg]);

  const handleClearAllData = useCallback(() => {
    setSessions([]);
    saveSessions([]);
  }, []);

  const handleQuickStart = useCallback(() => {
    setActiveTab('workout');
    setQuickStartSignal((s) => s + 1);
  }, []);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onQuickStartWorkout={handleQuickStart}
        isWorkoutActive={isWorkoutActive}
      />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 md:pb-10">
        {activeTab === 'workout' && (
          <WorkoutStudio
            settings={settings}
            todayJumps={todayJumps}
            onUpdateSettings={handleUpdateSettings}
            onSaveSession={handleSaveSession}
            onActiveStateChange={setIsWorkoutActive}
            quickStartSignal={quickStartSignal}
          />
        )}

        {activeTab === 'stats' && (
          <StatsDashboard
            sessions={sessions}
            settings={settings}
            onGoToWorkout={() => setActiveTab('workout')}
            onLoadSampleData={handleLoadSampleData}
          />
        )}

        {activeTab === 'history' && (
          <HistoryLog
            sessions={sessions}
            onDeleteSession={handleDeleteSession}
            onGoToWorkout={() => setActiveTab('workout')}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsPanel
            settings={settings}
            sessionCount={sessions.length}
            onUpdateSettings={handleUpdateSettings}
            onLoadSampleData={handleLoadSampleData}
            onClearAllData={handleClearAllData}
          />
        )}
      </main>
    </div>
  );
}
