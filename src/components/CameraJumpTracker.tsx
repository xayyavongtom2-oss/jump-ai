import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FilesetResolver, NormalizedLandmark, PoseLandmarker } from '@mediapipe/tasks-vision';
import {
  Camera,
  CameraOff,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RefreshCw,
} from 'lucide-react';

interface CameraJumpTrackerProps {
  sensitivity: number; // 15 to 90
  facing: 'user' | 'environment';
  canCountJump: boolean;
  jumps: number;
  timerText: string;
  phaseText?: string;
  isRunning: boolean;
  onToggleRunning: () => void;
  onJumpDetected: () => void;
  onChangeSensitivity: (val: number) => void;
  onChangeFacing: (facing: 'user' | 'environment') => void;
  onCameraActiveChange?: (active: boolean) => void;
}

// Key body skeleton connections (MediaPipe Pose 33-landmark indices)
const POSE_CONNECTIONS: [number, number][] = [
  // Torso
  [11, 12],
  [11, 23],
  [12, 24],
  [23, 24],
  // Left Arm
  [11, 13],
  [13, 15],
  // Right Arm
  [12, 14],
  [14, 16],
  // Left Leg
  [23, 25],
  [25, 27],
  [27, 29],
  [27, 31],
  // Right Leg
  [24, 26],
  [26, 28],
  [28, 30],
  [28, 32],
  // Head & Neck
  [0, 11],
  [0, 12],
];

const BODY_KEYPOINTS = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];

let cachedLandmarkerPromise: Promise<PoseLandmarker> | null = null;

async function getPoseLandmarker(): Promise<PoseLandmarker> {
  if (cachedLandmarkerPromise) return cachedLandmarkerPromise;

  cachedLandmarkerPromise = (async () => {
    const vision = await FilesetResolver.forVisionTasks('/wasm');
    const modelUrl =
      'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
    try {
      return await PoseLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: modelUrl,
          delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.45,
        minPosePresenceConfidence: 0.45,
        minTrackingConfidence: 0.45,
      });
    } catch {
      return await PoseLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: modelUrl,
          delegate: 'CPU',
        },
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.45,
        minPosePresenceConfidence: 0.45,
        minTrackingConfidence: 0.45,
      });
    }
  })();

  try {
    return await cachedLandmarkerPromise;
  } catch (err) {
    cachedLandmarkerPromise = null;
    throw err;
  }
}

function isVisible(lm: NormalizedLandmark | undefined, minVis = 0.42): boolean {
  if (!lm) return false;
  return (lm.visibility ?? 1) >= minVis;
}

export const CameraJumpTracker: React.FC<CameraJumpTrackerProps> = ({
  sensitivity,
  facing,
  canCountJump,
  jumps,
  timerText,
  phaseText,
  isRunning,
  onToggleRunning,
  onJumpDetected,
  onChangeSensitivity,
  onChangeFacing,
  onCameraActiveChange,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const landmarkerRef = useRef<PoseLandmarker | null>(null);
  const lastVideoTimeRef = useRef<number>(-1);
  const lastDetectMsRef = useRef<number>(0);

  // AI Jump verification state (tracks real shoulders + hips + ankles)
  const restShoulderYRef = useRef<number | null>(null);
  const restHipYRef = useRef<number | null>(null);
  const smoothShoulderYRef = useRef<number | null>(null);
  const smoothHipYRef = useRef<number | null>(null);
  const jumpStateRef = useRef<'grounded' | 'airborne'>('grounded');
  const airborneAtRef = useRef(0);
  const lastJumpAtRef = useRef(0);
  const jumpFlashUntilRef = useRef(0);
  const liftHistoryRef = useRef<number[]>([]);

  const sensitivityRef = useRef(sensitivity);
  sensitivityRef.current = sensitivity;
  const canCountRef = useRef(canCountJump);
  canCountRef.current = canCountJump;
  const onJumpRef = useRef(onJumpDetected);
  onJumpRef.current = onJumpDetected;

  const [cameraActive, setCameraActive] = useState(false);
  const [modelLoading, setModelLoading] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [statusText, setStatusText] = useState<string>('ยังไม่ได้เปิดกล้อง');
  const [liftPercent, setLiftPercent] = useState<number>(0);
  const [visiblePointsCount, setVisiblePointsCount] = useState<number>(0);

  useEffect(() => {
    onCameraActiveChange?.(cameraActive);
  }, [cameraActive, onCameraActiveChange]);

  useEffect(() => {
    if (!isExpanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsExpanded(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isExpanded]);

  const resetTrackingState = useCallback(() => {
    restShoulderYRef.current = null;
    restHipYRef.current = null;
    smoothShoulderYRef.current = null;
    smoothHipYRef.current = null;
    jumpStateRef.current = 'grounded';
    liftHistoryRef.current = [];
    lastVideoTimeRef.current = -1;
    setLiftPercent(0);
    setVisiblePointsCount(0);
  }, []);

  const stopCamera = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    resetTrackingState();
    setCameraActive(false);
    setModelLoading(false);
    setStatusText('ปิดกล้องแล้ว');
  }, [resetTrackingState]);

  const drawSkeleton = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      landmarks: NormalizedLandmark[],
      w: number,
      h: number,
      isAirborne: boolean,
      isFlashing: boolean,
      restShoulderY: number | null,
      restHipY: number | null,
      liftRatio: number,
      thresholdRatio: number
    ) => {
      ctx.clearRect(0, 0, w, h);

      // Draw resting reference lines for shoulders & hips
      ctx.save();
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = 1.5;
      if (restShoulderY !== null) {
        const sy = restShoulderY * h;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
        ctx.beginPath();
        ctx.moveTo(w * 0.15, sy);
        ctx.lineTo(w * 0.85, sy);
        ctx.stroke();
      }
      if (restHipY !== null) {
        const hy = restHipY * h;
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
        ctx.beginPath();
        ctx.moveTo(w * 0.15, hy);
        ctx.lineTo(w * 0.85, hy);
        ctx.stroke();
      }
      ctx.restore();

      const primaryColor = isFlashing ? '#f97316' : isAirborne ? '#4ade80' : '#22c55e';
      const lineWidth = Math.max(2.5, Math.min(5, w * 0.006));
      const dotRadius = Math.max(4, Math.min(7.5, w * 0.01));

      // Draw connecting skeleton bones
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineWidth = lineWidth;
      for (const [aIdx, bIdx] of POSE_CONNECTIONS) {
        const a = landmarks[aIdx];
        const b = landmarks[bIdx];
        if (!isVisible(a) || !isVisible(b)) continue;

        const isTorso =
          (aIdx === 11 || aIdx === 12 || aIdx === 23 || aIdx === 24) &&
          (bIdx === 11 || bIdx === 12 || bIdx === 23 || bIdx === 24);

        ctx.strokeStyle = isTorso ? primaryColor : 'rgba(255, 255, 255, 0.85)';
        ctx.beginPath();
        ctx.moveTo(a.x * w, a.y * h);
        ctx.lineTo(b.x * w, b.y * h);
        ctx.stroke();
      }
      ctx.restore();

      // Draw body joint dots
      ctx.save();
      for (const idx of BODY_KEYPOINTS) {
        const lm = landmarks[idx];
        if (!isVisible(lm)) continue;

        const px = lm.x * w;
        const py = lm.y * h;
        const isCore = idx === 11 || idx === 12 || idx === 23 || idx === 24;
        const isLower = idx >= 25;

        ctx.beginPath();
        ctx.arc(px, py, isCore ? dotRadius * 1.25 : dotRadius, 0, Math.PI * 2);
        ctx.fillStyle = isFlashing
          ? '#f97316'
          : isCore
          ? '#22c55e'
          : isLower
          ? '#38bdf8'
          : '#facc15';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
      }
      ctx.restore();

      // Draw live lift sparkline in bottom-right corner
      const hist = liftHistoryRef.current;
      if (hist.length > 1) {
        const chartW = Math.min(120, w * 0.24);
        const chartH = Math.min(48, h * 0.14);
        const baseX = w - chartW - 12;
        const baseY = h - 42;
        const maxScale = Math.max(thresholdRatio * 2.2, 0.12);

        ctx.save();
        ctx.fillStyle = 'rgba(15, 23, 42, 0.6)';
        ctx.fillRect(baseX - 4, baseY - chartH, chartW + 8, chartH + 4);

        const threshY = baseY - Math.min(chartH, (thresholdRatio / maxScale) * chartH);
        ctx.strokeStyle = 'rgba(249, 115, 22, 0.9)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(baseX, threshY);
        ctx.lineTo(baseX + chartW, threshY);
        ctx.stroke();

        ctx.setLineDash([]);
        ctx.strokeStyle = isFlashing ? '#fb923c' : '#4ade80';
        ctx.lineWidth = 2;
        ctx.beginPath();
        hist.forEach((val, i) => {
          const px = baseX + (i / 47) * chartW;
          const clamped = Math.max(0, Math.min(maxScale, val));
          const py = baseY - (clamped / maxScale) * chartH;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.stroke();

        // Suppress unused param lint
        void liftRatio;
        ctx.restore();
      }
    },
    []
  );

  const startCamera = useCallback(
    async (targetFacing: 'user' | 'environment') => {
      setCameraError(null);
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError('เบราว์เซอร์นี้ไม่รองรับการเปิดกล้อง (ต้องใช้งานผ่าน HTTPS)');
        return;
      }

      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      resetTrackingState();

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: targetFacing },
            width: { ideal: 640 },
            height: { ideal: 480 },
          },
          audio: false,
        });

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }

        setCameraActive(true);
        setModelLoading(true);
        setStatusText('กำลังโหลด AI ตรวจจับจุดร่างกาย...');

        try {
          landmarkerRef.current = await getPoseLandmarker();
          setModelLoading(false);
          setStatusText('ยืนให้เห็นช่วงตัวในกล้อง เพื่อจับจุดร่างกาย');
        } catch {
          setModelLoading(false);
          setCameraError('โหลดโมเดลตรวจจับร่างกายไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่');
          stopCamera();
          return;
        }

        const processFrame = () => {
          const video = videoRef.current;
          const overlay = overlayCanvasRef.current;
          const landmarker = landmarkerRef.current;

          if (!video || !streamRef.current || !landmarker) return;

          if (video.readyState >= 2 && video.videoWidth > 0) {
            if (overlay) {
              if (overlay.width !== video.videoWidth || overlay.height !== video.videoHeight) {
                overlay.width = video.videoWidth;
                overlay.height = video.videoHeight;
              }
            }

            if (video.currentTime !== lastVideoTimeRef.current) {
              lastVideoTimeRef.current = video.currentTime;
              const nowMs = Math.max(lastDetectMsRef.current + 1, performance.now());
              lastDetectMsRef.current = nowMs;

              const result = landmarker.detectForVideo(video, nowMs);
              const landmarks = result.landmarks?.[0];

              if (landmarks && landmarks.length >= 25) {
                const visibleCount = BODY_KEYPOINTS.filter((i) => isVisible(landmarks[i])).length;
                setVisiblePointsCount(visibleCount);

                const lShoulder = landmarks[11];
                const rShoulder = landmarks[12];
                const lHip = landmarks[23];
                const rHip = landmarks[24];
                const nose = landmarks[0];

                const hasShoulders = isVisible(lShoulder) && isVisible(rShoulder);
                const hasHips = isVisible(lHip) && isVisible(rHip);

                if (hasShoulders) {
                  const rawShoulderY = (lShoulder.y + rShoulder.y) / 2;
                  const rawHipY = hasHips
                    ? (lHip.y + rHip.y) / 2
                    : isVisible(nose)
                    ? rawShoulderY + Math.max(0.18, (rawShoulderY - nose.y) * 2.1)
                    : rawShoulderY + 0.25;

                  smoothShoulderYRef.current =
                    smoothShoulderYRef.current === null
                      ? rawShoulderY
                      : smoothShoulderYRef.current * 0.45 + rawShoulderY * 0.55;
                  smoothHipYRef.current =
                    smoothHipYRef.current === null
                      ? rawHipY
                      : smoothHipYRef.current * 0.45 + rawHipY * 0.55;

                  if (restShoulderYRef.current === null || restHipYRef.current === null) {
                    restShoulderYRef.current = smoothShoulderYRef.current;
                    restHipYRef.current = smoothHipYRef.current;
                  } else if (jumpStateRef.current === 'grounded') {
                    // Gently adapt resting posture baseline while standing
                    restShoulderYRef.current =
                      restShoulderYRef.current * 0.96 + smoothShoulderYRef.current * 0.04;
                    restHipYRef.current =
                      restHipYRef.current * 0.96 + smoothHipYRef.current * 0.04;
                  }

                  const torsoHeight = Math.max(
                    0.12,
                    Math.abs(restHipYRef.current - restShoulderYRef.current)
                  );
                  const shoulderLift =
                    (restShoulderYRef.current - smoothShoulderYRef.current) / torsoHeight;
                  const hipLift = (restHipYRef.current - smoothHipYRef.current) / torsoHeight;

                  // Real jump verification: BOTH shoulders and hips must elevate together
                  const coElevation = hasHips
                    ? Math.min(shoulderLift, hipLift) * 0.65 +
                      ((shoulderLift + hipLift) / 2) * 0.35
                    : shoulderLift;

                  // Sensitivity (15..90) -> required upward torso-relative lift (0.16 down to 0.045)
                  const thresholdUp = Math.max(
                    0.042,
                    0.185 - (sensitivityRef.current / 100) * 0.15
                  );
                  const thresholdDown = thresholdUp * 0.35;
                  const now = Date.now();

                  if (jumpStateRef.current === 'grounded') {
                    if (
                      coElevation >= thresholdUp &&
                      shoulderLift >= thresholdUp * 0.6 &&
                      (!hasHips || hipLift >= thresholdUp * 0.6)
                    ) {
                      jumpStateRef.current = 'airborne';
                      airborneAtRef.current = now;
                      setStatusText('AI ตรวจพบตัวลอยขึ้น (ไหล่+สะโพกยกพร้อมกัน)');
                    } else {
                      setStatusText(
                        hasHips
                          ? `AI จับจุดร่างกายครบ (${visibleCount} จุด) · พร้อมนับ`
                          : `AI จับช่วงบน (${visibleCount} จุด) · ถอยอีกนิดจะแม่นยำขึ้น`
                      );
                    }
                  } else {
                    if (now - airborneAtRef.current > 950) {
                      jumpStateRef.current = 'grounded';
                      restShoulderYRef.current = smoothShoulderYRef.current;
                      restHipYRef.current = smoothHipYRef.current;
                      setStatusText('ปรับระดับท่ายืนอ้างอิงใหม่');
                    } else if (coElevation <= thresholdDown) {
                      jumpStateRef.current = 'grounded';
                      if (now - lastJumpAtRef.current >= 220) {
                        lastJumpAtRef.current = now;
                        jumpFlashUntilRef.current = now + 260;
                        if (canCountRef.current) {
                          onJumpRef.current();
                        }
                        setStatusText('ลงพื้นยืนยันกระโดดจริง · นับ +1 ครั้ง');
                      }
                    }
                  }

                  const clampedLift = Math.max(0, coElevation);
                  setLiftPercent(
                    Math.min(100, Math.round((clampedLift / (thresholdUp * 1.5)) * 100))
                  );
                  liftHistoryRef.current.push(clampedLift);
                  if (liftHistoryRef.current.length > 48) {
                    liftHistoryRef.current.shift();
                  }

                  if (overlay) {
                    const oCtx = overlay.getContext('2d');
                    if (oCtx) {
                      drawSkeleton(
                        oCtx,
                        landmarks,
                        overlay.width,
                        overlay.height,
                        jumpStateRef.current === 'airborne',
                        now < jumpFlashUntilRef.current,
                        restShoulderYRef.current,
                        restHipYRef.current,
                        clampedLift,
                        thresholdUp
                      );
                    }
                  }
                } else {
                  setStatusText('AI มองไม่เห็นช่วงไหล่ กรุณาถอยห่างจากกล้อง');
                  if (overlay) {
                    const oCtx = overlay.getContext('2d');
                    if (oCtx) {
                      drawSkeleton(
                        oCtx,
                        landmarks,
                        overlay.width,
                        overlay.height,
                        false,
                        false,
                        restShoulderYRef.current,
                        restHipYRef.current,
                        0,
                        0.08
                      );
                    }
                  }
                }
              } else {
                setVisiblePointsCount(0);
                setStatusText('ไม่พบร่างกายในกล้อง กรุณายืนในกรอบ');
                if (overlay) {
                  const oCtx = overlay.getContext('2d');
                  oCtx?.clearRect(0, 0, overlay.width, overlay.height);
                }
              }
            }
          }

          rafRef.current = requestAnimationFrame(processFrame);
        };

        rafRef.current = requestAnimationFrame(processFrame);
      } catch {
        setCameraError(
          'ไม่สามารถเปิดกล้องได้ กรุณาอนุญาตการใช้กล้องในเบราว์เซอร์ หรือตรวจสอบว่าอุปกรณ์มีกล้องพร้อมใช้งาน'
        );
        stopCamera();
      }
    },
    [drawSkeleton, resetTrackingState, stopCamera]
  );

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const handleToggleFacing = () => {
    const nextFacing = facing === 'user' ? 'environment' : 'user';
    onChangeFacing(nextFacing);
    if (cameraActive) {
      startCamera(nextFacing);
    }
  };

  return (
    <div
      className={
        isExpanded
          ? 'fixed inset-0 z-50 bg-slate-950 text-white p-3 sm:p-5 flex flex-col gap-3'
          : 'space-y-3 pt-1'
      }
    >
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => (cameraActive ? stopCamera() : startCamera(facing))}
            className={`inline-flex items-center gap-2 px-3.5 py-2 min-h-[42px] rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              cameraActive
                ? 'bg-rose-600 hover:bg-rose-700 text-white'
                : 'bg-slate-900 hover:bg-slate-800 text-white border border-slate-700'
            }`}
          >
            {cameraActive ? <CameraOff className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
            <span>{cameraActive ? 'ปิดกล้อง' : 'เปิดกล้องจับจุดร่างกาย'}</span>
          </button>

          <button
            type="button"
            onClick={handleToggleFacing}
            className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[42px] rounded-xl border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              isExpanded
                ? 'border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-100'
                : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
            }`}
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{facing === 'user' ? 'กล้องหน้า' : 'กล้องหลัง'}</span>
          </button>

          {isExpanded && (
            <button
              type="button"
              onClick={onToggleRunning}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[42px] rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              {isRunning ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
              <span>{isRunning ? 'พักจับเวลา' : 'เริ่มจับเวลา'}</span>
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => setIsExpanded((v) => !v)}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[42px] rounded-xl border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            isExpanded
              ? 'border-slate-700 bg-slate-900 hover:bg-slate-800 text-white'
              : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-800'
          }`}
        >
          {isExpanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          <span>{isExpanded ? 'ย่อหน้าจอ' : 'ขยายกล้องให้ใหญ่'}</span>
        </button>
      </div>

      {/* Live Video Preview + AI Skeleton Canvas */}
      <div
        className={`relative w-full bg-slate-950 rounded-xl overflow-hidden border ${
          isExpanded
            ? 'flex-1 min-h-0 border-slate-800'
            : 'aspect-[4/3] border-slate-200'
        }`}
      >
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          className={`w-full h-full object-contain ${
            facing === 'user' ? 'scale-x-[-1]' : ''
          } ${cameraActive ? 'opacity-100' : 'opacity-0'}`}
        />

        <canvas
          ref={overlayCanvasRef}
          className={`absolute inset-0 w-full h-full object-contain pointer-events-none ${
            facing === 'user' ? 'scale-x-[-1]' : ''
          } ${cameraActive ? 'block' : 'hidden'}`}
        />

        {!isExpanded && (
          <button
            type="button"
            onClick={() => setIsExpanded(true)}
            aria-label="ขยายกล้องให้ใหญ่ขึ้น"
            className="absolute top-2.5 right-2.5 inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[36px] rounded-lg bg-slate-900/80 hover:bg-slate-900 text-white text-xs font-medium backdrop-blur-sm border border-white/15 transition-colors cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>ขยายใหญ่</span>
          </button>
        )}

        {isExpanded && (
          <div className="absolute top-3 left-3 sm:top-5 sm:left-5 px-4 py-3 sm:px-5 sm:py-4 rounded-2xl bg-slate-950/75 backdrop-blur-md border border-white/15 text-white pointer-events-none">
            <div className="text-[11px] sm:text-xs text-slate-300 font-medium">
              {phaseText || 'จำนวนกระโดด'}
            </div>
            <div className="flex items-baseline gap-4 mt-0.5">
              <span className="text-5xl sm:text-7xl font-extrabold font-display tabular-nums tracking-tight text-orange-400">
                {jumps.toLocaleString()}
              </span>
              <span className="text-xl sm:text-3xl font-mono font-bold tabular-nums text-white">
                {timerText}
              </span>
            </div>
          </div>
        )}

        {!cameraActive && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center text-slate-300 space-y-2">
            <Camera className="w-8 h-8 text-slate-400" />
            <p className="text-xs sm:text-sm font-medium text-slate-200">
              AI จับจุดโครงสร้างร่างกาย (หัว · ไหล่ · แขน · สะโพก · ขา)
            </p>
            <p className="text-[11px] sm:text-xs text-slate-400 max-w-xs">
              ระบบจะตรวจว่าไหล่และสะโพกขยับลอยขึ้นพร้อมกันจริงหรือไม่ เพื่อป้องกันการนับผิดเวลาแกว่งแขน
            </p>
          </div>
        )}

        {cameraActive && (
          <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-slate-900/80 backdrop-blur-sm text-white text-[11px] sm:text-xs">
            <span className="truncate font-medium">
              {modelLoading ? 'กำลังโหลดโมเดล AI...' : statusText}
            </span>
            <span className="font-mono tabular-nums shrink-0 text-orange-300">
              {visiblePointsCount > 0 ? `${visiblePointsCount} จุด · ยก ${liftPercent}%` : 'รอตรวจจับ'}
            </span>
          </div>
        )}
      </div>

      {/* Sensitivity Slider */}
      <div className={isExpanded ? 'bg-slate-900 border border-slate-800 rounded-xl px-4 py-2.5' : ''}>
        <div
          className={`flex justify-between text-xs mb-1 ${
            isExpanded ? 'text-slate-200' : 'text-slate-600'
          }`}
        >
          <span>ความไวในการจับการกระโดด</span>
          <span className="font-mono tabular-nums">{sensitivity}%</span>
        </div>
        <input
          type="range"
          min={15}
          max={90}
          value={sensitivity}
          onChange={(e) => onChangeSensitivity(Number(e.target.value))}
          className="w-full accent-orange-500"
        />
      </div>

      {cameraError && (
        <p className="text-xs text-rose-500 font-medium">{cameraError}</p>
      )}
    </div>
  );
};
