(function (global) {
  "use strict";

  function createVisualizer(canvas, audioEl, dspEngine) {
    const ctx = canvas.getContext("2d");
    let mode = "bars"; // "bars" | "wave" | "off"
    let analyser = null;
    let freqData = null;
    let timeData = null;
    let rafId = null;
    let isPlaying = false;
    let phase = 0;

    function syncAnalyser() {
      if (!analyser && dspEngine && typeof dspEngine.getAnalyserNode === "function") {
        analyser = dspEngine.getAnalyserNode();
      }
      if (analyser && !freqData) {
        freqData = new Uint8Array(analyser.frequencyBinCount);
        timeData = new Uint8Array(analyser.fftSize);
      }
    }

    function resume() {
      if (dspEngine && typeof dspEngine.resume === "function") {
        dspEngine.resume();
      }
      syncAnalyser();
    }

    function setPlaying(playing) {
      isPlaying = Boolean(playing);
      if (isPlaying && !rafId) {
        drawFrame();
      }
    }

    function setMode(nextMode) {
      mode = nextMode;
      if (mode === "off") {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      } else if (!rafId) {
        drawFrame();
      }
    }

    function getMode() {
      return mode;
    }

    function getTricolorGradient(w) {
      const grad = ctx.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, "#ff9933");
      grad.addColorStop(0.5, "#1d3c8a");
      grad.addColorStop(1, "#138808");
      return grad;
    }

    function drawFrame() {
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      if (mode === "off") {
        rafId = null;
        return;
      }

      syncAnalyser();
      const grad = getTricolorGradient(w);
      phase += isPlaying ? 0.08 : 0.015;

      if (mode === "bars") {
        const barCount = 36;
        const gap = 3;
        const barW = (w - gap * (barCount - 1)) / barCount;
        let hasLiveSignal = false;

        if (analyser && freqData && isPlaying) {
          analyser.getByteFrequencyData(freqData);
          for (let k = 0; k < freqData.length; k++) {
            if (freqData[k] > 0) {
              hasLiveSignal = true;
              break;
            }
          }
        }

        ctx.fillStyle = grad;
        for (let i = 0; i < barCount; i++) {
          let ratio;
          if (hasLiveSignal) {
            const idx = Math.floor((i / barCount) * (freqData.length * 0.75));
            ratio = Math.max(0.08, freqData[idx] / 255);
          } else if (isPlaying) {
            ratio = 0.2 + 0.55 * Math.abs(Math.sin(phase + i * 0.35) * Math.cos(phase * 0.6 + i * 0.12));
          } else {
            ratio = 0.1;
          }
          const barH = Math.max(3, ratio * (h - 6));
          const x = i * (barW + gap);
          const y = h - barH - 2;
          ctx.globalAlpha = isPlaying ? 0.9 : 0.45;
          ctx.fillRect(x, y, barW, barH);
        }
        ctx.globalAlpha = 1;
      } else if (mode === "wave") {
        let hasWave = false;
        if (analyser && timeData && isPlaying) {
          analyser.getByteTimeDomainData(timeData);
          for (let k = 0; k < timeData.length; k++) {
            if (Math.abs(timeData[k] - 128) > 1) {
              hasWave = true;
              break;
            }
          }
        }

        ctx.strokeStyle = grad;
        ctx.lineWidth = 2.2;
        ctx.globalAlpha = isPlaying ? 0.92 : 0.48;
        ctx.beginPath();
        const points = 64;
        for (let i = 0; i < points; i++) {
          const x = (i / (points - 1)) * w;
          let y = h / 2;
          if (hasWave) {
            const idx = Math.floor((i / points) * timeData.length);
            y = (timeData[idx] / 255) * h;
          } else if (isPlaying) {
            y = h / 2 + Math.sin(phase * 1.6 + i * 0.28) * (h * 0.28) * Math.sin((i / points) * Math.PI);
          }
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      if (isPlaying) {
        rafId = requestAnimationFrame(drawFrame);
      } else {
        rafId = null;
      }
    }

    // Initial idle render
    drawFrame();

    return {
      resume,
      setPlaying,
      setMode,
      getMode,
      redraw: drawFrame,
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

    // Stylesheet for the meters and light deck overrides
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "deck-light.css";
    document.head.appendChild(link);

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

    // The DSP instance is created later by app.js, so look it up lazily
    function getPair() {
      if (pair) return pair;
      const dsp = global.SonoraDspActive;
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

    function tick() {
      rafId = null;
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
        rafId = requestAnimationFrame(tick);
      }
    }

    function start() {
      if (rafId === null) rafId = requestAnimationFrame(tick);
    }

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

  // Song name and the visualizer share one row; artist and album share one line
  function arrangeInfoColumn() {
    const title = document.getElementById("trackTitle");
    const artist = document.getElementById("trackArtist");
    const album = document.getElementById("trackAlbum");
    const vis = document.querySelector(".np-info .visualizer-row");
    const canvas = document.getElementById("visualizerCanvas");
    if (!title || !artist || !album || !vis) return;
    const head = document.createElement("div");
    head.className = "np-head";
    title.parentNode.insertBefore(head, title);
    head.appendChild(title);
    head.appendChild(vis);
    const meta = document.createElement("div");
    meta.className = "np-meta";
    artist.parentNode.insertBefore(meta, artist);
    meta.appendChild(artist);
    meta.appendChild(album);
    // Taller drawing buffer so the bars have room to rise
    if (canvas) {
      canvas.width = 640;
      canvas.height = 160;
    }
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
    let saved = "clean";
    try { saved = localStorage.getItem("lightTheme") || "clean"; } catch (e) {}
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
    const update = () => {
      clock.textContent = fmt(audio.currentTime) + " / " + fmt(audio.duration);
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

  global.SonoraVisualizer = {
    createVisualizer,
  };
})(window);
