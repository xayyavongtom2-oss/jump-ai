import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Hand,
  Mic,
  MicOff,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Save,
  Smartphone,
  Timer,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import {
  CountingMethod,
  IntervalConfig,
  IntervalPhase,
  UserSettings,
  WorkoutMode,
  WorkoutSession,
} from '../types/workout';
import { workoutAudio } from '../utils/audio';
import {
  estimateCalories,
  formatDuration,
  getCountingMethodLabel,
  getModeLabel,
} from '../utils/storage';
import { CameraJumpTracker } from './CameraJumpTracker';

interface WorkoutStudioProps {
  settings: UserSettings;
  todayJumps: number;
  onUpdateSettings: (partial: Partial<UserSettings>) => void;
  onSaveSession: (session: WorkoutSession) => void;
  onActiveStateChange: (active: boolean) => void;
  quickStartSignal: number;
}

const TARGET_PRESETS = [100, 300, 500, 1000];
const INTERVAL_PRESETS: { label: string; config: IntervalConfig }[] = [
  { label: 'วอร์มอัพ (30/15 × 4)', config: { workSeconds: 30, restSeconds: 15, rounds: 4 } },
  { label: 'HIIT มาตรฐาน (45/15 × 6)', config: { workSeconds: 45, restSeconds: 15, rounds: 6 } },
  { label: 'เผาผลาญเข้มข้น (60/20 × 8)', config: { workSeconds: 60, restSeconds: 20, rounds: 8 } },
  { label: 'จับเวลาต่อเนื่อง 3 นาที', config: { workSeconds: 180, restSeconds: 0, rounds: 1 } },
];

export const WorkoutStudio: React.FC<WorkoutStudioProps> = ({
  settings,
  todayJumps,
  onUpdateSettings,
  onSaveSession,
  onActiveStateChange,
  quickStartSignal,
}) => {
  const [mode, setMode] = useState<WorkoutMode>('free');
  const [countingMethod, setCountingMethod] = useState<CountingMethod>(
    settings.defaultCountingMethod
  );

  // Core workout telemetry
  const [jumps, setJumps] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [activeSeconds, setActiveSeconds] = useState(0);
  const [isRunning, setIsRunning] = useState(false);
  const [hasStarted, setHasStarted] = useState(false);

  // Target mode config
  const [targetJumps, setTargetJumps] = useState(300);

  // Interval / Timer mode config & state
  const [intervalConfig, setIntervalConfig] = useState<IntervalConfig>({
    workSeconds: 45,
    restSeconds: 15,
    rounds: 6,
  });
  const [intervalPhase, setIntervalPhase] = useState<IntervalPhase>('idle');
  const [currentRound, setCurrentRound] = useState(1);
  const [phaseSecondsLeft, setPhaseSecondsLeft] = useState(45);

  // Rolling RPM tracking
  const jumpTimestampsRef = useRef<number[]>([]);
  const [liveRpm, setLiveRpm] = useState(0);
  const [peakRpm, setPeakRpm] = useState(0);

  // Tap pulse visual feedback
  const [tapPulse, setTapPulse] = useState(false);

  // Microphone audio detection state
  const [micActive, setMicActive] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micAudioCtxRef = useRef<AudioContext | null>(null);
  const micRafRef = useRef<number | null>(null);
  const lastDetectedJumpRef = useRef<number>(0);

  // DeviceMotion accelerometer state
  const [motionActive, setMotionActive] = useState(false);
  const [motionError, setMotionError] = useState<string | null>(null);
  const [motionMagnitude, setMotionMagnitude] = useState(0);

  // Cadence metronome auto-count option
  const [cadenceAutoCount, setCadenceAutoCount] = useState(true);

  // Save summary modal
  const [showSummaryModal, setShowSummaryModal] = useState(false);
  const [sessionNote, setSessionNote] = useState('');
  const [savedToast, setSavedToast] = useState<string | null>(null);

  // Sync active state to parent TopBar
  useEffect(() => {
    onActiveStateChange(isRunning);
  }, [isRunning, onActiveStateChange]);

  // Derived metrics
  const avgRpm = useMemo(() => {
    if (activeSeconds <= 0 || jumps <= 0) return 0;
    return Math.round((jumps / activeSeconds) * 60);
  }, [jumps, activeSeconds]);

  const calories = useMemo(() => {
    return estimateCalories(settings.weightKg, activeSeconds, avgRpm);
  }, [settings.weightKg, activeSeconds, avgRpm]);

  // Helper to record a single jump
  const registerJump = useCallback(
    (playSound = true) => {
      const now = Date.now();
      setJumps((prev) => {
        const next = prev + 1;
        return next;
      });
      if (!hasStarted) {
        setHasStarted(true);
        setIsRunning(true);
      }
      if (playSound) {
        workoutAudio.playJumpTick(settings.soundEnabled);
      }

      setTapPulse(true);
      window.setTimeout(() => setTapPulse(false), 110);

      // Update rolling 5-second window for live RPM
      const recent = jumpTimestampsRef.current.filter((t) => now - t <= 5000);
      recent.push(now);
      jumpTimestampsRef.current = recent;

      if (recent.length >= 2) {
        const spanSec = Math.max((now - recent[0]) / 1000, 1);
        const instantRpm = Math.min(260, Math.round(((recent.length - 1) / spanSec) * 60));
        setLiveRpm(instantRpm);
        setPeakRpm((prev) => Math.max(prev, instantRpm));
      } else {
        setLiveRpm(60);
      }
    },
    [hasStarted, settings.soundEnabled]
  );

  // Decay live RPM if user pauses jumping
  useEffect(() => {
    const id = window.setInterval(() => {
      const now = Date.now();
      const recent = jumpTimestampsRef.current.filter((t) => now - t <= 5000);
      jumpTimestampsRef.current = recent;
      if (recent.length < 2) {
        setLiveRpm(0);
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  // Trigger target completion automatically when reaching targetJumps
  useEffect(() => {
    if (mode === 'target' && isRunning && jumps >= targetJumps && targetJumps > 0) {
      setIsRunning(false);
      workoutAudio.playCompleteFanfare(settings.soundEnabled);
      setShowSummaryModal(true);
    }
  }, [mode, isRunning, jumps, targetJumps, settings.soundEnabled]);

  // Main 1-second timer tick (Free, Target, and Interval modes)
  useEffect(() => {
    if (!isRunning) return;

    const timer = window.setInterval(() => {
      if (mode === 'interval') {
        setPhaseSecondsLeft((prevLeft) => {
          if (intervalPhase === 'countdown') {
            if (prevLeft <= 1) {
              workoutAudio.playCountdownBeep(settings.soundEnabled, true);
              setIntervalPhase('work');
              return intervalConfig.workSeconds;
            }
            workoutAudio.playCountdownBeep(settings.soundEnabled, false);
            return prevLeft - 1;
          }

          if (intervalPhase === 'work') {
            setElapsedSeconds((e) => e + 1);
            setActiveSeconds((a) => a + 1);
            if (prevLeft <= 1) {
              if (currentRound >= intervalConfig.rounds) {
                setIntervalPhase('finished');
                setIsRunning(false);
                workoutAudio.playCompleteFanfare(settings.soundEnabled);
                setShowSummaryModal(true);
                return 0;
              }
              if (intervalConfig.restSeconds > 0) {
                workoutAudio.playRestTone(settings.soundEnabled);
                setIntervalPhase('rest');
                return intervalConfig.restSeconds;
              } else {
                workoutAudio.playCountdownBeep(settings.soundEnabled, true);
                setCurrentRound((r) => r + 1);
                return intervalConfig.workSeconds;
              }
            }
            if (prevLeft <= 4 && prevLeft > 1) {
              workoutAudio.playCountdownBeep(settings.soundEnabled, false);
            }
            return prevLeft - 1;
          }

          if (intervalPhase === 'rest') {
            setElapsedSeconds((e) => e + 1);
            if (prevLeft <= 1) {
              workoutAudio.playCountdownBeep(settings.soundEnabled, true);
              setCurrentRound((r) => r + 1);
              setIntervalPhase('work');
              return intervalConfig.workSeconds;
            }
            if (prevLeft <= 4 && prevLeft > 1) {
              workoutAudio.playCountdownBeep(settings.soundEnabled, false);
            }
            return prevLeft - 1;
          }

          return prevLeft;
        });
      } else {
        setElapsedSeconds((e) => e + 1);
        setActiveSeconds((a) => a + 1);
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [
    isRunning,
    mode,
    intervalPhase,
    intervalConfig,
    currentRound,
    settings.soundEnabled,
  ]);

  // Cadence Metronome beat & optional auto-count
  useEffect(() => {
    const canBeat =
      countingMethod === 'cadence' &&
      isRunning &&
      (mode !== 'interval' || intervalPhase === 'work');

    if (!canBeat) return;

    const intervalMs = Math.max(250, Math.round(60000 / settings.cadenceBpm));
    let beatCount = 0;

    const id = window.setInterval(() => {
      beatCount += 1;
      const isAccent = beatCount % 4 === 1;
      workoutAudio.playMetronomeBeat(settings.soundEnabled, isAccent);
      if (cadenceAutoCount) {
        registerJump(false);
      }
    }, intervalMs);

    return () => window.clearInterval(id);
  }, [
    countingMethod,
    isRunning,
    mode,
    intervalPhase,
    settings.cadenceBpm,
    settings.soundEnabled,
    cadenceAutoCount,
    registerJump,
  ]);

  // Keyboard shortcut: Spacebar / ArrowUp to count jump when not typing in input
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      if (showSummaryModal) return;

      if (e.code === 'Space' || e.code === 'ArrowUp') {
        e.preventDefault();
        workoutAudio.unlock();
        if (mode === 'interval' && intervalPhase === 'idle') {
          startWorkout();
          return;
        }
        if (mode === 'interval' && (intervalPhase === 'rest' || intervalPhase === 'countdown')) {
          return;
        }
        registerJump(true);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  // Start / Pause / Resume workout
  const startWorkout = useCallback(() => {
    workoutAudio.unlock();
    setHasStarted(true);
    if (mode === 'interval' && intervalPhase === 'idle') {
      setCurrentRound(1);
      setIntervalPhase('countdown');
      setPhaseSecondsLeft(3);
      workoutAudio.playCountdownBeep(settings.soundEnabled, false);
    }
    setIsRunning(true);
  }, [mode, intervalPhase, settings.soundEnabled]);

  const toggleRunning = useCallback(() => {
    workoutAudio.unlock();
    if (!isRunning) {
      startWorkout();
    } else {
      setIsRunning(false);
    }
  }, [isRunning, startWorkout]);

  // Respond to TopBar quick start signal
  const lastSignalRef = useRef(quickStartSignal);
  useEffect(() => {
    if (quickStartSignal !== lastSignalRef.current) {
      lastSignalRef.current = quickStartSignal;
      if (!isRunning) {
        startWorkout();
      }
    }
  }, [quickStartSignal, isRunning, startWorkout]);

  const stopAndReview = () => {
    setIsRunning(false);
    if (jumps > 0 || elapsedSeconds > 0) {
      setShowSummaryModal(true);
    }
  };

  const resetWorkout = useCallback(() => {
    setIsRunning(false);
    setHasStarted(false);
    setJumps(0);
    setElapsedSeconds(0);
    setActiveSeconds(0);
    setLiveRpm(0);
    setPeakRpm(0);
    jumpTimestampsRef.current = [];
    setIntervalPhase('idle');
    setCurrentRound(1);
    setPhaseSecondsLeft(intervalConfig.workSeconds);
    setShowSummaryModal(false);
    setSessionNote('');
  }, [intervalConfig.workSeconds]);

  // Switch workout mode cleanly
  const handleModeChange = (nextMode: WorkoutMode) => {
    if (isRunning) setIsRunning(false);
    setMode(nextMode);
    setJumps(0);
    setElapsedSeconds(0);
    setActiveSeconds(0);
    setLiveRpm(0);
    setPeakRpm(0);
    setHasStarted(false);
    setIntervalPhase('idle');
    setCurrentRound(1);
    setPhaseSecondsLeft(intervalConfig.workSeconds);
    jumpTimestampsRef.current = [];
  };

  // Cleanup Microphone resources
  const stopMicDetection = useCallback(() => {
    if (micRafRef.current) {
      cancelAnimationFrame(micRafRef.current);
      micRafRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    if (micAudioCtxRef.current) {
      micAudioCtxRef.current.close().catch(() => {});
      micAudioCtxRef.current = null;
    }
    setMicActive(false);
    setMicLevel(0);
  }, []);

  const startMicDetection = async () => {
    setMicError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setMicError('เบราว์เซอร์นี้ไม่รองรับการเข้าถึงไมโครโฟน');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        setMicError('เบราว์เซอร์ไม่รองรับ Web Audio API');
        return;
      }
      const audioCtx = new AudioCtx();
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);

      micStreamRef.current = stream;
      micAudioCtxRef.current = audioCtx;
      setMicActive(true);

      const dataArray = new Uint8Array(analyser.frequencyBinCount);
      const monitor = () => {
        analyser.getByteTimeDomainData(dataArray);
        let maxDev = 0;
        for (let i = 0; i < dataArray.length; i++) {
          const dev = Math.abs(dataArray[i] - 128);
          if (dev > maxDev) maxDev = dev;
        }
        const normalizedLevel = Math.min(100, Math.round((maxDev / 128) * 140));
        setMicLevel(normalizedLevel);

        const now = Date.now();
        // Threshold inverted from sensitivity: higher sensitivity = lower threshold
        const threshold = Math.max(12, 95 - settings.micSensitivity);
        if (normalizedLevel >= threshold && now - lastDetectedJumpRef.current > 230) {
          lastDetectedJumpRef.current = now;
          registerJump(false);
        }
        micRafRef.current = requestAnimationFrame(monitor);
      };
      micRafRef.current = requestAnimationFrame(monitor);
    } catch {
      setMicError('ไม่สามารถเข้าถึงไมโครโฟนได้ กรุณาอนุญาตการใช้งานไมโครโฟนในเบราว์เซอร์');
      stopMicDetection();
    }
  };

  // Cleanup Motion resources
  const stopMotionDetection = useCallback(() => {
    setMotionActive(false);
    setMotionMagnitude(0);
  }, []);

  const startMotionDetection = async () => {
    setMotionError(null);
    if (typeof window === 'undefined' || !('DeviceMotionEvent' in window)) {
      setMotionError('อุปกรณ์นี้ไม่รองรับเซ็นเซอร์ตรวจจับการเคลื่อนไหว');
      return;
    }
    const DME = DeviceMotionEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (typeof DME.requestPermission === 'function') {
      try {
        const res = await DME.requestPermission();
        if (res !== 'granted') {
          setMotionError('ไม่ได้รับสิทธิ์เข้าถึงเซ็นเซอร์การเคลื่อนไหว');
          return;
        }
      } catch {
        setMotionError('ไม่สามารถขอสิทธิ์เซ็นเซอร์บนอุปกรณ์นี้ได้');
        return;
      }
    }
    setMotionActive(true);
  };

  useEffect(() => {
    if (!motionActive) return;

    const handleMotion = (event: DeviceMotionEvent) => {
      const acc = event.accelerationIncludingGravity || event.acceleration;
      if (!acc) return;
      const x = acc.x ?? 0;
      const y = acc.y ?? 0;
      const z = acc.z ?? 0;
      const mag = Math.sqrt(x * x + y * y + z * z);
      setMotionMagnitude(Math.round(mag * 10) / 10);

      const now = Date.now();
      if (mag >= settings.motionSensitivity && now - lastDetectedJumpRef.current > 240) {
        lastDetectedJumpRef.current = now;
        registerJump(true);
      }
    };

    window.addEventListener('devicemotion', handleMotion);
    return () => window.removeEventListener('devicemotion', handleMotion);
  }, [motionActive, settings.motionSensitivity, registerJump]);

  // Stop mic/motion if user switches counting method or unmounts
  useEffect(() => {
    if (countingMethod !== 'mic' && micActive) {
      stopMicDetection();
    }
    if (countingMethod !== 'motion' && motionActive) {
      stopMotionDetection();
    }
  }, [countingMethod, micActive, motionActive, stopMicDetection, stopMotionDetection]);

  useEffect(() => {
    return () => {
      stopMicDetection();
      stopMotionDetection();
    };
  }, [stopMicDetection, stopMotionDetection]);

  const handleCountingMethodChange = (method: CountingMethod) => {
    setCountingMethod(method);
    onUpdateSettings({ defaultCountingMethod: method });
  };

  const handleConfirmSave = () => {
    const finalActive = Math.max(activeSeconds, jumps > 0 ? Math.max(1, elapsedSeconds) : 0);
    const finalAvgRpm = finalActive > 0 ? Math.round((jumps / finalActive) * 60) : 0;
    const session: WorkoutSession = {
      id: `sess-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      dateISO: new Date().toISOString(),
      mode,
      countingMethod,
      jumps,
      durationSeconds: Math.max(elapsedSeconds, finalActive),
      activeSeconds: finalActive,
      avgRpm: finalAvgRpm,
      peakRpm: Math.max(peakRpm, finalAvgRpm),
      calories: estimateCalories(settings.weightKg, finalActive, finalAvgRpm),
      targetJumps: mode === 'target' ? targetJumps : undefined,
      roundsCompleted:
        mode === 'interval'
          ? intervalPhase === 'finished'
            ? intervalConfig.rounds
            : currentRound
          : undefined,
      totalRounds: mode === 'interval' ? intervalConfig.rounds : undefined,
      note: sessionNote.trim() || undefined,
    };

    onSaveSession(session);
    resetWorkout();
    setSavedToast(`บันทึกเซสชัน ${session.jumps.toLocaleString()} ครั้ง เรียบร้อยแล้ว`);
    window.setTimeout(() => setSavedToast(null), 4000);
  };

  // Ring progress computation (0 to 1)
  const ringProgress = useMemo(() => {
    if (mode === 'target') {
      return Math.min(1, targetJumps > 0 ? jumps / targetJumps : 0);
    }
    if (mode === 'interval') {
      if (intervalPhase === 'work' && intervalConfig.workSeconds > 0) {
        return 1 - phaseSecondsLeft / intervalConfig.workSeconds;
      }
      if (intervalPhase === 'rest' && intervalConfig.restSeconds > 0) {
        return 1 - phaseSecondsLeft / intervalConfig.restSeconds;
      }
      if (intervalPhase === 'finished') return 1;
      return 0;
    }
    // Free mode: daily goal ring
    return Math.min(1, settings.dailyJumpGoal > 0 ? (todayJumps + jumps) / settings.dailyJumpGoal : 0);
  }, [
    mode,
    jumps,
    targetJumps,
    intervalPhase,
    intervalConfig,
    phaseSecondsLeft,
    todayJumps,
    settings.dailyJumpGoal,
  ]);

  const radius = 104;
  const circumference = 2 * Math.PI * radius;
  const strokeOffset = circumference * (1 - ringProgress);

  const phaseText = useMemo(() => {
    if (mode === 'free') return isRunning ? 'กำลังจับเวลาและนับรอบ' : hasStarted ? 'หยุดชั่วคราว' : 'พร้อมเริ่มฝึก';
    if (mode === 'target') {
      return `เป้าหมาย ${targetJumps.toLocaleString()} ครั้ง`;
    }
    switch (intervalPhase) {
      case 'idle':
        return `${intervalConfig.rounds} รอบ · ฝึก ${intervalConfig.workSeconds} วิ / พัก ${intervalConfig.restSeconds} วิ`;
      case 'countdown':
        return `เตรียมตัวให้พร้อม · รอบที่ ${currentRound}/${intervalConfig.rounds}`;
      case 'work':
        return `ช่วงฝึกซ้อม · รอบที่ ${currentRound}/${intervalConfig.rounds}`;
      case 'rest':
        return `ช่วงพักหายใจ · รอบที่ ${currentRound}/${intervalConfig.rounds}`;
      case 'finished':
        return `เสร็จสิ้นครบ ${intervalConfig.rounds} รอบ`;
    }
  }, [mode, isRunning, hasStarted, targetJumps, intervalPhase, intervalConfig, currentRound]);

  const ringStrokeColor =
    mode === 'interval' && intervalPhase === 'rest'
      ? 'stroke-emerald-600'
      : mode === 'interval' && intervalPhase === 'countdown'
      ? 'stroke-amber-500'
      : 'stroke-orange-600';

  return (
    <div className="space-y-6">
      {savedToast && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm font-medium"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{savedToast}</span>
          </div>
          <button
            type="button"
            onClick={() => setSavedToast(null)}
            className="text-xs text-emerald-700 hover:text-emerald-900 font-semibold cursor-pointer"
          >
            ปิด
          </button>
        </div>
      )}

      {/* Main 2-Column Athletic Telemetry Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left Dominant Focal Stage (7 cols) */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 flex flex-col justify-between gap-6">
          {/* Mode Selector + Sound Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div
              className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl"
              role="tablist"
              aria-label="โหมดฝึกซ้อม"
            >
              {(['free', 'interval', 'target'] as WorkoutMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={mode === m}
                  onClick={() => handleModeChange(m)}
                  className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                    mode === m
                      ? 'bg-white text-slate-900 shadow-sm font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {getModeLabel(m)}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  handleCountingMethodChange(countingMethod === 'camera' ? 'manual' : 'camera')
                }
                className={`inline-flex items-center gap-2 px-3 py-2 min-h-[40px] rounded-xl border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  countingMethod === 'camera'
                    ? 'bg-orange-600 border-orange-600 text-white hover:bg-orange-700'
                    : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                }`}
              >
                <Camera className={`w-4 h-4 ${countingMethod === 'camera' ? 'text-white' : 'text-orange-600'}`} />
                <span>{countingMethod === 'camera' ? 'โหมดกล้อง (เปิดอยู่)' : 'ใช้กล้องนับ'}</span>
              </button>

              <button
                type="button"
                onClick={() => onUpdateSettings({ soundEnabled: !settings.soundEnabled })}
                aria-label={settings.soundEnabled ? 'ปิดเสียงแจ้งเตือน' : 'เปิดเสียงแจ้งเตือน'}
                className="inline-flex items-center gap-2 px-3 py-2 min-h-[40px] rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {settings.soundEnabled ? (
                  <Volume2 className="w-4 h-4 text-orange-600" />
                ) : (
                  <VolumeX className="w-4 h-4 text-slate-400" />
                )}
                <span className="hidden sm:inline">
                  {settings.soundEnabled ? 'เสียงเปิดอยู่' : 'เสียงปิดอยู่'}
                </span>
              </button>
            </div>
          </div>

          {/* Central Dial & Readout */}
          <div className="flex flex-col items-center justify-center py-2">
            <div className="relative w-60 h-60 sm:w-64 sm:h-64 flex items-center justify-center">
              <svg
                className="w-full h-full -rotate-90"
                viewBox="0 0 240 240"
                aria-hidden="true"
              >
                <circle
                  cx="120"
                  cy="120"
                  r={radius}
                  fill="none"
                  strokeWidth="12"
                  className="stroke-slate-100"
                />
                <circle
                  cx="120"
                  cy="120"
                  r={radius}
                  fill="none"
                  strokeWidth="12"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={strokeOffset}
                  className={`${ringStrokeColor} transition-[stroke-dashoffset] duration-200`}
                />
              </svg>

              <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-4">
                <span className="text-xs font-medium text-slate-500">จำนวนครั้ง</span>
                <div
                  className={`text-6xl sm:text-7xl font-extrabold tracking-tight text-slate-900 font-display tabular-nums transition-transform duration-100 ${
                    tapPulse ? 'scale-105 text-orange-600' : 'scale-100'
                  }`}
                >
                  {jumps.toLocaleString()}
                </div>

                {mode === 'interval' ? (
                  <div className="mt-1 flex items-center gap-2 font-mono tabular-nums">
                    <span
                      className={`text-2xl font-bold ${
                        intervalPhase === 'rest'
                          ? 'text-emerald-600'
                          : intervalPhase === 'countdown'
                          ? 'text-amber-600'
                          : 'text-slate-800'
                      }`}
                    >
                      {formatDuration(phaseSecondsLeft)}
                    </span>
                    <span className="text-xs text-slate-400">/</span>
                    <span className="text-sm text-slate-500">{formatDuration(elapsedSeconds)}</span>
                  </div>
                ) : (
                  <div className="mt-1 font-mono tabular-nums text-2xl font-bold text-slate-800">
                    {formatDuration(elapsedSeconds)}
                  </div>
                )}
              </div>
            </div>

            <p className="mt-3 text-sm font-medium text-slate-600 text-center">{phaseText}</p>
          </div>

          {countingMethod === 'camera' && (
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200">
              <CameraJumpTracker
                sensitivity={settings.cameraSensitivity}
                facing={settings.cameraFacing}
                canCountJump={mode !== 'interval' || intervalPhase === 'work'}
                jumps={jumps}
                timerText={
                  mode === 'interval'
                    ? formatDuration(phaseSecondsLeft)
                    : formatDuration(elapsedSeconds)
                }
                phaseText={phaseText}
                isRunning={isRunning}
                onToggleRunning={toggleRunning}
                onJumpDetected={() => {
                  workoutAudio.unlock();
                  registerJump(true);
                }}
                onChangeSensitivity={(val) => onUpdateSettings({ cameraSensitivity: val })}
                onChangeFacing={(facing) => onUpdateSettings({ cameraFacing: facing })}
              />
            </div>
          )}

          {/* Primary Tactile Tap-to-Count Pad + Undo */}
          <div className="space-y-3">
            <div className="flex items-stretch gap-3">
              <button
                type="button"
                onClick={() => {
                  workoutAudio.unlock();
                  if (mode === 'interval' && intervalPhase === 'idle') {
                    startWorkout();
                  }
                  registerJump(true);
                }}
                className="flex-1 min-h-[84px] sm:min-h-[96px] px-6 py-4 rounded-2xl bg-orange-600 hover:bg-orange-700 active:scale-[0.98] text-white transition-all flex flex-col items-center justify-center gap-1 cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2"
              >
                <div className="flex items-center gap-2 text-lg sm:text-xl font-bold">
                  <Plus className="w-6 h-6" />
                  <span>แตะเพื่อนับ +1 ครั้ง</span>
                </div>
                <span className="text-xs text-orange-100">
                  หรือกดปุ่ม Spacebar / ลูกศรขึ้น บนคีย์บอร์ด
                </span>
              </button>

              <button
                type="button"
                onClick={() => setJumps((prev) => Math.max(0, prev - 1))}
                disabled={jumps === 0}
                aria-label="ลดจำนวน 1 ครั้ง"
                className="w-16 sm:w-20 min-h-[84px] sm:min-h-[96px] rounded-2xl border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none text-slate-700 flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer"
              >
                <Minus className="w-5 h-5" />
                <span className="text-xs font-semibold tabular-nums">-1</span>
              </button>
            </div>

            {/* Timer Playback & Save Controls */}
            <div className="grid grid-cols-3 gap-3">
              <button
                type="button"
                onClick={toggleRunning}
                className={`min-h-[48px] px-4 py-2.5 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                  isRunning
                    ? 'bg-slate-900 hover:bg-slate-800 text-white'
                    : 'bg-slate-900 hover:bg-slate-800 text-white'
                }`}
              >
                {isRunning ? (
                  <>
                    <Pause className="w-4 h-4" />
                    <span>พักชั่วคราว</span>
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4 fill-current" />
                    <span>{hasStarted ? 'ทำต่อ' : 'เริ่มจับเวลา'}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={stopAndReview}
                disabled={jumps === 0 && elapsedSeconds === 0}
                className="min-h-[48px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:pointer-events-none text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Save className="w-4 h-4" />
                <span>จบและบันทึก</span>
              </button>

              <button
                type="button"
                onClick={resetWorkout}
                disabled={!hasStarted && jumps === 0 && elapsedSeconds === 0}
                className="min-h-[48px] px-4 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 disabled:opacity-40 disabled:pointer-events-none text-slate-700 font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-4 h-4" />
                <span>รีเซ็ต</span>
              </button>
            </div>
          </div>
        </section>

        {/* Right Configuration & Sensor Telemetry Panel (5 cols) */}
        <aside className="lg:col-span-5 flex flex-col gap-6">
          {/* 2x2 Live Telemetry Metrics */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6">
            <h2 className="text-sm font-semibold text-slate-900 mb-4">ข้อมูลขณะฝึกซ้อม</h2>
            <div className="grid grid-cols-2 gap-4">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100">
                <div className="text-xs text-slate-500">จังหวะปัจจุบัน</div>
                <div className="mt-1 text-2xl font-bold text-slate-900 font-mono tabular-nums">
                  {liveRpm}{' '}
                  <span className="text-xs font-sans font-normal text-slate-500">รอบ/นาที</span>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100">
                <div className="text-xs text-slate-500">จังหวะเฉลี่ย</div>
                <div className="mt-1 text-2xl font-bold text-slate-900 font-mono tabular-nums">
                  {avgRpm}{' '}
                  <span className="text-xs font-sans font-normal text-slate-500">รอบ/นาที</span>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100">
                <div className="text-xs text-slate-500">เผาผลาญโดยประมาณ</div>
                <div className="mt-1 text-2xl font-bold text-orange-600 font-mono tabular-nums">
                  {calories.toFixed(1)}{' '}
                  <span className="text-xs font-sans font-normal text-slate-500">kcal</span>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100">
                <div className="text-xs text-slate-500">สะสมวันนี้</div>
                <div className="mt-1 text-2xl font-bold text-slate-900 font-mono tabular-nums">
                  {(todayJumps + jumps).toLocaleString()}
                  <span className="text-xs font-sans font-normal text-slate-500">
                    {' '}
                    / {settings.dailyJumpGoal.toLocaleString()}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Mode-Specific Settings (Target or Interval) */}
          {mode === 'interval' && (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">ตั้งค่าจับเวลา HIIT</h2>
                <Timer className="w-4 h-4 text-slate-400" />
              </div>

              <div className="grid grid-cols-2 gap-2">
                {INTERVAL_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    disabled={isRunning}
                    onClick={() => {
                      setIntervalConfig(preset.config);
                      setPhaseSecondsLeft(preset.config.workSeconds);
                      setCurrentRound(1);
                      setIntervalPhase('idle');
                    }}
                    className="px-3 py-2 text-left text-xs font-medium rounded-xl border border-slate-200 hover:border-orange-300 hover:bg-orange-50/50 disabled:opacity-50 text-slate-700 transition-colors cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-3 gap-3 pt-2 border-t border-slate-100">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">ฝึก (วินาที)</label>
                  <input
                    type="number"
                    min={5}
                    max={600}
                    disabled={isRunning}
                    value={intervalConfig.workSeconds}
                    onChange={(e) => {
                      const val = Math.max(5, Math.min(600, Number(e.target.value) || 30));
                      setIntervalConfig((c) => ({ ...c, workSeconds: val }));
                      if (intervalPhase === 'idle') setPhaseSecondsLeft(val);
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-orange-500 disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">พัก (วินาที)</label>
                  <input
                    type="number"
                    min={0}
                    max={300}
                    disabled={isRunning}
                    value={intervalConfig.restSeconds}
                    onChange={(e) => {
                      const val = Math.max(0, Math.min(300, Number(e.target.value) || 0));
                      setIntervalConfig((c) => ({ ...c, restSeconds: val }));
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-orange-500 disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">จำนวนรอบ</label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    disabled={isRunning}
                    value={intervalConfig.rounds}
                    onChange={(e) => {
                      const val = Math.max(1, Math.min(30, Number(e.target.value) || 1));
                      setIntervalConfig((c) => ({ ...c, rounds: val }));
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-orange-500 disabled:bg-slate-50"
                  />
                </div>
              </div>
            </div>
          )}

          {mode === 'target' && (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <h2 className="text-sm font-semibold text-slate-900">ตั้งเป้าหมายจำนวนครั้ง</h2>
              <div className="grid grid-cols-4 gap-2">
                {TARGET_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setTargetJumps(preset)}
                    className={`py-2 rounded-xl text-xs font-mono font-semibold border transition-colors cursor-pointer ${
                      targetJumps === preset
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">กำหนดเป้าหมายเอง (ครั้ง)</label>
                <input
                  type="number"
                  min={10}
                  max={20000}
                  step={50}
                  value={targetJumps}
                  onChange={(e) =>
                    setTargetJumps(Math.max(10, Math.min(20000, Number(e.target.value) || 100)))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>
            </div>
          )}

          {/* Counting Method Selector & Calibration */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4 flex-1">
            <h2 className="text-sm font-semibold text-slate-900">วิธีนับจำนวนกระโดด</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {(
                [
                  { id: 'camera', label: 'กล้องตรวจจับ', icon: Camera },
                  { id: 'manual', label: 'แตะ / คีย์บอร์ด', icon: Hand },
                  { id: 'mic', label: 'เสียงไมโครโฟน', icon: Mic },
                  { id: 'motion', label: 'เซ็นเซอร์มือถือ', icon: Smartphone },
                  { id: 'cadence', label: 'จังหวะเมโทรนอม', icon: Zap },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                const active = countingMethod === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleCountingMethodChange(item.id)}
                    className={`flex items-center gap-2 px-3 py-2.5 min-h-[44px] rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-orange-50 border-orange-500 text-orange-900 font-semibold'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-orange-600' : 'text-slate-400'}`} />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>

            {countingMethod === 'camera' && (
              <p className="text-xs text-slate-600 leading-relaxed">
                หน้าต่างกล้องแสดงอยู่ด้านบนแล้ว กดปุ่ม <span className="font-semibold text-slate-900">เปิดกล้องจับการกระโดด</span> แล้ววางมือถือห่างประมาณ 1.5–2 เมตรเพื่อเริ่มนับอัตโนมัติ
              </p>
            )}

            {countingMethod === 'manual' && (
              <p className="text-xs text-slate-500 leading-relaxed">
                แตะที่ปุ่มสีส้มขนาดใหญ่ด้านซ้าย หรือกดปุ่ม Spacebar / ลูกศรขึ้น เพื่อนับทุกครั้งที่กระโดด
              </p>
            )}

            {countingMethod === 'mic' && (
              <div className="space-y-3 pt-1">
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={micActive ? stopMicDetection : startMicDetection}
                    className={`inline-flex items-center gap-2 px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                      micActive
                        ? 'bg-rose-600 hover:bg-rose-700 text-white'
                        : 'bg-slate-900 hover:bg-slate-800 text-white'
                    }`}
                  >
                    {micActive ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                    <span>{micActive ? 'หยุดฟังเสียงไมโครโฟน' : 'เปิดไมโครโฟนจับเสียงเชือก'}</span>
                  </button>
                  <span className="text-xs font-mono tabular-nums text-slate-500">
                    ระดับเสียง: {micLevel}%
                  </span>
                </div>

                <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden relative">
                  <div
                    className="h-full bg-orange-500 transition-[width] duration-75"
                    style={{ width: `${micLevel}%` }}
                  />
                  <div
                    className="absolute top-0 bottom-0 w-0.5 bg-slate-900"
                    style={{ left: `${Math.max(12, 95 - settings.micSensitivity)}%` }}
                    title="ระดับเกณฑ์ตรวจจับ"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs text-slate-600 mb-1">
                    <span>ความไวในการตรวจจับเสียง</span>
                    <span className="font-mono tabular-nums">{settings.micSensitivity}%</span>
                  </div>
                  <input
                    type="range"
                    min={15}
                    max={85}
                    value={settings.micSensitivity}
                    onChange={(e) => onUpdateSettings({ micSensitivity: Number(e.target.value) })}
                    className="w-full accent-orange-600"
                  />
                </div>

                {micError && <p className="text-xs text-rose-600 font-medium">{micError}</p>}
              </div>
            )}

            {countingMethod === 'motion' && (
              <div className="space-y-3 pt-1">
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={motionActive ? stopMotionDetection : startMotionDetection}
                    className={`inline-flex items-center gap-2 px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                      motionActive
                        ? 'bg-rose-600 hover:bg-rose-700 text-white'
                        : 'bg-slate-900 hover:bg-slate-800 text-white'
                    }`}
                  >
                    <Smartphone className="w-4 h-4" />
                    <span>{motionActive ? 'ปิดเซ็นเซอร์จับการกระโดด' : 'เปิดเซ็นเซอร์จับแรงสั่นสะเทือน'}</span>
                  </button>
                  <span className="text-xs font-mono tabular-nums text-slate-500">
                    แรง: {motionMagnitude} m/s²
                  </span>
                </div>

                <div>
                  <div className="flex justify-between text-xs text-slate-600 mb-1">
                    <span>เกณฑ์แรงกระโดด (ค่าน้อย = ไวขึ้น)</span>
                    <span className="font-mono tabular-nums">{settings.motionSensitivity} m/s²</span>
                  </div>
                  <input
                    type="range"
                    min={12}
                    max={30}
                    step={0.5}
                    value={settings.motionSensitivity}
                    onChange={(e) =>
                      onUpdateSettings({ motionSensitivity: Number(e.target.value) })
                    }
                    className="w-full accent-orange-600"
                  />
                </div>
                <p className="text-xs text-slate-500">
                  เหมาะสำหรับพกสมาร์ตโฟนไว้ในกระเป๋ากางเกงหรือปลอกแขนขณะกระโดด
                </p>
                {motionError && <p className="text-xs text-rose-600 font-medium">{motionError}</p>}
              </div>
            )}

            {countingMethod === 'cadence' && (
              <div className="space-y-3 pt-1">
                <div>
                  <div className="flex justify-between text-xs text-slate-600 mb-1">
                    <span>ความเร็วจังหวะเมโทรนอม</span>
                    <span className="font-mono font-semibold tabular-nums text-slate-900">
                      {settings.cadenceBpm} รอบ/นาที
                    </span>
                  </div>
                  <input
                    type="range"
                    min={80}
                    max={180}
                    step={5}
                    value={settings.cadenceBpm}
                    onChange={(e) => onUpdateSettings({ cadenceBpm: Number(e.target.value) })}
                    className="w-full accent-orange-600"
                  />
                </div>
                <label className="flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={cadenceAutoCount}
                    onChange={(e) => setCadenceAutoCount(e.target.checked)}
                    className="w-4 h-4 rounded accent-orange-600"
                  />
                  <span>นับจำนวนอัตโนมัติตามจังหวะเสียงระหว่างจับเวลา</span>
                </label>
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Save Session Summary Modal */}
      {showSummaryModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="summary-modal-title"
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-5 shadow-xl">
            <div>
              <h3 id="summary-modal-title" className="text-lg font-bold text-slate-900">
                สรุปผลการกระโดดเชือก
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                {getModeLabel(mode)} · {getCountingMethodLabel(countingMethod)}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100">
                <div className="text-xs text-slate-500">จำนวนกระโดด</div>
                <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-0.5">
                  {jumps.toLocaleString()} ครั้ง
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100">
                <div className="text-xs text-slate-500">ระยะเวลา</div>
                <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-0.5">
                  {formatDuration(elapsedSeconds)}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100">
                <div className="text-xs text-slate-500">จังหวะเฉลี่ย</div>
                <div className="text-xl font-bold text-slate-900 font-mono tabular-nums mt-0.5">
                  {avgRpm} รอบ/นาที
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100">
                <div className="text-xs text-slate-500">เผาผลาญ</div>
                <div className="text-xl font-bold text-orange-600 font-mono tabular-nums mt-0.5">
                  {calories.toFixed(1)} kcal
                </div>
              </div>
            </div>

            <div>
              <label htmlFor="session-note" className="block text-xs font-medium text-slate-700 mb-1.5">
                บันทึกเพิ่มเติม (ไม่บังคับ)
              </label>
              <input
                id="session-note"
                type="text"
                maxLength={100}
                placeholder="เช่น ซ้อมจังหวะสม่ำเสมอ หรือ วอร์มอัพช่วงเย็น"
                value={sessionNote}
                onChange={(e) => setSessionNote(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowSummaryModal(false)}
                className="px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-200 hover:bg-slate-50 text-sm font-medium text-slate-700 cursor-pointer"
              >
                ฝึกต่อ
              </button>
              <button
                type="button"
                onClick={handleConfirmSave}
                className="px-5 py-2.5 min-h-[44px] rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-sm font-semibold cursor-pointer"
              >
                บันทึกสถิติ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
