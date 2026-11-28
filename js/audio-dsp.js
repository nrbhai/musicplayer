(function (global) {
  "use strict";

  const EQ_FREQUENCIES = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
  const EQ_LABELS = ["32", "64", "125", "250", "500", "1K", "2K", "4K", "8K", "16K"];

  const EQ_PRESETS = {
    flat: { name: "Flat", bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
    bass: { name: "Bass Boost", bands: [6, 5, 4, 2, 0, 0, 0, 1, 2, 2] },
    rock: { name: "Rock", bands: [4, 3, 1, -1, -2, 0, 2, 4, 5, 5] },
    pop: { name: "Pop", bands: [-1, 1, 3, 4, 3, 0, -1, 1, 3, 3] },
    jazz: { name: "Jazz", bands: [3, 2, 1, 2, -1, -1, 0, 2, 3, 4] },
    classical: { name: "Classical", bands: [4, 3, 2, 0, -1, 0, 1, 3, 4, 4] },
    vocal: { name: "Vocal Clarity", bands: [-3, -2, 0, 2, 4, 5, 4, 2, 0, -1] },
    electronic: { name: "Electronic", bands: [5, 4, 2, 0, -2, 1, 2, 4, 5, 5] },
  };

  const SPATIAL_PRESETS = {
    off: {
      name: "Off (Natural)",
      surround: 0,
      ambience: 0,
      subBass: 0,
      clarity: 0,
      leveler: false,
    },
    music: {
      name: "Spatial Music",
      surround: 55,
      ambience: 22,
      subBass: 35,
      clarity: 40,
      leveler: false,
    },
    cinema: {
      name: "Cinema Surround",
      surround: 85,
      ambience: 42,
      subBass: 65,
      clarity: 55,
      leveler: true,
    },
    dialogue: {
      name: "Voice / Dialogue",
      surround: 20,
      ambience: 8,
      subBass: 0,
      clarity: 75,
      leveler: true,
    },
    night: {
      name: "Night Mode",
      surround: 35,
      ambience: 12,
      subBass: 20,
      clarity: 45,
      leveler: true,
    },
  };

  function isSafariBrowser() {
    if (typeof navigator === "undefined" || !navigator.userAgent) return false;
    return /^((?!chrome|android|crios|fxios|edg).)*safari/i.test(navigator.userAgent);
  }

  function buildRoomImpulseResponse(ctx) {
    const sampleRate = ctx.sampleRate || 44100;
    const length = Math.floor(sampleRate * 1.15);
    const buffer = ctx.createBuffer(2, length, sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const env = Math.pow(1 - t, 3.2);
        const white = Math.random() * 2 - 1;
        // Warm low-pass damping so ambience feels like a real room
        lp = lp * 0.72 + white * 0.28;
        data[i] = lp * env;
      }
    }
    return buffer;
  }

  // Touch devices (phones, tablets) and Safari start on the native audio path.
  const nativeFirst =
    isSafariBrowser() || (typeof global.matchMedia === "function" && global.matchMedia("(pointer: coarse)").matches);

  function createAudioDsp(audioEl) {
    let ctx = null;
    let source = null;
    let analyser = null;
    let vuAnalyserL = null;
    let vuAnalyserR = null;
    let eqFilters = [];
    let subBassFilter = null;
    let clarityFilter = null;
    let airFilter = null;
    let gainLL = null;
    let gainRR = null;
    let gainLR = null;
    let gainRL = null;
    let preGain = null;
    let limiter = null;
    let ambienceConvolver = null;
    let ambienceGain = null;
    let ambienceSource = null;
    let ambienceConnected = false;
    let ambienceOffTimer = null;
    let dryGain = null;
    let mixBus = null;
    let compressor = null;
    let levelerConnected = false;
    let initialized = false;

    const currentSettings = {
      enabled: !isSafariBrowser(),
      eqPreset: "flat",
      bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      spatialPreset: "off",
      surround: 0,
      ambience: 0,
      subBass: 0,
      clarity: 0,
      leveler: false,
    };

    function hasActiveProcessing(s) {
      if (!s.enabled) return false;
      if (s.surround > 0 || s.ambience > 0 || s.subBass > 0 || s.clarity > 0 || s.leveler) return true;
      return s.bands.some((g) => Math.abs(g) > 0.05);
    }

    function initGraph() {
      if (initialized) return true;
      // Safari and phones play through the device's native audio path until an EQ/FX effect is
      // switched on. Routing through Web Audio with nothing to do only adds real-time deadlines,
      // which phones occasionally miss: that is heard as a crackle.
      if (nativeFirst && !hasActiveProcessing(currentSettings)) {
        return false;
      }
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx || !audioEl) return false;

      try {
        // Audio buffer size. Every effect must finish within the buffer's length, or the music
        // stutters. "playback" sounds large but Chrome gives it only ~20 ms, which a phone's audio
        // thread overruns whenever the system briefly pauses it (core switching, thermal
        // throttling, other apps). So touch devices ask for 150 ms by number, and desktops keep
        // "playback". The extra delay is unnoticeable in a music player; pause and volume react
        // a sixth of a second later at most.
        const hints = nativeFirst ? [0.15, "playback"] : ["playback"];
        for (const latencyHint of hints) {
          try {
            ctx = new AudioCtx({ latencyHint });
            break;
          } catch (_e) {}
        }
        if (!ctx) ctx = new AudioCtx(); // older Safari takes no options
        source = ctx.createMediaElementSource(audioEl);

        // Pre-amp: turned down by about as much as the EQ/effects boost, so boosts never clip.
        preGain = ctx.createGain();
        preGain.gain.value = 1;

        // 10-band EQ
        eqFilters = EQ_FREQUENCIES.map((freq, idx) => {
          const f = ctx.createBiquadFilter();
          if (idx === 0) f.type = "lowshelf";
          else if (idx === EQ_FREQUENCIES.length - 1) f.type = "highshelf";
          else {
            f.type = "peaking";
            f.Q.value = 1.4;
          }
          f.frequency.value = freq;
          f.gain.value = 0;
          return f;
        });

        // Tone enhancements
        subBassFilter = ctx.createBiquadFilter();
        subBassFilter.type = "lowshelf";
        subBassFilter.frequency.value = 80;
        subBassFilter.gain.value = 0;

        clarityFilter = ctx.createBiquadFilter();
        clarityFilter.type = "peaking";
        clarityFilter.frequency.value = 3500;
        clarityFilter.Q.value = 1.0;
        clarityFilter.gain.value = 0;

        airFilter = ctx.createBiquadFilter();
        airFilter.type = "highshelf";
        airFilter.frequency.value = 10000;
        airFilter.gain.value = 0;

        // Mid-Side stereo widener matrix
        const splitter = ctx.createChannelSplitter(2);
        const merger = ctx.createChannelMerger(2);
        gainLL = ctx.createGain();
        gainRR = ctx.createGain();
        gainLR = ctx.createGain();
        gainRL = ctx.createGain();
        gainLL.gain.value = 1;
        gainRR.gain.value = 1;
        gainLR.gain.value = 0;
        gainRL.gain.value = 0;

        // Parallel Spatial Room Reverb
        dryGain = ctx.createGain();
        dryGain.gain.value = 1;
        ambienceGain = ctx.createGain();
        ambienceGain.gain.value = 0;
        ambienceConvolver = ctx.createConvolver();
        ambienceConvolver.buffer = buildRoomImpulseResponse(ctx);

        // Dynamics Compressor (Volume Leveler / Night Mode)
        compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -2;
        compressor.knee.value = 4;
        compressor.ratio.value = 1.2;
        compressor.attack.value = 0.006;
        compressor.release.value = 0.2;

        // Post-DSP Analyser for visualizer
        analyser = ctx.createAnalyser();
        analyser.fftSize = 2048; // fine frequency detail for the visualizer (1024 bins)
        analyser.smoothingTimeConstant = 0.7;

        // Connect chain: source -> preGain -> eqFilters -> subBass -> clarity -> air -> stereo matrix -> dry/wet -> mixBus -> (leveler) -> limiter -> analyser -> destination
        source.connect(preGain);
        let tail = preGain;
        for (const f of eqFilters) {
          tail.connect(f);
          tail = f;
        }
        tail.connect(subBassFilter);
        subBassFilter.connect(clarityFilter);
        clarityFilter.connect(airFilter);

        airFilter.connect(splitter);
        splitter.connect(gainLL, 0);
        splitter.connect(gainLR, 0);
        splitter.connect(gainRR, 1);
        splitter.connect(gainRL, 1);

        gainLL.connect(merger, 0, 0);
        gainRL.connect(merger, 0, 0);
        gainRR.connect(merger, 0, 1);
        gainLR.connect(merger, 0, 1);

        merger.connect(dryGain);
        // The reverb is only wired in while Ambience is turned up (see applyNodes): a convolver is
        // one of the heaviest audio effects and would otherwise run all the time.
        ambienceSource = merger;
        ambienceConvolver.connect(ambienceGain);

        // Final safety limiter: catches any peak that would still go past full scale.
        limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -1;
        limiter.knee.value = 0;
        limiter.ratio.value = 20;
        limiter.attack.value = 0.001;
        limiter.release.value = 0.1;

        // dry + reverb meet in mixBus. The Leveler compressor sits between mixBus and the limiter
        // only while Leveler is on (see applyNodes): it costs about as much as the whole 10-band EQ.
        mixBus = ctx.createGain();
        dryGain.connect(mixBus);
        ambienceGain.connect(mixBus);
        compressor.connect(limiter);
        mixBus.connect(limiter);
        levelerConnected = false;
        limiter.connect(analyser);
        analyser.connect(ctx.destination);

        // Stereo taps for the VU meters: same post-DSP signal, split into L and R
        const vuSplitter = ctx.createChannelSplitter(2);
        vuAnalyserL = ctx.createAnalyser();
        vuAnalyserR = ctx.createAnalyser();
        vuAnalyserL.fftSize = 512;
        vuAnalyserR.fftSize = 512;
        vuAnalyserL.smoothingTimeConstant = 0;
        vuAnalyserR.smoothingTimeConstant = 0;
        limiter.connect(vuSplitter);
        vuSplitter.connect(vuAnalyserL, 0);
        vuSplitter.connect(vuAnalyserR, 1);

        initialized = true;
        applyNodes();
        return true;
      } catch (_err) {
        initialized = false;
        analyser = null;
        vuAnalyserL = null;
        vuAnalyserR = null;
        return false;
      }
    }

    function applyNodes() {
      if (!initialized || !ctx) return;
      const active = currentSettings.enabled;
      const now = ctx.currentTime;

      eqFilters.forEach((f, idx) => {
        const g = active ? currentSettings.bands[idx] || 0 : 0;
        f.gain.setTargetAtTime(g, now, 0.02);
      });

      subBassFilter.gain.setTargetAtTime(
        active ? (currentSettings.subBass / 100) * 9 : 0,
        now,
        0.02
      );
      clarityFilter.gain.setTargetAtTime(
        active ? (currentSettings.clarity / 100) * 5.5 : 0,
        now,
        0.02
      );
      airFilter.gain.setTargetAtTime(
        active ? (currentSettings.clarity / 100) * 3.5 : 0,
        now,
        0.02
      );

      const width = active ? (currentSettings.surround / 100) * 0.48 : 0;
      gainLL.gain.setTargetAtTime(1 + width, now, 0.02);
      gainRR.gain.setTargetAtTime(1 + width, now, 0.02);
      gainLR.gain.setTargetAtTime(-width, now, 0.02);
      gainRL.gain.setTargetAtTime(-width, now, 0.02);

      const wet = active ? (currentSettings.ambience / 100) * 0.34 : 0;
      ambienceGain.gain.setTargetAtTime(wet, now, 0.02);

      // Headroom: the largest boost in the chain (EQ band, sub-bass, clarity/air, stereo widening),
      // up to 12 dB. Turning the input down by that much keeps boosted music below full scale.
      const subDb = active ? (currentSettings.subBass / 100) * 9 : 0;
      const clarityDb = active ? (currentSettings.clarity / 100) * 5.5 : 0;
      const bandDb = active ? Math.max(0, ...currentSettings.bands) : 0;
      const widenDb = width > 0 ? 20 * Math.log10(1 + width) : 0;
      const boostDb = Math.max(bandDb, subDb) + 0.5 * clarityDb + widenDb + (wet > 0 ? 1 : 0);
      // 75% of the boost: real music rarely peaks in every boosted band at once, and the limiter
      // below catches the rest, so effects don't sound quieter than playing without them.
      const headroomDb = Math.min(12, 0.75 * boostDb);
      preGain.gain.setTargetAtTime(Math.pow(10, -headroomDb / 20), now, 0.05);
      clearTimeout(ambienceOffTimer);
      if (wet > 0 && !ambienceConnected) {
        ambienceSource.connect(ambienceConvolver);
        ambienceConnected = true;
      } else if (wet === 0 && ambienceConnected) {
        // let the reverb fade out first, then take it out of the chain
        ambienceOffTimer = setTimeout(() => {
          if (ambienceConnected && ambienceGain.gain.value < 0.001) {
            try {
              ambienceSource.disconnect(ambienceConvolver);
            } catch (_e) {}
            ambienceConnected = false;
          }
        }, 400);
      }

      // Leveler: route through the compressor only while it is switched on.
      const wantLeveler = active && currentSettings.leveler;
      if (wantLeveler && !levelerConnected) {
        compressor.threshold.value = -24;
        compressor.knee.value = 18;
        compressor.ratio.value = 6;
        mixBus.connect(compressor);
        try {
          mixBus.disconnect(limiter);
        } catch (_e) {}
        levelerConnected = true;
      } else if (!wantLeveler && levelerConnected) {
        mixBus.connect(limiter);
        try {
          mixBus.disconnect(compressor);
        } catch (_e) {}
        levelerConnected = false;
      }
    }

    function applySettings(next) {
      if (next && typeof next === "object") {
        if (typeof next.enabled === "boolean") currentSettings.enabled = next.enabled;
        if (typeof next.eqPreset === "string") currentSettings.eqPreset = next.eqPreset;
        if (Array.isArray(next.bands) && next.bands.length === EQ_FREQUENCIES.length) {
          currentSettings.bands = next.bands.map((v) => Math.max(-12, Math.min(12, Number(v) || 0)));
        }
        if (typeof next.spatialPreset === "string") currentSettings.spatialPreset = next.spatialPreset;
        if (typeof next.surround === "number") currentSettings.surround = Math.max(0, Math.min(100, next.surround));
        if (typeof next.ambience === "number") currentSettings.ambience = Math.max(0, Math.min(100, next.ambience));
        if (typeof next.subBass === "number") currentSettings.subBass = Math.max(0, Math.min(100, next.subBass));
        if (typeof next.clarity === "number") currentSettings.clarity = Math.max(0, Math.min(100, next.clarity));
        if (typeof next.leveler === "boolean") currentSettings.leveler = next.leveler;
      }

      if (hasActiveProcessing(currentSettings) && !initialized) {
        initGraph();
      }
      applyNodes();
    }

    function resume() {
      initGraph();
      if (ctx && ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
    }

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && ctx && ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
    });

    function getSettings() {
      return Object.assign({}, currentSettings, {
        bands: currentSettings.bands.slice(),
      });
    }

    function getAnalyserNode() {
      return analyser;
    }

    // Returns { left, right } AnalyserNodes for the VU meters, or null before the graph exists
    function getStereoAnalysers() {
      return vuAnalyserL && vuAnalyserR ? { left: vuAnalyserL, right: vuAnalyserR } : null;
    }

    const api = {
      resume,
      applySettings,
      getSettings,
      getAnalyserNode,
      getStereoAnalysers,
    };

    // Expose the live instance so the VU meters (loaded separately) can find it
    global.SoundArisDspActive = api;
    return api;
  }

  global.SoundArisDsp = {
    EQ_FREQUENCIES,
    EQ_LABELS,
    EQ_PRESETS,
    SPATIAL_PRESETS,
    createAudioDsp,
  };
})(window);
