(function (global) {
  "use strict";

  // The window an element is currently in (main page or pop-out player). Animations ask that window
  // for frames, so they keep running in the pop-out even when the main window is hidden.
  function windowOf(el) {
    return (el && el.ownerDocument && el.ownerDocument.defaultView) || global;
  }

  // ---- Music visualizer --------------------------------------------------------
  // Audio-reactive canvas animations in the styles of popular music motion graphics:
  //   bars   - capsule equalizer with falling peak caps
  //   mirror - equalizer reflected around a centre line
  //   waves  - three layered, flowing sound waves
  //   voice  - voice-assistant style pills that grow from the centre
  //   dots   - LED dot-matrix equalizer with peak hold
  //   notes  - music notes that float up on the beat over a soft wave
  // Colours come from the theme (--viz-1..3). The canvas is sized to the screen's pixel
  // density so it stays crisp. When paused, the motion eases down to a resting state.
  const VIZ_MODES = ["bars", "mirror", "waves", "voice", "dots", "notes", "off"];

  function createVisualizer(canvas, audioEl, dspEngine) {
    const ctx = canvas.getContext("2d");
    const reduceMotion =
      typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const MAX_BANDS = 128;
    const level = new Float32Array(MAX_BANDS);
    const peak = new Float32Array(MAX_BANDS);
    const peakHold = new Float32Array(MAX_BANDS);
    const target = new Float32Array(MAX_BANDS);

    let mode = "bars";
    let analyser = null;
    let freqData = null;
    let rafId = null;
    let isPlaying = false;
    let rafWin = null; // window whose requestAnimationFrame the pending frame came from
    let phase = 0;
    let lastTs = 0;
    let W = 0;
    let H = 0;
    let dpr = 1;
    let notes = [];
    let bassAvg = 0;
    let lastBeat = 0;
    let lastAmbientNote = 0;
    let themeStops = null;
    let gradCache = null;

    // ---- setup helpers ----
    function syncAnalyser() {
      if (!analyser && dspEngine && typeof dspEngine.getAnalyserNode === "function") {
        analyser = dspEngine.getAnalyserNode();
      }
      if (analyser && (!freqData || freqData.length !== analyser.frequencyBinCount)) {
        freqData = new Uint8Array(analyser.frequencyBinCount);
      }
    }

    function fitCanvas() {
      const cs = getComputedStyle(canvas);
      const w = canvas.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
      const h = canvas.clientHeight - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0);
      if (w <= 0 || h <= 0) return false;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      const nw = Math.round(w * dpr);
      const nh = Math.round(h * dpr);
      if (canvas.width !== nw || canvas.height !== nh) {
        canvas.width = nw;
        canvas.height = nh;
      }
      W = nw;
      H = nh;
      gradCache = null;
      return true;
    }

    function readThemeStops() {
      const cs = getComputedStyle(canvas);
      const pick = (name, fallback) => cs.getPropertyValue(name).trim() || fallback;
      themeStops = [pick("--viz-1", "#3656d6"), pick("--viz-2", "#7a5cf0"), pick("--viz-3", "#14a89b")];
      gradCache = null;
    }

    function hGrad() {
      if (!themeStops) readThemeStops();
      if (!gradCache) {
        gradCache = ctx.createLinearGradient(0, 0, W, 0);
        gradCache.addColorStop(0, themeStops[0]);
        gradCache.addColorStop(0.5, themeStops[1]);
        gradCache.addColorStop(1, themeStops[2]);
      }
      return gradCache;
    }

    function capsule(x, y, w, h) {
      const r = Math.min(w, h) / 2;
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + w - r, y);
      ctx.arc(x + w - r, y + r, r, -Math.PI / 2, 0);
      ctx.lineTo(x + w, y + h - r);
      ctx.arc(x + w - r, y + h - r, r, 0, Math.PI / 2);
      ctx.lineTo(x + r, y + h);
      ctx.arc(x + r, y + h - r, r, Math.PI / 2, Math.PI);
      ctx.lineTo(x, y + r);
      ctx.arc(x + r, y + r, r, Math.PI, Math.PI * 1.5);
      ctx.closePath();
      ctx.fill();
    }

    // ---- audio analysis ----
    // n log-spaced bands from 40 Hz to 16 kHz, each 0..1. Without a live signal, a believable
    // procedural motion is used while playing, and 0 (rest) while paused.
    function computeTargets(n) {
      let live = false;
      if (analyser && freqData && isPlaying) {
        analyser.getByteFrequencyData(freqData);
        const nyq = analyser.context.sampleRate / 2;
        const bins = freqData.length;
        const fMin = 40;
        const fMax = Math.min(16000, nyq);
        for (let i = 0; i < n; i++) {
          const f0 = fMin * Math.pow(fMax / fMin, i / n);
          const f1 = fMin * Math.pow(fMax / fMin, (i + 1) / n);
          const b0 = Math.min(bins - 1, Math.floor((f0 / nyq) * bins));
          const b1 = Math.min(bins, Math.max(b0 + 1, Math.ceil((f1 / nyq) * bins)));
          let sum = 0;
          let max = 0;
          for (let b = b0; b < b1; b++) {
            const v = freqData[b];
            sum += v;
            if (v > max) max = v;
          }
          const v = (0.6 * max + (0.4 * sum) / (b1 - b0)) / 255;
          if (v > 0.02) live = true;
          // Slight lift for the treble so the right side isn't always flat
          target[i] = Math.min(1, Math.pow(v, 1.4) * (0.92 + 0.38 * (i / n)));
        }
      }
      if (!live) {
        for (let i = 0; i < n; i++) {
          const x = i / n;
          target[i] = isPlaying
            ? 0.16 + 0.55 * Math.abs(Math.sin(phase * 1.3 + x * 7) * Math.cos(phase * 0.7 + x * 3.1)) * (1 - 0.45 * x)
            : 0;
        }
      }
    }

    // Fast attack, slow release; peaks hold briefly then fall
    function smoothBands(n, dt) {
      const up = 1 - Math.pow(1 - 0.55, dt);
      const down = 1 - Math.pow(1 - 0.13, dt);
      for (let i = 0; i < n; i++) {
        const t = target[i];
        if (!Number.isFinite(level[i])) level[i] = 0;
        if (!Number.isFinite(peak[i])) peak[i] = 0;
        if (!Number.isFinite(peakHold[i]) || peakHold[i] > 16) peakHold[i] = 0;
        level[i] += (t - level[i]) * (t > level[i] ? up : down);
        if (level[i] >= peak[i]) {
          peak[i] = level[i];
          peakHold[i] = 16;
        } else if (peakHold[i] > 0) {
          peakHold[i] -= dt;
        } else {
          peak[i] = Math.max(level[i], peak[i] - 0.011 * dt);
        }
      }
    }

    function bandAt(n, x) {
      const f = Math.max(0, Math.min(n - 1, x * (n - 1)));
      const i = Math.floor(f);
      const j = Math.min(n - 1, i + 1);
      return level[i] + (level[j] - level[i]) * (f - i);
    }

    function stillMoving(n) {
      if (isPlaying || notes.length) return true;
      for (let i = 0; i < n; i++) if (level[i] > 0.003 || peak[i] > 0.003) return true;
      return false;
    }

    // ---- styles ----
    function drawBars(n) {
      const gap = 3 * dpr;
      const bw = (W - gap * (n - 1)) / n;
      const capGap = 4 * dpr;
      const capH = 2.5 * dpr;
      const maxH = H - capGap - capH - 1 * dpr;
      ctx.fillStyle = hGrad();
      for (let i = 0; i < n; i++) {
        const x = i * (bw + gap);
        const h = Math.max(bw * 0.9, level[i] * maxH);
        ctx.globalAlpha = 0.95;
        capsule(x, H - h, bw, h);
        if (peak[i] > 0.02) {
          ctx.globalAlpha = 0.75;
          capsule(x, Math.max(0, H - peak[i] * maxH - capGap - capH), bw, capH);
        }
      }
    }

    function drawMirror(n) {
      const gap = 2.5 * dpr;
      const bw = (W - gap * (n - 1)) / n;
      const mid = H * 0.58;
      const up = mid - 1.5 * dpr;
      const down = H - mid - 1.5 * dpr;
      ctx.fillStyle = hGrad();
      for (let i = 0; i < n; i++) {
        const x = i * (bw + gap);
        const v = level[i];
        const hu = Math.max(bw, v * up);
        const hd = Math.max(bw * 0.7, v * down * 0.85);
        ctx.globalAlpha = 0.95;
        capsule(x, mid - 1 * dpr - hu, bw, hu);
        ctx.globalAlpha = 0.28;
        capsule(x, mid + 1 * dpr, bw, hd);
      }
    }

    function drawVoice(n) {
      // odd number of pills; lows in the middle, highs toward the edges
      const count = n % 2 ? n : n - 1;
      const c = (count - 1) / 2;
      const slot = W / count;
      const bw = Math.max(3 * dpr, slot * 0.46);
      ctx.fillStyle = hGrad();
      for (let k = 0; k < count; k++) {
        const d = Math.abs(k - c) / (c || 1);
        // skip the near-empty sub-bass at the centre; average neighbours so gaps in a song's spectrum don't punch holes
        const x = 0.1 + d * 0.75;
        const v = ((bandAt(n, x - 0.06) + bandAt(n, x) + bandAt(n, x + 0.06)) / 3) * 1.15 * (1 - 0.3 * d);
        const h = Math.max(bw, v * (H - 2 * dpr));
        ctx.globalAlpha = 0.6 + 0.4 * (1 - d);
        capsule(k * slot + (slot - bw) / 2, (H - h) / 2, bw, h);
      }
    }

    function drawDots(n) {
      const cell = W / n;
      const rows = Math.max(4, Math.floor(H / (7 * dpr)));
      const rowH = H / rows;
      const r = Math.min(cell, rowH) * 0.32;
      ctx.fillStyle = hGrad();
      for (let i = 0; i < n; i++) {
        const cx = i * cell + cell / 2;
        const lit = Math.round(level[i] * rows);
        const pk = Math.min(rows - 1, Math.round(peak[i] * rows));
        for (let rIdx = 0; rIdx < rows; rIdx++) {
          const cy = H - (rIdx + 0.5) * rowH;
          const on = rIdx < lit;
          const isPeak = rIdx === pk && pk > 0 && !on;
          ctx.globalAlpha = on ? 0.55 + 0.45 * (rIdx / rows) : isPeak ? 0.85 : 0.1;
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    function drawWaves(n, calm) {
      if (!themeStops) readThemeStops();
      const mid = H / 2;
      // One smooth energy value per wave: bass, mids, treble
      const avg = (from, to) => {
        let s = 0;
        for (let i = from; i < to; i++) s += level[i];
        return s / Math.max(1, to - from);
      };
      const q1 = Math.floor(n * 0.25);
      const q2 = Math.floor(n * 0.6);
      const energy = [avg(0, q1), avg(q1, q2) * 1.25, avg(q2, n) * 1.8];
      const layers = [
        { freq: 1.5, speed: 1.0, alpha: 0.55, color: themeStops[0], shift: 0, e: energy[0] },
        { freq: 2.2, speed: 1.45, alpha: 0.42, color: themeStops[1], shift: 1.7, e: energy[1] },
        { freq: 3.0, speed: -0.85, alpha: 0.34, color: themeStops[2], shift: 3.4, e: energy[2] },
      ];
      const step = 3 * dpr;
      ctx.lineWidth = 1.6 * dpr;
      for (const L of layers) {
        const pts = [];
        const e = calm ? 0.07 : 0.1 + 0.9 * Math.min(1, L.e);
        for (let x = 0; x <= W + step; x += step) {
          const t = Math.min(1, x / W);
          // tapered at both ends so the waves meet the centre line, like a sound wave graphic
          const taper = Math.pow(Math.sin(Math.PI * t), 1.6);
          const amp = e * (mid - 2 * dpr) * taper;
          pts.push([x, Math.sin(t * Math.PI * 2 * L.freq + phase * L.speed + L.shift) * amp]);
        }
        // filled lens shape between the wave and its mirror
        ctx.beginPath();
        ctx.moveTo(pts[0][0], mid + pts[0][1]);
        for (const p of pts) ctx.lineTo(p[0], mid + p[1]);
        for (let k = pts.length - 1; k >= 0; k--) ctx.lineTo(pts[k][0], mid - pts[k][1]);
        ctx.closePath();
        ctx.globalAlpha = L.alpha * 0.45;
        ctx.fillStyle = L.color;
        ctx.fill();
        // crisp outline on top
        ctx.globalAlpha = Math.min(1, L.alpha + 0.3);
        ctx.strokeStyle = L.color;
        ctx.beginPath();
        pts.forEach((p, k) => (k ? ctx.lineTo(p[0], mid + p[1]) : ctx.moveTo(p[0], mid + p[1])));
        ctx.stroke();
      }
    }

    // Vector music notes (no font needed): eighth note, or two beamed eighths
    function drawNoteShape(x, y, s, beamed, tilt) {
      const headRx = s * 0.19;
      const headRy = s * 0.13;
      const stemW = Math.max(1.2 * dpr, s * 0.075);
      const stemH = s * 0.78;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(tilt || 0);
      const head = (hx, hy) => {
        ctx.beginPath();
        ctx.ellipse(hx, hy, headRx, headRy, -0.4, 0, Math.PI * 2);
        ctx.fill();
      };
      if (!beamed) {
        const hx = -s * 0.08;
        const hy = s * 0.32;
        head(hx, hy);
        const sx = hx + headRx - stemW;
        ctx.fillRect(sx, hy - stemH, stemW, stemH);
        ctx.beginPath();
        ctx.moveTo(sx + stemW, hy - stemH);
        ctx.quadraticCurveTo(sx + s * 0.4, hy - stemH + s * 0.22, sx + s * 0.26, hy - stemH + s * 0.5);
        ctx.quadraticCurveTo(sx + s * 0.28, hy - stemH + s * 0.3, sx + stemW, hy - stemH + s * 0.24);
        ctx.closePath();
        ctx.fill();
      } else {
        const gap = s * 0.48;
        const h1x = -gap / 2;
        const h2x = gap / 2;
        const h1y = s * 0.34;
        const h2y = s * 0.26;
        head(h1x, h1y);
        head(h2x, h2y);
        const s1 = h1x + headRx - stemW;
        const s2 = h2x + headRx - stemW;
        const top1 = h1y - stemH;
        const top2 = h2y - stemH;
        ctx.fillRect(s1, top1, stemW, stemH);
        ctx.fillRect(s2, top2, stemW, stemH);
        const beam = s * 0.13;
        ctx.beginPath();
        ctx.moveTo(s1, top1);
        ctx.lineTo(s2 + stemW, top2);
        ctx.lineTo(s2 + stemW, top2 + beam);
        ctx.lineTo(s1, top1 + beam);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    function drawNotes(n, dt, now) {
      if (!themeStops) readThemeStops();
      // soft baseline wave
      const base = H * 0.78;
      ctx.strokeStyle = hGrad();
      ctx.lineWidth = 2 * dpr;
      ctx.globalAlpha = 0.7;
      ctx.beginPath();
      for (let x = 0; x <= W; x += 3 * dpr) {
        const t = x / W;
        const y = base - bandAt(n, t) * H * 0.35 * Math.sin(Math.PI * t) + Math.sin(t * 9 + phase * 1.2) * 1.5 * dpr;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // beat detection on the low bands spawns notes; a gentle note now and then otherwise
      if (isPlaying && !reduceMotion) {
        let bass = 0;
        const lows = Math.max(2, Math.floor(n / 10));
        for (let i = 0; i < lows; i++) bass += level[i];
        bass /= lows;
        bassAvg = bassAvg * 0.94 + bass * 0.06;
        const beat = bass > 0.22 && bass > bassAvg * 1.22 && now - lastBeat > 230;
        if (beat || now - lastAmbientNote > 950) {
          const count = beat && Math.random() < 0.4 ? 2 : 1;
          for (let k = 0; k < count; k++) {
            notes.push({
              x: (0.08 + Math.random() * 0.84) * W,
              y: base,
              vy: (0.22 + Math.random() * 0.22) * dpr,
              sway: (4 + Math.random() * 6) * dpr,
              ph: Math.random() * Math.PI * 2,
              size: (beat ? 18 + Math.random() * 6 : 14 + Math.random() * 4) * dpr,
              beamed: Math.random() < 0.45,
              color: themeStops[Math.floor(Math.random() * 3)],
              age: 0,
              life: 100 + Math.random() * 50,
            });
          }
          if (beat) lastBeat = now;
          lastAmbientNote = now;
          if (notes.length > 28) notes.splice(0, notes.length - 28);
        }
      }
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      notes = notes.filter((nt) => {
        nt.age += dt;
        nt.y -= nt.vy * dt;
        const k = nt.age / nt.life;
        if (k >= 1 || nt.y < -nt.size) return false;
        const fadeIn = Math.min(1, nt.age / 8);
        ctx.globalAlpha = fadeIn * (1 - k) * 0.95;
        ctx.fillStyle = nt.color;
        const swayX = Math.sin(nt.ph + nt.age * 0.06) * nt.sway;
        drawNoteShape(nt.x + swayX, nt.y, nt.size, nt.beamed, swayX / (nt.sway * 6 || 1));
        return true;
      });
    }

    // ---- frame loop ----
    // Touch devices draw at ~30 fps: half the CPU, no visible difference on a small screen.
    const lowPower = typeof global.matchMedia === "function" && global.matchMedia("(pointer: coarse)").matches;
    let lastDrawAt = 0;

    function drawFrame(ts) {
      rafId = null;
      if (lowPower) {
        const t = performance.now();
        if (t - lastDrawAt < 30) {
          rafWin = windowOf(canvas);
          rafId = rafWin.requestAnimationFrame(drawFrame);
          return;
        }
        lastDrawAt = t;
      }
      if (canvas.width !== W || canvas.height !== H || !W) {
        if (!fitCanvas()) return;
      }
      ctx.clearRect(0, 0, W, H);
      if (mode === "off") {
        notes = [];
        lastTs = 0;
        return;
      }

      // One clock for every frame: a pop-out window's frame timestamps count from a different start.
      const now = performance.now();
      const dt = lastTs ? Math.max(0, Math.min(3, (now - lastTs) / 16.67)) : 1;
      lastTs = now;
      syncAnalyser();
      phase += (isPlaying ? 0.05 : 0.012) * dt * (reduceMotion ? 0.4 : 1);

      const cssW = W / dpr;
      let n;
      if (mode === "bars") n = Math.round(cssW / 9);
      else if (mode === "mirror") n = Math.round(cssW / 7);
      else if (mode === "voice") n = Math.min(41, Math.round(cssW / 11));
      else if (mode === "dots") n = Math.round(cssW / 10);
      else n = 32;
      n = Math.max(12, Math.min(MAX_BANDS, n));

      computeTargets(n);
      smoothBands(n, dt);

      ctx.save();
      if (mode === "bars") drawBars(n);
      else if (mode === "mirror") drawMirror(n);
      else if (mode === "voice") drawVoice(n);
      else if (mode === "dots") drawDots(n);
      else if (mode === "waves") drawWaves(n, !stillMoving(n));
      else if (mode === "notes") drawNotes(n, dt, now);
      ctx.restore();

      if (stillMoving(n)) {
        rafWin = windowOf(canvas);
        rafId = rafWin.requestAnimationFrame(drawFrame);
      } else {
        lastTs = 0;
      }
    }

    function kick() {
      if (!rafId) {
        rafWin = windowOf(canvas);
        rafId = rafWin.requestAnimationFrame(drawFrame);
      }
    }

    // The canvas moved to or from the pop-out player: frames from the old window may never come,
    // so drop that request (cancel it if that window still exists) and start again in the new one.
    global.addEventListener("soundaris:card-moved", () => {
      if (rafId && rafWin && !rafWin.closed) rafWin.cancelAnimationFrame(rafId);
      rafId = null;
      lastTs = 0;
      fitCanvas();
      kick();
    });

    // ---- public API ----
    function resume() {
      if (dspEngine && typeof dspEngine.resume === "function") dspEngine.resume();
      syncAnalyser();
    }

    function setPlaying(playing) {
      isPlaying = Boolean(playing);
      kick();
    }

    function setMode(nextMode) {
      if (nextMode === "wave") nextMode = "waves"; // older saved setting
      mode = VIZ_MODES.includes(nextMode) ? nextMode : "bars";
      notes = [];
      kick();
    }

    function getMode() {
      return mode;
    }

    // Theme change: re-read colours and repaint
    new MutationObserver(() => {
      themeStops = null;
      gradCache = null;
      kick();
    }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-light-theme"] });

    // Size change: re-fit the drawing buffer to the element
    if (typeof ResizeObserver === "function") {
      new ResizeObserver(() => {
        if (fitCanvas()) kick();
      }).observe(canvas);
    }

    kick();

    return {
      resume,
      setPlaying,
      setMode,
      getMode,
      modes: VIZ_MODES.slice(),
      redraw: kick,
    };
  }

  // ---- Stereo VU meters ------------------------------------------------------
  // Two vintage needles driven by the stereo analysers in audio-dsp.js.
  // Calibration: 0 VU = -18 dBFS RMS, scale runs from -20 VU to +3 VU.
  // Injected automatically beside the deck; no changes to index.html needed.
  const VU_REF_DBFS = -18;
  const VU_MIN_DB = -20;
  const VU_MAX_DB = 3;
  const NEEDLE_MIN_DEG = -42;
  const NEEDLE_MAX_DEG = 42;
  const VU_RISE = 0.22; // per-frame easing, roughly follows VU ballistics
  const VU_FALL = 0.12;
  const VU_REST = 0.002;

  function vuMeterHtml(label, needleId) {
    const ticks =
      '<line transform="rotate(-42)" x1="0" y1="-62" x2="0" y2="-51"/>' +
      '<line transform="rotate(-5.5)" x1="0" y1="-62" x2="0" y2="-55"/>' +
      '<line transform="rotate(12.8)" x1="0" y1="-62" x2="0" y2="-55"/>' +
      '<line transform="rotate(20.1)" x1="0" y1="-62" x2="0" y2="-55"/>' +
      '<line transform="rotate(31)" x1="0" y1="-62" x2="0" y2="-55" stroke="#b33a32"/>' +
      '<line transform="rotate(42)" x1="0" y1="-62" x2="0" y2="-51" stroke="#b33a32"/>';
    const labels =
      '<text x="42.6" y="37.3">-20</text>' +
      '<text x="67.8" y="26.2">-10</text>' +
      '<text x="81.7" y="27.1">-5</text>' +
      '<text x="94.7" y="32.3" fill="#b33a32">0</text>' +
      '<text x="101.4" y="37.3" fill="#b33a32">+3</text>';
    return (
      '<div class="vu-meter">' +
      '<div class="vu-face">' +
      '<svg class="vu-scale" viewBox="0 0 144 76" aria-hidden="true">' +
      '<path d="M101.9 20.3 A58 58 0 0 1 110.8 26.9" fill="none" stroke="#b33a32" stroke-width="3"/>' +
      '<g transform="translate(72 70)" stroke="#2a241d" stroke-width="1.2">' + ticks + "</g>" +
      '<g font-family="Georgia, \'Times New Roman\', serif" font-size="8" font-weight="700" fill="#2a241d" text-anchor="middle">' +
      labels +
      "</g>" +
      "</svg>" +
      '<div id="' + needleId + '" class="vu-needle"></div>' +
      "</div>" +
      '<span class="vu-channel">' + label + " · VU</span>" +
      "</div>"
    );
  }

  function initVuMeters() {
    const audio = document.getElementById("audioPlayer");
    const host = document.getElementById("deckStage");
    if (!audio || !host) return;

    // All styles live in styles.css (one file, in cascade order).

    const panel = document.createElement("div");
    panel.className = "vu-panel";
    panel.setAttribute("role", "group");
    panel.setAttribute("aria-label", "Stereo output level meters");
    panel.innerHTML = vuMeterHtml("L", "vuNeedleL") + vuMeterHtml("R", "vuNeedleR");
    panel.classList.add("deck-view", "deck-vu-view");
    host.appendChild(panel);

    const needles = {
      left: document.getElementById("vuNeedleL"),
      right: document.getElementById("vuNeedleR"),
    };
    const pos = { left: 0, right: 0 }; // 0..1 across the printed scale
    let pair = null;
    let bufL = null;
    let bufR = null;
    let rafId = null;
    let rafWin = null;

    // The DSP instance is created later by app.js, so look it up lazily
    function getPair() {
      if (pair) return pair;
      const dsp = global.SoundArisDspActive;
      if (!dsp || typeof dsp.getStereoAnalysers !== "function") return null;
      pair = dsp.getStereoAnalysers();
      if (pair) {
        bufL = new Float32Array(pair.left.fftSize);
        bufR = new Float32Array(pair.right.fftSize);
      }
      return pair;
    }

    function levelToFraction(buf) {
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const rms = Math.sqrt(sum / buf.length);
      const dbfs = rms > 1e-7 ? 20 * Math.log10(rms) : -90;
      const vu = dbfs - VU_REF_DBFS;
      const f = (vu - VU_MIN_DB) / (VU_MAX_DB - VU_MIN_DB);
      return Math.min(1, Math.max(0, f));
    }

    function paint() {
      const deg = (f) => NEEDLE_MIN_DEG + f * (NEEDLE_MAX_DEG - NEEDLE_MIN_DEG);
      needles.left.style.transform = "rotate(" + deg(pos.left).toFixed(2) + "deg)";
      needles.right.style.transform = "rotate(" + deg(pos.right).toFixed(2) + "deg)";
    }

    // Only animate while the VU deck is actually shown (saves CPU, which matters on phones).
    const vuVisible = () => host.classList.contains("style-vu-meters") && !document.hidden;

    function tick() {
      rafId = null;
      if (!vuVisible()) return;
      const playing = !audio.paused && !audio.ended;
      let targetL = 0;
      let targetR = 0;
      const p = playing ? getPair() : null;
      if (p) {
        p.left.getFloatTimeDomainData(bufL);
        p.right.getFloatTimeDomainData(bufR);
        targetL = levelToFraction(bufL);
        targetR = levelToFraction(bufR);
      }
      pos.left += (targetL - pos.left) * (targetL > pos.left ? VU_RISE : VU_FALL);
      pos.right += (targetR - pos.right) * (targetR > pos.right ? VU_RISE : VU_FALL);
      const settling = pos.left > VU_REST || pos.right > VU_REST;
      if (!playing && !settling) {
        pos.left = 0;
        pos.right = 0;
      }
      paint();
      if (playing || settling) {
        rafWin = windowOf(host);
        rafId = rafWin.requestAnimationFrame(tick);
      }
    }

    function start() {
      if (rafId === null && vuVisible()) {
        rafWin = windowOf(host);
        rafId = rafWin.requestAnimationFrame(tick);
      }
    }
    new MutationObserver(start).observe(host, { attributes: true, attributeFilter: ["class"] });
    document.addEventListener("visibilitychange", start);

    global.addEventListener("soundaris:card-moved", () => {
      if (rafId !== null && rafWin && !rafWin.closed) rafWin.cancelAnimationFrame(rafId);
      rafId = null;
      start();
    });

    ["play", "playing", "pause", "ended", "emptied"].forEach((ev) => audio.addEventListener(ev, start));
    paint();
  }

  // Moves the story strip out of the right column so it spans the full card,
  // directly below the deck. Element ids are unchanged, so app.js still finds it.
  function moveStoryStripBelowDeck() {
    const strip = document.getElementById("npStoryStrip");
    const top = document.querySelector(".np-top");
    if (!strip || !top) return;
    if (top.nextElementSibling !== strip) {
      top.insertAdjacentElement("afterend", strip);
    }
  }

  // Playback controls sit under the song name, in the info column
  function moveControlsIntoInfo() {
    const card = document.getElementById("nowPlayingCard");
    const info = card ? card.querySelector(".np-info") : null;
    if (!info) return;
    [".progress-row", ".controls-row"].forEach((sel) => {
      const el = card.querySelector(":scope > " + sel);
      if (el) info.appendChild(el);
    });
  }

  // Info column layout:
  //   np-head
  //     np-head-main  : format badges / song title + favourite heart / artist · album
  //     visualizer-row: EQ & FX + style picker on top, the visualizer below (fills the height)
  function arrangeInfoColumn() {
    const title = document.getElementById("trackTitle");
    const artist = document.getElementById("trackArtist");
    const album = document.getElementById("trackAlbum");
    const vis = document.querySelector(".np-info .visualizer-row");
    const badges = document.querySelector(".np-info .np-badges");
    const fav = document.getElementById("btnFavoriteCurrent");
    if (!title || !artist || !album || !vis) return;

    const head = document.createElement("div");
    head.className = "np-head";
    const main = document.createElement("div");
    main.className = "np-head-main";
    (badges || title).parentNode.insertBefore(head, badges || title);
    head.appendChild(main);
    head.appendChild(vis);

    if (badges) main.appendChild(badges);
    const titleRow = document.createElement("div");
    titleRow.className = "np-title-row";
    titleRow.appendChild(title);
    if (fav) titleRow.appendChild(fav);
    main.appendChild(titleRow);

    const meta = document.createElement("div");
    meta.className = "np-meta";
    meta.appendChild(artist);
    meta.appendChild(album);
    main.appendChild(meta);
  }

  // Light colour theme selector in the top bar (dark/light toggle is unchanged)
  function initThemeSelect() {
    const toggle = document.getElementById("btnThemeToggle");
    if (!toggle || !toggle.parentNode) return;
    const names = [
      ["clean", "Clean Studio"], ["warm", "Warm Paper"], ["tricolour", "Tricolour Light"],
      ["neumorphism", "Neo Morphism"], ["claymorphism", "Clay Morphism"], ["minimalism", "Minimalism"],
      ["neobrutalism", "NeoBrutalism"], ["glassmorphism", "Glass Morphism"]
    ];
    const sel = document.createElement("select");
    sel.id = "themeSelect";
    sel.className = "theme-select";
    sel.title = "Light colour theme";
    sel.setAttribute("aria-label", "Light colour theme");
    names.forEach(([val, text]) => {
      const o = document.createElement("option");
      o.value = val;
      o.textContent = text;
      sel.appendChild(o);
    });
    const phoneDefault = global.matchMedia && global.matchMedia("(max-width: 760px)").matches ? "neumorphism" : "clean";
    let saved = phoneDefault;
    try { saved = localStorage.getItem("lightTheme") || phoneDefault; } catch (e) {}
    if (!names.some(([val]) => val === saved)) saved = "clean";
    const apply = (val) => {
      document.documentElement.dataset.lightTheme = val;
      sel.value = val;
    };
    apply(saved);
    sel.addEventListener("change", () => {
      apply(sel.value);
      try { localStorage.setItem("lightTheme", sel.value); } catch (e) {}
    });
    toggle.parentNode.insertBefore(sel, toggle);
  }

  // Digital readout on the Modern Digital Deck: elapsed / total time and track name
  function initDigitalReadout() {
    const audio = document.getElementById("audioPlayer");
    const lcd = document.querySelector(".digital-lcd");
    const titleEl = document.getElementById("trackTitle");
    if (!audio || !lcd) return;
    const readout = document.createElement("div");
    readout.className = "digital-readout";
    readout.innerHTML = '<span class="digital-clock">00:00 / 00:00</span><span class="digital-track"></span>';
    lcd.insertBefore(readout, lcd.querySelector(".digital-eq"));
    const clock = readout.querySelector(".digital-clock");
    const trackEl = readout.querySelector(".digital-track");
    const fmt = (sec) => {
      const s = isFinite(sec) && sec > 0 ? sec : 0;
      return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(Math.floor(s % 60)).padStart(2, "0");
    };
    const card = document.getElementById("nowPlayingCard");
    const update = () => {
      if (card && card.classList.contains("is-live")) {
        // Live radio: the listening time shown by the player, against LIVE (no song length).
        const shown = (document.getElementById("currentTime") || {}).textContent || "0:00";
        const [m, sec] = shown.split(":");
        clock.textContent = String(m).padStart(2, "0") + ":" + String(sec || "00").padStart(2, "0") + " / LIVE";
      } else {
        clock.textContent = fmt(audio.currentTime) + " / " + fmt(audio.duration);
      }
      trackEl.textContent = titleEl ? titleEl.textContent : "";
    };
    ["timeupdate", "loadedmetadata", "durationchange", "play", "pause", "ended", "emptied"].forEach((ev) =>
      audio.addEventListener(ev, update)
    );
    update();
  }

  function initNowPlayingExtras() {
    initThemeSelect();
    initDigitalReadout();
    moveStoryStripBelowDeck();
    moveControlsIntoInfo();
    arrangeInfoColumn();
    initVuMeters();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initNowPlayingExtras);
  } else {
    initNowPlayingExtras();
  }

  global.SoundArisVisualizer = {
    createVisualizer,
  };
})(window);
