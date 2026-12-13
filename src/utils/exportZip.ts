import JSZip from 'jszip';

const projectFiles = import.meta.glob(
  [
    '/src/**/*.{ts,tsx,css}',
    '!/src/utils/exportZip.ts',
    '/index.html',
    '/package.json',
    '/tsconfig.json',
    '/vite.config.ts',
  ],
  { query: '?raw', import: 'default', eager: true }
) as Record<string, string>;

const STANDALONE_HTML = `<!doctype html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>นับกระโดดเชือก AI ตรวจจับร่างกาย</title>
  <style>
    * { box-sizing: border-box; font-family: system-ui, -apple-system, sans-serif; }
    body { margin: 0; background: #f8fafc; color: #0f172a; padding: 16px; }
    .container { max-width: 720px; margin: 0 auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 20px; }
    .stats { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 14px; }
    .count { font-size: 56px; font-weight: 800; color: #ea580c; line-height: 1; font-variant-numeric: tabular-nums; }
    .timer { font-size: 28px; font-weight: 700; font-family: monospace; font-variant-numeric: tabular-nums; }
    .controls { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
    button { padding: 10px 14px; border-radius: 10px; border: 1px solid #cbd5e1; background: #fff; font-weight: 600; cursor: pointer; font-size: 13px; }
    button.primary { background: #ea580c; color: #fff; border-color: #ea580c; }
    button.dark { background: #0f172a; color: #fff; border-color: #0f172a; }
    .cam-wrap { position: relative; width: 100%; aspect-ratio: 4/3; background: #020617; border-radius: 12px; overflow: hidden; }
    .cam-wrap.expanded { position: fixed; inset: 0; z-index: 50; width: 100vw; height: 100vh; border-radius: 0; }
    video, canvas { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
    .mirror video, .mirror canvas { transform: scaleX(-1); }
    .hud { position: absolute; bottom: 10px; left: 10px; right: 10px; background: rgba(15,23,42,0.8); color: #fff; padding: 8px 12px; border-radius: 8px; font-size: 12px; display: flex; justify-content: space-between; }
    .slider-row { margin-top: 12px; font-size: 13px; color: #475569; }
    input[type="range"] { width: 100%; accent-color: #ea580c; }
  </style>
</head>
<body>
  <div class="container">
    <div class="stats">
      <div>
        <div style="font-size:12px;color:#64748b;">จำนวนกระโดด</div>
        <div id="count" class="count">0</div>
      </div>
      <div style="text-align:right;">
        <div style="font-size:12px;color:#64748b;">เวลาฝึก</div>
        <div id="timer" class="timer">00:00</div>
      </div>
    </div>

    <div class="controls">
      <button id="btnCam" class="dark">เปิดกล้องจับจุดร่างกาย</button>
      <button id="btnFacing">สลับกล้อง (หน้า)</button>
      <button id="btnExpand">ขยายใหญ่</button>
      <button id="btnTimer" class="primary">เริ่มจับเวลา</button>
      <button id="btnReset">รีเซ็ต</button>
    </div>

    <div id="camWrap" class="cam-wrap mirror">
      <video id="video" playsinline muted autoplay></video>
      <canvas id="overlay"></canvas>
      <div class="hud">
        <span id="status">พร้อมใช้งาน · กดเปิดกล้อง</span>
        <span id="points">0 จุด</span>
      </div>
    </div>

    <div class="slider-row">
      <div style="display:flex;justify-content:space-between;">
        <span>ความไวในการจับการกระโดด</span>
        <span id="sensLabel">55%</span>
      </div>
      <input id="sens" type="range" min="15" max="90" value="55" />
    </div>
  </div>

  <script type="module">
    import { FilesetResolver, PoseLandmarker } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/+esm";

    const video = document.getElementById("video");
    const canvas = document.getElementById("overlay");
    const ctx = canvas.getContext("2d");
    const camWrap = document.getElementById("camWrap");
    const countEl = document.getElementById("count");
    const timerEl = document.getElementById("timer");
    const statusEl = document.getElementById("status");
    const pointsEl = document.getElementById("points");
    const sensEl = document.getElementById("sens");
    const sensLabel = document.getElementById("sensLabel");

    let jumps = 0, seconds = 0, timerId = null, running = false;
    let stream = null, landmarker = null, rafId = null, facing = "user";
    let restShoulderY = null, restHipY = null, smoothShoulderY = null, smoothHipY = null;
    let state = "grounded", airborneAt = 0, lastJumpAt = 0, lastVideoTime = -1;

    const CONNECTIONS = [[11,12],[11,23],[12,24],[23,24],[11,13],[13,15],[12,14],[14,16],[23,25],[25,27],[24,26],[26,28],[0,11],[0,12]];
    const JOINTS = [0,11,12,13,14,15,16,23,24,25,26,27,28];

    const fmt = (s) => \`\${String(Math.floor(s / 60)).padStart(2, "0")}:\${String(s % 60).padStart(2, "0")}\`;
    const vis = (lm) => lm && (lm.visibility ?? 1) >= 0.42;

    function toggleTimer(forceStart = false) {
      if (forceStart && running) return;
      running = forceStart ? true : !running;
      document.getElementById("btnTimer").textContent = running ? "พักชั่วคราว" : "เริ่มจับเวลา";
      clearInterval(timerId);
      if (running) timerId = setInterval(() => { seconds++; timerEl.textContent = fmt(seconds); }, 1000);
    }

    async function initAI() {
      if (landmarker) return landmarker;
      statusEl.textContent = "กำลังโหลด AI ตรวจจับร่างกาย...";
      const vision = await FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm");
      landmarker = await PoseLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
          delegate: "GPU"
        },
        runningMode: "VIDEO",
        numPoses: 1
      });
      return landmarker;
    }

    async function startCamera() {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: 640, height: 480 }, audio: false });
      video.srcObject = stream;
      await video.play();
      await initAI();
      statusEl.textContent = "AI พร้อมตรวจจับ · กระโดดในกรอบได้เลย";
      document.getElementById("btnCam").textContent = "ปิดกล้อง";
      loop();
    }

    function stopCamera() {
      cancelAnimationFrame(rafId);
      if (stream) stream.getTracks().forEach((t) => t.stop());
      stream = null;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      document.getElementById("btnCam").textContent = "เปิดกล้องจับจุดร่างกาย";
      statusEl.textContent = "ปิดกล้องแล้ว";
    }

    function loop() {
      if (!stream || !landmarker) return;
      if (video.readyState >= 2 && video.currentTime !== lastVideoTime) {
        lastVideoTime = video.currentTime;
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const res = landmarker.detectForVideo(video, performance.now());
        const lm = res.landmarks?.[0];
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        if (lm) {
          const countVis = JOINTS.filter((i) => vis(lm[i])).length;
          pointsEl.textContent = \`\${countVis} จุด\`;

          ctx.lineWidth = 3;
          ctx.strokeStyle = state === "airborne" ? "#4ade80" : "rgba(255,255,255,0.85)";
          for (const [a, b] of CONNECTIONS) {
            if (!vis(lm[a]) || !vis(lm[b])) continue;
            ctx.beginPath();
            ctx.moveTo(lm[a].x * canvas.width, lm[a].y * canvas.height);
            ctx.lineTo(lm[b].x * canvas.width, lm[b].y * canvas.height);
            ctx.stroke();
          }
          for (const i of JOINTS) {
            if (!vis(lm[i])) continue;
            ctx.beginPath();
            ctx.arc(lm[i].x * canvas.width, lm[i].y * canvas.height, 5, 0, Math.PI * 2);
            ctx.fillStyle = "#22c55e";
            ctx.fill();
            ctx.strokeStyle = "#fff";
            ctx.stroke();
          }

          if (vis(lm[11]) && vis(lm[12])) {
            const sy = (lm[11].y + lm[12].y) / 2;
            const hy = (vis(lm[23]) && vis(lm[24])) ? (lm[23].y + lm[24].y) / 2 : sy + 0.25;
            smoothShoulderY = smoothShoulderY === null ? sy : smoothShoulderY * 0.45 + sy * 0.55;
            smoothHipY = smoothHipY === null ? hy : smoothHipY * 0.45 + hy * 0.55;

            if (restShoulderY === null) {
              restShoulderY = smoothShoulderY;
              restHipY = smoothHipY;
            } else if (state === "grounded") {
              restShoulderY = restShoulderY * 0.96 + smoothShoulderY * 0.04;
              restHipY = restHipY * 0.96 + smoothHipY * 0.04;
            }

            const torso = Math.max(0.12, Math.abs(restHipY - restShoulderY));
            const sLift = (restShoulderY - smoothShoulderY) / torso;
            const hLift = (restHipY - smoothHipY) / torso;
            const coLift = Math.min(sLift, hLift) * 0.65 + ((sLift + hLift) / 2) * 0.35;
            const threshUp = Math.max(0.042, 0.185 - (Number(sensEl.value) / 100) * 0.15);
            const now = Date.now();

            if (state === "grounded" && coLift >= threshUp) {
              state = "airborne";
              airborneAt = now;
              statusEl.textContent = "ตรวจพบตัวลอยขึ้น...";
            } else if (state === "airborne") {
              if (now - airborneAt > 950) {
                state = "grounded";
              } else if (coLift <= threshUp * 0.35) {
                state = "grounded";
                if (now - lastJumpAt >= 220) {
                  lastJumpAt = now;
                  jumps++;
                  countEl.textContent = jumps;
                  toggleTimer(true);
                  statusEl.textContent = "ลงพื้น · นับ +1 ครั้ง";
                }
              }
            }
          }
        }
      }
      rafId = requestAnimationFrame(loop);
    }

    document.getElementById("btnCam").onclick = () => (stream ? stopCamera() : startCamera());
    document.getElementById("btnFacing").onclick = () => {
      facing = facing === "user" ? "environment" : "user";
      camWrap.classList.toggle("mirror", facing === "user");
      document.getElementById("btnFacing").textContent = \`สลับกล้อง (\${facing === "user" ? "หน้า" : "หลัง"})\`;
      if (stream) { stopCamera(); startCamera(); }
    };
    document.getElementById("btnExpand").onclick = () => {
      camWrap.classList.toggle("expanded");
      document.getElementById("btnExpand").textContent = camWrap.classList.contains("expanded") ? "ย่อหน้าจอ" : "ขยายใหญ่";
    };
    document.getElementById("btnTimer").onclick = () => toggleTimer(false);
    document.getElementById("btnReset").onclick = () => {
      jumps = 0; seconds = 0; running = false; clearInterval(timerId);
      countEl.textContent = "0"; timerEl.textContent = "00:00";
      document.getElementById("btnTimer").textContent = "เริ่มจับเวลา";
    };
    sensEl.oninput = () => { sensLabel.textContent = \`\${sensEl.value}%\`; };
  </script>
</body>
</html>`;

const README_TEXT = `จังหวะเชือก — เว็บนับกระโดดเชือกพร้อม AI กล้องจับจุดร่างกายและสถิติ

วิธีใช้งานมี 2 แบบ:
1. แบบเปิดไฟล์เดียวทันที (ไม่ต้องติดตั้ง Node.js):
   - ใช้ไฟล์ standalone-camera-jump.html เปิดผ่าน localhost หรือ HTTPS (เช่น Live Server ใน VS Code)

2. แบบโปรเจกต์เต็ม (React + Vite + Tailwind + สถิติ + HIIT):
   - เปิด Terminal ในโฟลเดอร์โปรเจกต์นี้
   - รันคำสั่ง: npm install
   - คัดลอกไฟล์ WASM สำหรับ MediaPipe:
     mkdir -p public && cp -r node_modules/@mediapipe/tasks-vision/wasm public/wasm
   - รันเซิร์ฟเวอร์: npm run dev
`;

export async function downloadProjectZip(): Promise<void> {
  const zip = new JSZip();

  for (const [filePath, content] of Object.entries(projectFiles)) {
    const cleanPath = filePath.replace(/^\//, '');
    zip.file(cleanPath, content);
  }

  zip.file('standalone-camera-jump.html', STANDALONE_HTML);
  zip.file('README.txt', README_TEXT);

  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'jump-rope-ai-source.zip';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
