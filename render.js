"use strict";

// Every effect is rendered into the same transparent, fixed-size art layer.
const Silk = (() => {
  const WIDTH = 1328;
  const HEIGHT = 800;
  const TURN = Math.PI * 2;
  const previewSamples = 156;
  const palettes = { jade: 163, iris: 252, amber: 26, rose: 334 };
  const defaults = { brush: "silk", mode: "mirror", palette: "flow", width: 1, glow: 1 };

  function random(seed) {
    return () => {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }

  function makeLayer(width = WIDTH, height = HEIGHT) {
    return Object.assign(document.createElement("canvas"), { width, height });
  }

  function project(ctx, mode, paint) {
    const x = WIDTH / 2;
    const y = HEIGHT / 2;
    const copies = mode === "spiral" ? 6 : mode === "cross" ? 4 : mode === "mirror" ? 2 : 1;
    for (let i = 0; i < copies; i++) {
      ctx.save();
      ctx.translate(x, y);
      if (mode === "spiral") ctx.rotate(i * TURN / copies);
      else ctx.scale(i % 2 ? -1 : 1, i >= 2 ? -1 : 1);
      ctx.translate(-x, -y);
      paint();
      ctx.restore();
    }
  }

  function ink(hue, light, alpha) {
    return `hsla(${hue}, 94%, ${light}%, ${Math.min(1, alpha)})`;
  }

  function thread(ctx, a, b, bend, width, color) {
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo((a.x + b.x) / 2 + bend.x, (a.y + b.y) / 2 + bend.y, b.x, b.y);
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.stroke();
  }

  function dot(ctx, x, y, radius, color) {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, TURN);
    ctx.fillStyle = color;
    ctx.fill();
  }

  function brushSegment(ctx, state, a, b, settings) {
    const hue = settings.hue ?? palettes[settings.palette] ?? 172 + 42 * Math.sin(state.travel / 245 + state.seed * 0.2);
    const strength = settings.glow;
    const width = settings.width;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 0.05) return;
    state.travel += length;
    const targetTangent = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    const t = state.tangent ?? targetTangent;
    const tx = t.x * 0.66 + targetTangent.x * 0.34;
    const ty = t.y * 0.66 + targetTangent.y * 0.34;
    const norm = Math.hypot(tx, ty) || 1;
    const nextTangent = { x: tx / norm, y: ty / norm };
    state.tangent = nextTangent;
    const phase = state.travel * 0.015 + state.seed;
    const taper = Math.min(1, state.travel / 40);
    const targetSpread = width * (23 + 21 * Math.sin(phase * 0.51) ** 2 + state.speed * 0.28) * taper;
    const lastSpread = state.spread ?? 0;
    const spread = lastSpread + (targetSpread - lastSpread) * 0.24;
    state.spread = spread;
    // The offset follows the movement, forming billowing folds on every turn.
    const offset = (point, tangent, radius, fan) => ({
      x: point.x - tangent.y * radius + tangent.x * fan,
      y: point.y + tangent.x * radius + tangent.y * fan
    });

    const segmentSeed = (state.seed * 1000 + state.travel * 43) | 0;
    project(ctx, settings.mode, () => {
      const rng = random(segmentSeed);
      ctx.globalCompositeOperation = "lighter";
      ctx.lineCap = "round";
      if (settings.brush === "dust") {
        for (let i = 0; i < Math.ceil(length * 1.8); i++) {
          const position = rng();
          const scatter = spread * (rng() - rng()) * 2;
          const p = offset({ x: a.x + (b.x - a.x) * position, y: a.y + (b.y - a.y) * position }, nextTangent, scatter, rng() * 8);
          dot(ctx, p.x, p.y, 0.28 + rng() ** 3 * 2.1 * width, ink(hue + 80 * rng() - 40, 76, (0.16 + rng() * 0.48) * strength));
        }
        return;
      }

      if (settings.brush === "prism") {
        const q = offset(b, nextTangent, spread * (rng() > 0.5 ? 0.85 : -0.85), -length * 3);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(q.x, q.y);
        ctx.lineTo(b.x, b.y);
        ctx.closePath();
        ctx.fillStyle = ink(hue + 40, 57, 0.047 * strength);
        ctx.strokeStyle = ink(hue, 76, 0.25 * strength);
        ctx.lineWidth = 0.65 * width;
        ctx.fill();
        ctx.stroke();
        return;
      }

      const aurora = settings.brush === "aurora";
      const threads = aurora ? 11 : 21;
      const shift = aurora ? 1.75 : 1;
      const softness = aurora ? 0.105 : 0.20;
      const fabricAlpha = Math.min(length / 5, 1) * taper;
      for (let i = 0; i < threads; i++) {
        const s = (i / (threads - 1)) * 2 - 1;
        const wave = 0.62 + 0.38 * Math.cos(phase + s * 2.2);
        const radius = s * shift * wave;
        const startWave = 0.62 + 0.38 * Math.cos(phase - length * 0.015 + s * 2.2);
        const feather = (1 - Math.abs(s)) * 0.72 + 0.28;
        const start = offset(a, t, s * shift * startWave * lastSpread, -Math.abs(s) * lastSpread * 0.94);
        const end = offset(b, nextTangent, radius * spread, -Math.abs(s) * spread * 0.94);
        const bend = offset({ x: 0, y: 0 }, nextTangent, s * length * 0.045, 0);
        const strandHue = hue + s * (aurora ? 52 : 30);
        if (aurora || i % 4 === 0) thread(ctx, start, end, bend, (aurora ? 12 : 7) * width, ink(strandHue, 58, 0.03 * strength));
        thread(ctx, start, end, bend, (aurora ? 1.45 : 0.57) * width, ink(strandHue, 73 + feather * 11, softness * feather * strength));
        if (!aurora && s !== 0 && i % 3 === 0) {
          const fan = offset({ x: 0, y: 0 }, nextTangent, s * spread * 0.19, 0);
          thread(ctx, a, end, fan, 0.45 * width, ink(strandHue, 67, 0.075 * strength * fabricAlpha));
        }
      }
      thread(ctx, a, b, { x: 0, y: 0 }, width * 0.92, ink(hue, 84, (aurora ? 0.16 : 0.39) * strength));
      if (rng() < length * 0.033) {
        const point = offset(b, nextTangent, spread * (rng() - 0.5) * 2.8, -rng() * 22);
        dot(ctx, point.x, point.y, 0.48 + rng(), ink(hue + 20, 83, 0.48 * strength));
      }
    });
  }

  function drawCurve(ctx, path, control, end, settings) {
    const start = path.last;
    const length = Math.hypot(control.x - start.x, control.y - start.y) + Math.hypot(end.x - control.x, end.y - control.y);
    const count = Math.ceil(length / (settings.brush === "prism" ? 7 : 4.5));
    for (let i = 1; i <= count; i++) {
      const t = i / count;
      const u = 1 - t;
      const sample = {
        x: u * u * start.x + 2 * u * t * control.x + t * t * end.x,
        y: u * u * start.y + 2 * u * t * control.y + t * t * end.y
      };
      brushSegment(ctx, path, path.last, sample, settings);
      path.last = sample;
    }
  }

  function drawTo(ctx, path, point, settings) {
    if (!path.source) {
      path.source = point;
      path.last = point;
      return;
    }
    const source = path.source;
    const delta = Math.hypot(point.x - source.x, point.y - source.y);
    if (delta < 2.5) return;
    path.speed = (path.speed ?? delta) * 0.8 + Math.min(delta, 70) * 0.2;
    // Adjacent curves meet at the input midpoints and share a tangent there.
    const midpoint = { x: (source.x + point.x) / 2, y: (source.y + point.y) / 2 };
    drawCurve(ctx, path, source, midpoint, settings);
    path.source = point;
  }

  function finishStroke(ctx, path, settings) {
    if (path?.travel) drawCurve(ctx, path, path.source, path.source, settings);
  }

  function drawPulse(ctx, center, age, settings, seed) {
    const hue = palettes[settings.palette] ?? 342;
    const reach = 28 + age * 175 * settings.width;
    const rng = random(seed);
    project(ctx, settings.mode, () => {
      ctx.globalCompositeOperation = "lighter";
      for (let i = 0; i < 7; i++) {
        const radius = reach * (0.38 + i * 0.1);
        const alpha = (0.3 - i * 0.028) * settings.glow * (1 - age * 0.62);
        const angle = rng() * TURN;
        ctx.beginPath();
        ctx.ellipse(center.x, center.y, radius, radius * (0.82 + i * 0.025), -0.21, angle, angle + TURN * (0.57 + rng() * 0.38));
        ctx.strokeStyle = ink(hue + i * 11, 74, alpha);
        ctx.lineWidth = i === 0 ? 2 : 0.85;
        ctx.stroke();
      }
      for (let i = 0; i < 66; i++) {
        const angle = rng() * TURN;
        const distance = reach * (0.45 + rng() * 0.66);
        dot(ctx, center.x + Math.cos(angle) * distance, center.y + Math.sin(angle) * distance * 0.9, 0.22 + rng() ** 2 * 2, ink(hue + rng() * 74, 79, 0.35 * settings.glow * (1 - age * 0.5)));
      }
    });
  }

  function drawVortex(ctx, center, phase, settings) {
    const hue = palettes[settings.palette] ?? 249;
    project(ctx, settings.mode, () => {
      ctx.globalCompositeOperation = "lighter";
      for (let i = 0; i < 46; i++) {
        const progress = i / 46;
        const angle = phase + progress * TURN * 2.7;
        const radius = (8 + progress * 74) * settings.width;
        const a = { x: center.x + Math.cos(angle) * radius, y: center.y + Math.sin(angle) * radius * 0.77 };
        const b = { x: center.x + Math.cos(angle - 0.16) * radius, y: center.y + Math.sin(angle - 0.16) * radius * 0.77 };
        thread(ctx, a, b, { x: 0, y: 0 }, i % 6 === 0 ? 1.8 : 0.65, ink(hue + progress * 77, 76, 0.45 * (1 - progress * 0.7) * settings.glow));
      }
    });
  }

  function clothTension(span) {
    return Math.max(0, Math.min(1, (span - 120) / 560));
  }

  function drawCloth(ctx, cloth, time, age = 0) {
    const { settings } = cloth;
    const drift = 0.29 * (1 - Math.exp(-age * 3));
    const fall = 102 * age ** 1.6;
    const a = { x: cloth.first.x + cloth.firstVelocity.x * drift, y: cloth.first.y + cloth.firstVelocity.y * drift * 0.65 + fall };
    const b = { x: cloth.second.x + cloth.secondVelocity.x * drift, y: cloth.second.y + cloth.secondVelocity.y * drift * 0.65 + fall };
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const span = Math.hypot(dx, dy);
    if (span < 8) return;
    const nx = -dy / span;
    const ny = dx / span;
    const angle = Math.atan2(dy, dx);
    const tension = clothTension(span) * (1 - age * 0.7);
    const width = Math.min(1.25, span / 210) * (21 + 78 * (1 - tension)) * settings.width;
    const sag = Math.min(span * 0.35, 19 + 115 * (1 - tension)) + age * 26;
    const phase = Math.max(0, (time - cloth.started) / 1000) * 2.1;
    const hue = palettes[settings.palette] ?? (184 + tension * 43 + age * 26);
    const opacity = settings.glow * (1 - age * 0.46);
    const rows = 34;
    const columns = 44;
    const mesh = Array.from({ length: rows + 1 }, (_, row) => {
      const strand = row / rows * 2 - 1;
      return Array.from({ length: columns + 1 }, (_, col) => {
        const u = col / columns;
        const edge = Math.sin(Math.PI * u);
        const turn = Math.cos((u - 0.5) * 4.5 + Math.sin(angle) * 2.4 + 0.44 * Math.sin(phase));
        const fold = strand * turn + Math.sin(u * 13 + strand * 6 - phase) * (0.13 + (1 - tension) * 0.24);
        const ripple = Math.sin(u * 8 - phase + angle) * width * 0.22;
        const across = edge * (width * fold + ripple);
        const along = edge * strand * width * 0.12;
        return {
          x: a.x + dx * u + nx * across + along * ny,
          y: a.y + dy * u + ny * across - along * nx + edge * sag
        };
      });
    });

    project(ctx, settings.mode, () => {
      ctx.globalCompositeOperation = "lighter";
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (let row = 0; row < rows; row += 2) {
        const edge = mesh[row][0];
        ctx.beginPath();
        ctx.moveTo(edge.x, edge.y);
        for (const p of mesh[row]) ctx.lineTo(p.x, p.y);
        for (let col = columns; col >= 0; col--) {
          const p = mesh[row + 2][col];
          ctx.lineTo(p.x, p.y);
        }
        ctx.closePath();
        ctx.fillStyle = ink(hue + row * 1.7 - 20, 61, opacity * (0.052 + 0.033 * Math.cos(row)));
        ctx.fill();
      }
      for (let row = 0; row <= rows; row++) {
        const edge = mesh[row][0];
        const emphasis = row % 8 === 0 || row === rows;
        ctx.beginPath();
        ctx.moveTo(edge.x, edge.y);
        for (const p of mesh[row]) ctx.lineTo(p.x, p.y);
        const strandHue = hue + row * 1.6 - 22;
        if (emphasis) {
          ctx.lineWidth = 5 * settings.width;
          ctx.strokeStyle = ink(strandHue, 58, opacity * 0.059);
          ctx.stroke();
        }
        ctx.lineWidth = (emphasis ? 1.12 : 0.58) * settings.width;
        ctx.strokeStyle = ink(strandHue, emphasis ? 83 : 74, opacity * (emphasis ? 0.47 : 0.25));
        ctx.stroke();
      }
      for (let col = 3; col < columns; col += 2) {
        ctx.beginPath();
        ctx.moveTo(mesh[0][col].x, mesh[0][col].y);
        for (let row = 1; row <= rows; row++) ctx.lineTo(mesh[row][col].x, mesh[row][col].y);
        ctx.lineWidth = 0.56;
        ctx.strokeStyle = ink(hue + 39, 79, opacity * Math.sin(Math.PI * col / columns) * 0.14);
        ctx.stroke();
      }
      if (age > 0) {
        const rng = random(cloth.seed);
        for (let i = 0; i < 52; i++) {
          const row = Math.floor(rng() * rows);
          const col = 4 + Math.floor(rng() * (columns - 8));
          const p = mesh[row][col];
          const scatter = age * (30 + rng() * 99) * (rng() - 0.5);
          const x = p.x + nx * scatter + age * (rng() - 0.5) * 46;
          const y = p.y + ny * scatter + age * rng() * 57;
          dot(ctx, x, y, 0.38 + rng() ** 2 * 1.6, ink(hue + rng() * 60 - 20, 86, opacity * (0.19 + age * 0.33)));
        }
      } else {
        for (const p of [a, b]) {
          dot(ctx, p.x, p.y, 10, ink(hue, 61, opacity * 0.09));
          dot(ctx, p.x, p.y, 3.4, ink(hue, 89, opacity * 0.72));
        }
      }
    });
  }

  function previewStrokes() {
    return Array.from({ length: 21 }, (_, i) => {
      const group = Math.floor(i / 7);
      const layer = i % 7;
      return {
        settings: { ...defaults, brush: group === 2 && layer % 2 === 0 ? "dust" : "silk", hue: [192, 134, 172][group] + layer * 3.3, width: [1.24, 1.35, 0.76][group], glow: [0.55, 0.49, 0.36][group] },
        path: { seed: layer * 1.21 + group * 5, travel: 0 },
        sample: (p) => {
          const t = p * TURN;
          const envelope = Math.sin(Math.PI * p) ** 1.15;
          const wing = [460, 367, 280][group] + layer * 9;
          const axis = (layer - 3) * 14 + (p - 0.49) * (80 + group * 38) - 17 * group;
          return {
            x: WIDTH / 2 + axis + envelope * (wing + 58 * Math.sin(t * 2.3 + layer * 0.28 + group * 0.7)),
            y: HEIGHT / 2 + (layer - 3) * 9 + (p - 0.5) * (43 + group * 32)
              + envelope * (Math.sin(t * (1.04 + group * 0.09) + group * 0.89 + layer * 0.072) * (316 - group * 37 + layer * 7) - 22 * Math.sin(t * 3))
          };
        }
      };
    });
  }

  function renderSample(ctx, strokes, from, to) {
    // Keep the same strokes when the demo is drawn in successive batches.
    for (let index = from; index < to; index++) {
      const stroke = strokes[Math.floor(index / previewSamples)];
      if (!stroke) break;
      const step = index % previewSamples;
      const progress = step / (previewSamples - 1);
      const fade = 0.24 + 0.76 * Math.sin(Math.PI * progress) ** 0.5;
      const settings = { ...stroke.settings, glow: stroke.settings.glow * fade };
      drawTo(ctx, stroke.path, stroke.sample(progress), settings);
      if (step === previewSamples - 1) finishStroke(ctx, stroke.path, settings);
    }
  }

  function drawStartupMark(ctx) {
    const { width, height } = ctx.canvas;
    const gradient = ctx.createLinearGradient(width * 0.08, 0, width * 0.92, 0);
    gradient.addColorStop(0, "#348df000");
    gradient.addColorStop(0.2, "#489dda80");
    gradient.addColorStop(0.47, "#a3d8fa");
    gradient.addColorStop(0.69, "#70e6becc");
    gradient.addColorStop(1, "#a0f5bc00");
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.strokeStyle = gradient;
    ctx.lineJoin = "round";

    for (let ribbon = 0; ribbon < 2; ribbon++) {
      const direction = ribbon ? -1 : 1;
      for (let thread = -16; thread <= 16; thread++) {
        const strand = thread / 16;
        ctx.beginPath();
        for (let i = 0; i <= 66; i++) {
          const u = i / 66;
          const envelope = Math.sin(Math.PI * u) ** 0.83;
          const turn = u * TURN;
          const pulse = Math.cos(turn * 0.82 + ribbon * 1.7);
          const x = width * (0.065 + u * 0.87) + strand * envelope * 32 * pulse;
          const y = height * 0.5 + envelope * direction * (Math.sin(turn) * 56
            + Math.cos(turn * 1.59) * 22 + strand * 47 * pulse);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        if (thread % 8 === 0) {
          ctx.globalAlpha = 0.052;
          ctx.lineWidth = 6.5;
          ctx.stroke();
        }
        ctx.globalAlpha = thread % 8 === 0 ? 0.34 : 0.20;
        ctx.lineWidth = thread % 8 === 0 ? 0.94 : 0.62;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function paintBackground(ctx) {
    const gradient = ctx.createRadialGradient(WIDTH / 2, HEIGHT / 2, 0, WIDTH / 2, HEIGHT / 2, WIDTH * 0.52);
    gradient.addColorStop(0, "#0a1012");
    gradient.addColorStop(1, "#050608");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
  }

  function drawField(ctx, time, forces, settings) {
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const hue = palettes[settings.palette] ?? 181;
    const strength = settings.glow;
    for (let row = -6; row < 64; row++) {
      ctx.beginPath();
      const baseline = (row + 0.5) * 14;
      const trailing = Math.abs(row % 2);
      const offset = trailing * 2.1;
      let previousY;
      for (let x = -16; x <= WIDTH + 16; x += 12) {
        const swell = 0.58 + 0.75 * (x / WIDTH) ** 2;
        let y = baseline
          + Math.sin(x * 0.008 + time * 0.74 + row * 0.14 + offset) * (49 + 29 * Math.sin(x * 0.003 + row * 0.08)) * swell
          + Math.sin(x * 0.015 - time * 0.45 + row * 0.09 - offset) * (18 + 19 * swell);
        for (const force of forces) {
          const dx = x - force.x;
          const dy = y - force.y;
          const distance = Math.hypot(dx, dy);
          if (distance > 330) continue;
          const edge = 1 - distance / 330;
          y += (Math.sin(distance * 0.029 - time * 4) * 41 + dy * 0.44 * force.direction) * edge ** 2 * force.energy;
        }
        if (previousY === undefined) ctx.moveTo(x, y);
        else ctx.quadraticCurveTo(x - 12, previousY, x - 6, (previousY + y) / 2);
        previousY = y;
      }
      const rowHue = hue + Math.sin(row * 0.18) * 13 + trailing * 16;
      ctx.lineWidth = 13 * settings.width;
      ctx.strokeStyle = ink(rowHue, 52, (trailing ? 0.015 : 0.03) * strength);
      ctx.stroke();
      ctx.lineWidth = 3.3 * settings.width;
      ctx.strokeStyle = ink(rowHue, 66, (trailing ? 0.04 : 0.10) * strength);
      ctx.stroke();
      ctx.lineWidth = 0.92 * settings.width;
      ctx.strokeStyle = ink(rowHue, 83, (trailing ? 0.11 : 0.22) * strength);
      ctx.stroke();
    }
    for (const force of forces) {
      const radius = Math.max(34, 90 * force.energy);
      const glow = ctx.createRadialGradient(force.x, force.y, 0, force.x, force.y, radius);
      glow.addColorStop(0, ink(hue, 93, 0.86 * strength));
      glow.addColorStop(0.08, ink(hue + 16, 77, 0.49 * strength));
      glow.addColorStop(0.33, ink(hue + 7, 58, 0.15 * strength));
      glow.addColorStop(1, ink(hue, 58, 0));
      dot(ctx, force.x, force.y, radius, glow);
      const rng = random(712);
      for (let i = 0; i < 37; i++) {
        const angle = rng() * TURN + time * (force.direction * 0.7 + 0.2);
        const distance = radius * (0.14 + rng() * 0.8);
        dot(ctx, force.x + Math.cos(angle) * distance, force.y + Math.sin(angle) * distance * 0.82, 0.35 + rng() * 1.25, ink(hue + 27, 84, 0.48 * strength));
      }
    }
    ctx.restore();
  }

  return { WIDTH, HEIGHT, defaults, makeLayer, drawTo, finishStroke, dot, drawPulse, drawVortex, clothTension, drawCloth, previewStrokes, previewSamples, renderSample, drawStartupMark, paintBackground, drawField };
})();
