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

  global.SonoraVisualizer = {
    createVisualizer,
  };
})(window);
