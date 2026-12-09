"use strict";

const byId = (id) => document.getElementById(id);
const canvas = byId("canvas");
const feedback = byId("feedback");
const fieldLayer = byId("waveField");
const viewport = document.querySelector(".viewport");
const toolbar = document.querySelector(".toolbar");
const video = byId("video");
const status = byId("status");
const cameraButton = byId("startBtn");
const demoButton = byId("demoBtn");
const soundButton = byId("soundBtn");
const freezeButton = byId("freezeBtn");
const undoButton = byId("undoBtn");
const toolsMenu = byId("toolsMenu");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const settings = { ...Silk.defaults, smoothness: Number(byId("smoothSlider").value) };
const history = [];
const tracks = [];
let pulses = [];
let driftingCloths = [];
let camera = null;
let demo = null;
let view = "silk";
let fieldFrame = 0;
let fieldTime = 0;
let lastFieldUpdate = 0;
let frozen = false;
let hasMarks = false;
let gestureGroup = false;
let bridge = null;
let pendingFrame = 0;
let libraryPromise;
let noticeTimer;
const driftDuration = 1150;

for (const layer of [canvas, feedback, fieldLayer]) {
  layer.width = Silk.WIDTH;
  layer.height = Silk.HEIGHT;
}
const art = canvas.getContext("2d");
const overlay = feedback.getContext("2d");
const field = fieldLayer.getContext("2d");

function setStatus(message, tone = "") {
  clearTimeout(noticeTimer);
  if (status.textContent !== message) status.textContent = message;
  status.dataset.tone = tone;
}

function restingStatus() {
  if (frozen) setStatus("已定格 · 点击继续恢复手势");
  else if (camera?.ready) setStatus(view === "field" ? "移动手掌拨动波场 · 捏合聚光" : "请将手放入镜头 · 捏合拇指与食指开始绘制");
  else if (camera) setStatus("正在连接摄像头和手势模型…");
  else if (demo) setStatus("正在播放示范", "active");
  else if (view === "field") setStatus("开启摄像头拨动波场 · 也可播放示范");
  else setStatus("开启摄像头开始手势绘制");
}

function requestField() {
  if (view !== "field" || frozen || fieldFrame) return;
  fieldFrame = requestAnimationFrame(renderField);
}

function renderField(now) {
  fieldFrame = 0;
  if (frozen || view !== "field") return;
  if (now - lastFieldUpdate >= 32 || (!camera?.ready && !demo)) {
    fieldTime = now / 1000;
    lastFieldUpdate = now;
    let forces = tracks.map((hand) => ({
      ...hand.position,
      direction: hand.pose === "fist" ? -1 : 1,
      energy: (hand.pose === "pinch" ? 1.48 : hand.pose === "hover" ? 0.77 : 1.24) + hand.speed
    }));
    if (demo?.type === "field") {
      const elapsed = (now - demo.started) / 1000;
      forces = [{
        x: Silk.WIDTH * (0.52 + Math.sin(elapsed * 1.05) * 0.32),
        y: Silk.HEIGHT * (0.5 + Math.sin(elapsed * 1.64) * 0.27),
        direction: 1, energy: 1.46
      }];
      if (elapsed >= 5.3) {
        stopDemo();
        setStatus("波场示范已完成 · 可导出当前画面", "active");
      }
    }
    Silk.drawField(field, fieldTime, forces, settings);
  }
  if (camera?.ready || demo?.type === "field") requestField();
}

function updateLayers() {
  viewport.dataset.view = view;
  fieldLayer.hidden = view !== "field";
  requestField();
}

function redrawOverlay(time) {
  pendingFrame = 0;
  overlay.clearRect(0, 0, Silk.WIDTH, Silk.HEIGHT);
  for (const pulse of pulses) {
    const age = Math.min(1, Math.max(0, (time - pulse.start) / 780));
    pulse.age = age;
    Silk.drawPulse(age === 1 ? art : overlay, pulse.center, age, pulse.settings, pulse.seed);
  }
  pulses = pulses.filter((pulse) => pulse.age < 1);
  if (bridge) Silk.drawCloth(overlay, bridge, time);
  for (const cloth of driftingCloths) {
    const age = driftAge(cloth, time);
    Silk.drawCloth(age === 1 ? art : overlay, cloth, time, age);
  }
  driftingCloths = driftingCloths.filter((cloth) => driftAge(cloth, time) < 1);

  if (!frozen) {
    for (const hand of tracks) {
      const { x, y } = hand.position;
      const active = hand.pose !== "hover";
      overlay.strokeStyle = active ? "#c8ffed" : "#e7dfec99";
      overlay.lineWidth = 1.4;
      overlay.beginPath();
      overlay.arc(x, y, active ? 9 : 13, 0, Math.PI * 2);
      overlay.stroke();
      Silk.dot(overlay, x, y, active ? 2.8 : 2, active ? "#d8fff2" : "#f8f2fa");
    }
  }
  if (pulses.length || driftingCloths.length || bridge) requestOverlay();
  else if (!tracks.some((hand) => hand.pose === "pinch" || hand.pose === "fist")) gestureGroup = false;
}

function requestOverlay() {
  if (!pendingFrame) pendingFrame = requestAnimationFrame(redrawOverlay);
}

function driftAge(cloth, time) {
  return Math.max(0, Math.min(1, (time - cloth.released) / driftDuration));
}

function finishEffects() {
  const now = performance.now();
  for (const pulse of pulses) Silk.drawPulse(art, pulse.center, pulse.age, pulse.settings, pulse.seed);
  pulses = [];
  if (bridge) Silk.drawCloth(art, bridge, now);
  bridge = null;
  for (const cloth of driftingCloths) Silk.drawCloth(art, cloth, now, driftAge(cloth, now));
  driftingCloths = [];
  requestOverlay();
}

function pushHistory() {
  const copy = hasMarks ? Silk.makeLayer() : null;
  if (copy) copy.getContext("2d").drawImage(canvas, 0, 0);
  history.push(copy);
  if (history.length > 8) history.shift();
  undoButton.disabled = false;
}

function beginMark() {
  if (!gestureGroup) pushHistory();
  gestureGroup = true;
  hasMarks = true;
}

function updateBridge(first, second, time, style = settings) {
  if (distance(first, second) < 16) return;
  if (!bridge) {
    if (!demo) beginMark();
    bridge = {
      first, second, firstVelocity: { x: 0, y: 0 }, secondVelocity: { x: 0, y: 0 },
      settings: { ...style }, started: time, updated: time, seed: Math.round(time)
    };
    Sound.play("bridge");
    return;
  }
  const reordered = distance(bridge.first, second) + distance(bridge.second, first)
    < distance(bridge.first, first) + distance(bridge.second, second);
  if (reordered) [first, second] = [second, first];
  const seconds = Math.max(0.012, (time - bridge.updated) / 1000);
  const velocity = (next, previous, current) => {
    const ease = (axis) => current[axis] * 0.53 + Math.max(-720, Math.min(720, (next[axis] - previous[axis]) / seconds)) * 0.47;
    return { x: ease("x"), y: ease("y") };
  };
  bridge.firstVelocity = velocity(first, bridge.first, bridge.firstVelocity);
  bridge.secondVelocity = velocity(second, bridge.second, bridge.secondVelocity);
  Object.assign(bridge, { first, second, updated: time });
}

function releaseBridge(time) {
  if (!bridge) return;
  const cloth = { ...bridge, released: time };
  bridge = null;
  Sound.play("release");
  if (reducedMotion.matches) Silk.drawCloth(art, cloth, time, 1);
  else driftingCloths.push(cloth);
  requestOverlay();
}

function resetHands() {
  tracks.length = 0;
  bridge = null;
  gestureGroup = false;
  requestOverlay();
}

function finishTracks() {
  for (const hand of tracks) {
    Silk.finishStroke(art, hand.path, settings);
    hand.path = null;
  }
}

function clearArt() {
  art.clearRect(0, 0, Silk.WIDTH, Silk.HEIGHT);
  hasMarks = false;
  updateLayers();
}

function stopDemo() {
  if (!demo) return;
  cancelAnimationFrame(demo.frame);
  if (demo.type === "silk") finishEffects();
  demo = null;
  demoButton.textContent = "示范";
}

function demoClothPoints(progress) {
  const span = 205 + 560 * Math.sin(progress * Math.PI * 0.77) ** 1.38;
  const angle = -0.38 + 0.74 * Math.sin(progress * Math.PI * 1.28);
  const center = { x: 498 + progress ** 1.6 * 278, y: 330 + Math.sin(progress * Math.PI * 1.15) * 138 };
  const x = Math.cos(angle) * span / 2;
  const y = Math.sin(angle) * span / 2;
  return [{ x: center.x - x, y: center.y - y }, { x: center.x + x, y: center.y + y }];
}

function playDemo() {
  if (demo) {
    stopDemo();
    restingStatus();
    return;
  }
  if (camera) stopCamera();
  finishEffects();
  resetHands();
  if (frozen) toggleFreeze();
  const demoMode = view;
  void Sound.unlock().then(() => {
    if (view === demoMode && (demo?.type === demoMode || reducedMotion.matches)) {
      Sound.play(demoMode === "field" ? "pulse" : "stroke");
    }
  });
  if (view === "field") {
    if (reducedMotion.matches) {
      Silk.drawField(field, 0, [{ x: 950, y: 470, energy: 1.4, direction: 1 }], settings);
      setStatus("波场示范 · 可导出当前画面", "active");
      return;
    }
    demo = { type: "field", started: performance.now() };
    demoButton.textContent = "停止";
    requestField();
    restingStatus();
    return;
  }
  pushHistory();
  clearArt();
  const strokes = Silk.previewStrokes();
  for (const stroke of strokes) stroke.settings.glow *= 0.27;
  const end = strokes.length * Silk.previewSamples;
  const clothStyle = { ...settings, mode: "none", palette: "iris", width: 1.2, glow: 1.28 };
  if (reducedMotion.matches) {
    Silk.renderSample(art, strokes, 0, end);
    const [first, second] = demoClothPoints(0.88);
    const zero = { x: 0, y: 0 };
    Silk.drawCloth(art, { first, second, firstVelocity: zero, secondVelocity: zero, started: 0, settings: clothStyle, seed: 319 }, 2500, 1);
    hasMarks = true;
    setStatus("示范已完成 · 可导出或撤销", "active");
    return;
  }
  const start = performance.now();
  let rendered = 0;
  const step = (now) => {
    const elapsed = Math.max(0, now - start);
    const target = Math.min(end, Math.round(elapsed * end / 2660));
    Silk.renderSample(art, strokes, rendered, target);
    hasMarks ||= target >= 3;
    rendered = target;
    if (elapsed >= 1720 && elapsed < 4930) {
      const progress = (elapsed - 1720) / 3210;
      const [first, second] = demoClothPoints(progress);
      updateBridge(first, second, now, clothStyle);
      requestOverlay();
      setStatus(progress < 0.48 ? "双手拉丝 · 拉开，光幕绷紧" : "双手拉丝 · 转动，光幕起褶", "active");
    } else if (elapsed >= 4930 && bridge) {
      releaseBridge(now);
      setStatus("松开 · 光幕随惯性飘落", "active");
    }
    if (elapsed < 4930 + driftDuration || driftingCloths.length) demo.frame = requestAnimationFrame(step);
    else {
      stopDemo();
      setStatus("示范已完成 · 可导出或撤销", "active");
    }
  };
  demo = { type: "silk", frame: requestAnimationFrame(step) };
  demoButton.textContent = "停止";
  restingStatus();
}

function toggleFreeze() {
  stopDemo();
  finishTracks();
  finishEffects();
  resetHands();
  frozen = !frozen;
  freezeButton.setAttribute("aria-pressed", String(frozen));
  freezeButton.textContent = frozen ? "继续" : "定格";
  requestField();
  restingStatus();
}

function undo() {
  if (!history.length) return;
  stopDemo();
  pulses = [];
  driftingCloths = [];
  resetHands();
  clearArt();
  const entry = history.pop();
  if (entry) art.drawImage(entry, 0, 0);
  hasMarks = Boolean(entry);
  undoButton.disabled = !history.length;
  setStatus("已撤销");
  noticeTimer = setTimeout(restingStatus, 1300);
}

function exportImage(transparent) {
  const output = Silk.makeLayer();
  const ctx = output.getContext("2d");
  if (view === "field") ctx.drawImage(fieldLayer, 0, 0);
  ctx.drawImage(canvas, 0, 0);
  for (const pulse of pulses) Silk.drawPulse(ctx, pulse.center, pulse.age, pulse.settings, pulse.seed);
  const now = performance.now();
  if (bridge) Silk.drawCloth(ctx, bridge, now);
  for (const cloth of driftingCloths) Silk.drawCloth(ctx, cloth, now, driftAge(cloth, now));
  if (!transparent) {
    ctx.globalCompositeOperation = "destination-over";
    Silk.paintBackground(ctx);
  }
  output.toBlob((blob) => {
    if (!blob) {
      setStatus("导出失败 · 请重试", "error");
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `echo-silk-${transparent ? "overlay" : "artwork"}-${Date.now()}.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    setStatus(transparent ? "已导出透明 PNG" : "已导出黑底 PNG", "active");
    noticeTimer = setTimeout(restingStatus, 2200);
  }, "image/png");
}

function setOption(key, value) {
  if (settings[key] === value) return;
  finishTracks();
  for (const button of document.querySelectorAll(`[data-${key}]`)) {
    button.setAttribute("aria-pressed", String(button.dataset[key] === value));
  }
  settings[key] = value;
  requestField();
}

for (const button of document.querySelectorAll("[data-mode], [data-palette], [data-brush]")) {
  const [key, value] = Object.entries(button.dataset)[0];
  button.addEventListener("click", () => setOption(key, value));
}
for (const [id, key] of [["widthSlider", "width"], ["glowSlider", "glow"], ["smoothSlider", "smoothness"]]) {
  byId(id).addEventListener("input", (event) => {
    if (key === "width" || key === "glow") finishTracks();
    settings[key] = Number(event.target.value);
    requestField();
  });
}
for (const button of document.querySelectorAll("[data-view]")) {
  button.addEventListener("click", () => {
    if (view === button.dataset.view) return;
    stopDemo();
    finishTracks();
    finishEffects();
    resetHands();
    view = button.dataset.view;
    for (const option of document.querySelectorAll("[data-view]")) {
      option.setAttribute("aria-pressed", String(option.dataset.view === view));
    }
    if (view === "field") Silk.drawField(field, fieldTime, [], settings);
    updateLayers();
    restingStatus();
  });
}
demoButton.addEventListener("click", playDemo);
freezeButton.addEventListener("click", toggleFreeze);
undoButton.addEventListener("click", undo);
document.addEventListener("pointerdown", (event) => {
  if (toolsMenu.open && !toolsMenu.contains(event.target)) toolsMenu.open = false;
});
byId("clearBtn").addEventListener("click", () => {
  stopDemo();
  finishEffects();
  resetHands();
  if (hasMarks) pushHistory();
  clearArt();
  setStatus(view === "field" ? "已清空手绘光迹" : "画布已清空");
  noticeTimer = setTimeout(restingStatus, 1300);
});
byId("savePngBtn").addEventListener("click", () => exportImage(false));
byId("saveOverlayBtn").addEventListener("click", () => exportImage(true));
window.addEventListener("keydown", (event) => {
  if (toolbar.inert) return;
  const target = event.target;
  if (event.key === "Escape" && toolsMenu.open) {
    toolsMenu.open = false;
    toolsMenu.querySelector("summary").focus();
    return;
  }
  if (event.altKey || event.repeat || target.closest?.("input, textarea, select, [contenteditable]")) return;
  if (event.code === "Space" && !event.ctrlKey && !event.metaKey) {
    if (target.closest?.("button, summary")) return;
    event.preventDefault();
    toggleFreeze();
  } else if (event.key.toLowerCase() === "z" && !event.shiftKey && history.length) {
    event.preventDefault();
    undo();
  } else if (/^[1-4]$/.test(event.key) && !event.ctrlKey && !event.metaKey) {
    setOption("brush", ["silk", "aurora", "prism", "dust"][Number(event.key) - 1]);
  }
});

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function mapToCanvas(p, frame) {
  // Match the mirrored preview and reserve a small margin for natural hand travel.
  const fraction = (value) => Math.max(0.018, Math.min(0.982, (value - 0.075) / 0.85));
  return {
    x: Silk.WIDTH / 2 + frame.width * (fraction(1 - p.x) - 0.5),
    y: Silk.HEIGHT / 2 + frame.height * (fraction(p.y) - 0.5)
  };
}

function readPose(landmarks, aspect, previous) {
  const points = landmarks.map((p) => ({ x: p.x * aspect, y: p.y }));
  const wrist = points[0];
  const size = Math.max(0.02, (distance(wrist, points[9]) + distance(points[5], points[17])) / 2);
  const pinch = distance(points[4], points[8]) / size;
  // Separate thresholds for entering and exiting a pinch keep the pen from chattering.
  if (pinch < (previous === "pinch" ? 0.48 : 0.33)) return "pinch";
  const fingers = [5, 9, 13, 17].map((base) => {
    const joint = points[base + 1];
    const tip = points[base + 3];
    return distance(wrist, tip) > distance(wrist, joint) + size * 0.13
      && distance(points[base], tip) > distance(points[base], joint) * 1.62;
  });
  if (fingers.every(Boolean)) return "palm";
  const tuckedIndex = distance(points[8], points[5]) < size * 0.84;
  return fingers.every((extended) => !extended) && tuckedIndex ? "fist" : "hover";
}

function drawGesture(hand, now, releasingCloth) {
  if (hand.pose === "pinch") {
    if (!hand.path) hand.path = { seed: now % 97, travel: 0 };
    if (hand.path.source && distance(hand.path.source, hand.position) >= 2.5) {
      if (hand.path.travel === 0) Sound.play("stroke");
      beginMark();
    }
    Silk.drawTo(art, hand.path, hand.position, settings);
  } else {
    Silk.finishStroke(art, hand.path, settings);
    hand.path = null;
  }

  if (hand.pose === "palm" && hand.entered && !releasingCloth) {
    beginMark();
    Sound.play("pulse");
    pulses.push({ center: hand.position, start: now, age: 0, settings: { ...settings }, seed: Math.round(now) });
  }
  if (hand.pose === "fist" && (!hand.mark || (now - hand.mark.time > 160 && distance(hand.mark, hand.position) > 14))) {
    beginMark();
    if (!hand.mark) Sound.play("vortex");
    Silk.drawVortex(art, hand.position, now / 180, settings);
    hand.mark = { ...hand.position, time: now };
  }
  if (hand.pose !== "fist") hand.mark = null;
}

function onHandResult(results, session) {
  if (camera !== session || frozen || demo) return;
  const now = performance.now();
  const aspect = (video.videoWidth || 640) / (video.videoHeight || 480);
  const frame = { width: Silk.WIDTH, height: Silk.HEIGHT };
  if (view === "field") {
    const scale = Math.max(viewport.clientWidth / frame.width, viewport.clientHeight / frame.height);
    frame.width = viewport.clientWidth / scale;
    frame.height = viewport.clientHeight / scale;
  }
  const detections = (results.multiHandLandmarks ?? []).map((landmarks) => ({ landmarks, wrist: mapToCanvas(landmarks[0], frame) }));
  const matches = [];
  for (const hand of tracks) {
    for (const detection of detections) matches.push({ hand, detection, gap: distance(hand.wrist, detection.wrist) });
  }
  matches.sort((a, b) => a.gap - b.gap);
  const used = new Set();
  for (const { hand, detection, gap } of matches) {
    if (gap > 230 || used.has(hand) || detection.hand) continue;
    used.add(hand);
    detection.hand = hand;
  }
  for (const hand of tracks) {
    if (!used.has(hand)) Silk.finishStroke(art, hand.path, settings);
  }
  tracks.length = 0;
  for (const { landmarks, wrist, hand: tracked } of detections) {
    const hand = tracked ?? { pose: "hover", candidate: "hover", count: 0, speed: 0 };
    hand.wrist = wrist;
    const gesture = readPose(landmarks, aspect, hand.pose);
    if (gesture !== hand.candidate) {
      hand.candidate = gesture;
      hand.count = 0;
    }
    hand.count++;
    hand.entered = hand.pose !== gesture && hand.count >= (gesture === "palm" || gesture === "fist" ? 3 : 2);
    if (hand.entered) hand.pose = gesture;
    const palm = {
      x: (landmarks[0].x + landmarks[9].x * 2) / 3,
      y: (landmarks[0].y + landmarks[9].y * 2) / 3
    };
    const tip = hand.pose === "palm" || hand.pose === "fist" ? palm : landmarks[8];
    const mapped = mapToCanvas(tip, frame);
    const movement = hand.position ? distance(mapped, hand.position) : 0;
    const rate = Math.min(0.93, 1 - settings.smoothness + Math.max(0, movement - 4) / 115);
    hand.speed = hand.speed * 0.72 + Math.min(0.8, movement / 60) * 0.28;
    hand.position = hand.position && !hand.entered && movement < 220
      ? { x: hand.position.x + (mapped.x - hand.position.x) * rate, y: hand.position.y + (mapped.y - hand.position.y) * rate }
      : mapped;
    if (hand.path?.source && distance(hand.path.source, hand.position) >= 220) {
      Silk.finishStroke(art, hand.path, settings);
      hand.path = null;
    }
    tracks.push(hand);
  }

  const pinches = tracks.filter((hand) => hand.pose === "pinch");
  if (pinches.length === 2) {
    finishTracks();
    const [first, second] = pinches.map((hand) => hand.position).sort((a, b) => a.x - b.x);
    updateBridge(first, second, now);
  } else {
    const releasingCloth = Boolean(bridge);
    releaseBridge(now);
    for (const hand of tracks) drawGesture(hand, now, releasingCloth);
  }

  if (!pinches.length && !tracks.some((hand) => hand.pose === "fist") && !pulses.length && !driftingCloths.length) gestureGroup = false;
  requestOverlay();
  requestField();
  if (bridge) {
    const tension = Silk.clothTension(distance(bridge.first, bridge.second));
    setStatus(tension > 0.63 ? "双手拉开 · 光幕绷紧" : "双手拉丝 · 拉开绷紧，转动起褶", "active");
  } else if (pinches.length === 2) setStatus("双手捏合 · 稍微分开两手", "active");
  else if (driftingCloths.length && !pinches.length) setStatus("松开 · 光幕随惯性飘落", "active");
  else if (pinches.length) setStatus("捏合落笔 · 松开抬笔", "active");
  else if (tracks.some((hand) => hand.pose === "palm")) setStatus("张掌 · 涟漪扩散", "active");
  else if (tracks.some((hand) => hand.pose === "fist")) setStatus("握拳 · 移动以牵引漩涡", "active");
  else if (tracks.length) setStatus(view === "field" ? "移动手掌 · 波场随速度变化" : "已检测到手 · 捏合开始织光");
  else restingStatus();
}

const handAssets = "https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240";

function loadHands() {
  if (window.Hands) return Promise.resolve();
  if (!libraryPromise) {
    libraryPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = `${handAssets}/hands.js`;
      const fail = () => {
        clearTimeout(timer);
        script.remove();
        reject(new Error("model"));
      };
      const timer = setTimeout(fail, 14_000);
      script.onerror = fail;
      script.onload = () => {
        clearTimeout(timer);
        if (window.Hands) resolve();
        else fail();
      };
      document.head.append(script);
    }).catch((error) => {
      libraryPromise = null;
      throw error;
    });
  }
  return libraryPromise;
}

function syncCameraButton() {
  cameraButton.setAttribute("aria-pressed", String(Boolean(camera)));
  const label = camera?.ready ? "关闭摄像头" : camera ? "取消启动" : "开启摄像头";
  cameraButton.setAttribute("aria-label", label);
  cameraButton.title = label;
  byId("cameraLabel").textContent = camera?.ready ? "关闭" : camera ? "取消" : "摄像头";
  byId("cameraPreview").hidden = !camera?.ready;
}

async function closeTracker(session) {
  if (!session.tracker || session.sending) return;
  const tracker = session.tracker;
  session.tracker = null;
  try {
    await tracker.close();
  } catch (error) {
    console.debug("MediaPipe Hands cleanup", error);
  }
}

function stopCamera() {
  const session = camera;
  if (!session) return;
  camera = null;
  cancelAnimationFrame(session.frame);
  clearTimeout(session.frameTimeout);
  session.stream?.getTracks().forEach((track) => track.stop());
  video.srcObject = null;
  void closeTracker(session);
  finishTracks();
  finishEffects();
  resetHands();
  syncCameraButton();
  restingStatus();
}

async function cameraFrame(session, now) {
  if (camera !== session) return;
  if ((!frozen || !session.ready) && video.readyState >= 2 && video.currentTime !== session.lastFrame && now - session.lastInference >= 32) {
    session.lastInference = now;
    session.lastFrame = video.currentTime;
    session.sending = true;
    session.frameTimeout = setTimeout(() => {
      if (camera !== session) return;
      stopCamera();
      setStatus("手势模型等待超时 · 请检查网络后重试", "error");
    }, 16_000);
    try {
      await session.tracker.send({ image: video });
      if (camera === session && !session.ready) {
        session.ready = true;
        syncCameraButton();
        requestField();
        restingStatus();
      }
    } catch (error) {
      if (camera === session) {
        console.error(error);
        stopCamera();
        setStatus("手势识别启动或运行失败 · 请检查网络后重试", "error");
      }
    } finally {
      clearTimeout(session.frameTimeout);
      session.sending = false;
      if (camera !== session) void closeTracker(session);
    }
  }
  if (camera === session) session.frame = requestAnimationFrame((time) => { void cameraFrame(session, time); });
}

async function startCamera() {
  if (camera) {
    stopCamera();
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    setStatus("摄像头需要通过 HTTPS 或 localhost 打开此页面", "error");
    return;
  }
  void Sound.unlock();
  stopDemo();
  const session = { ready: false, lastFrame: -1, lastInference: -Infinity };
  camera = session;
  syncCameraButton();
  restingStatus();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } }
    });
    if (camera !== session) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    session.stream = stream;
    stream.getVideoTracks()[0].addEventListener("ended", () => {
      if (camera !== session) return;
      stopCamera();
      setStatus("摄像头已断开 · 可重新开启", "error");
    });
    setStatus("正在加载手势模型…");
    video.srcObject = stream;
    await loadHands();
    if (camera !== session) return;
    await video.play();
    if (camera !== session) return;
    session.tracker = new window.Hands({ locateFile: (file) => `${handAssets}/${file}` });
    session.tracker.setOptions({
      maxNumHands: 2, modelComplexity: 1, minDetectionConfidence: 0.64, minTrackingConfidence: 0.58
    });
    session.tracker.onResults((results) => {
      if (session.ready) onHandResult(results, session);
    });
    session.frame = requestAnimationFrame((now) => { void cameraFrame(session, now); });
  } catch (error) {
    if (camera !== session) return;
    stopCamera();
    const messages = {
      NotAllowedError: "未授权摄像头 · 可在浏览器中授权后重试",
      NotFoundError: "未找到摄像头 · 可先播放示范",
      NotReadableError: "摄像头暂不可用 · 请检查是否被其他应用占用"
    };
    setStatus(messages[error.name] ?? "摄像头或手势模型加载失败 · 请检查网络后重试", "error");
  }
}

function syncSoundButton() {
  soundButton.disabled = !Sound.supported;
  soundButton.setAttribute("aria-pressed", String(Sound.enabled));
  soundButton.textContent = Sound.enabled ? "声音开" : "声音关";
  soundButton.title = Sound.enabled ? "关闭交互音效" : "开启交互音效";
}

soundButton.addEventListener("click", async () => {
  Sound.setEnabled(!Sound.enabled);
  syncSoundButton();
  if (Sound.enabled) {
    await Sound.unlock();
    Sound.play("stroke");
  }
});
syncSoundButton();
cameraButton.addEventListener("click", startCamera);
window.addEventListener("pagehide", stopCamera);
syncCameraButton();

function prepareEntry() {
  const startup = byId("startup");
  const graphic = byId("startupArt").getContext("2d");
  const progress = byId("startupProgress");
  const message = byId("startupMessage");
  const enter = byId("startupEnter");
  const retry = byId("startupRetry");

  retry.addEventListener("click", () => window.location.reload());
  enter.addEventListener("click", () => {
    if (enter.disabled || !toolbar.inert) return;
    void Sound.unlock();
    viewport.inert = false;
    viewport.dataset.view = view;
    viewport.removeAttribute("aria-busy");
    toolbar.inert = false;
    status.inert = false;
    startup.inert = true;
    restingStatus();
    toolbar.querySelector("[data-view][aria-pressed='true']").focus({ preventScroll: true });
    if (reducedMotion.matches) {
      startup.hidden = true;
      return;
    }
    startup.classList.add("is-leaving");
    setTimeout(() => { startup.hidden = true; }, 440);
  });

  requestAnimationFrame(() => {
    try {
      if (!art || !overlay || !field) throw new Error("Canvas 2D is unavailable");
      if (graphic) Silk.drawStartupMark(graphic);
      progress.hidden = true;
      startup.classList.add("is-ready");
      message.textContent = "画布已就绪";
      enter.disabled = false;
    } catch (error) {
      console.error("Could not prepare the canvas", error);
      message.textContent = "画布载入失败";
      progress.hidden = true;
      enter.hidden = true;
      retry.hidden = false;
    }
  });
}

prepareEntry();
