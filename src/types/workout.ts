export type WorkoutMode = 'free' | 'interval' | 'target';

export type CountingMethod = 'manual' | 'camera' | 'mic' | 'motion' | 'cadence';

export type IntervalPhase = 'idle' | 'countdown' | 'work' | 'rest' | 'finished';

export interface IntervalConfig {
  workSeconds: number;
  restSeconds: number;
  rounds: number;
}

export interface WorkoutSession {
  id: string;
  dateISO: string; // Full ISO timestamp
  mode: WorkoutMode;
  countingMethod: CountingMethod;
  jumps: number;
  durationSeconds: number;
  activeSeconds: number;
  avgRpm: number;
  peakRpm: number;
  calories: number;
  targetJumps?: number;
  roundsCompleted?: number;
  totalRounds?: number;
  note?: string;
}

export interface UserSettings {
  weightKg: number;
  dailyJumpGoal: number;
  soundEnabled: boolean;
  defaultCountingMethod: CountingMethod;
  cameraSensitivity: number; // 15 to 90
  cameraFacing: 'user' | 'environment';
  micSensitivity: number; // 15 to 85
  motionSensitivity: number; // 12 to 30 m/s^2
  cadenceBpm: number; // 80 to 180
}

export type AppTab = 'workout' | 'stats' | 'history' | 'settings';
