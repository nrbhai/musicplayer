(function (global) {
  "use strict";

  function writeString(view, offset, str) {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  }

  /**
   * Generate a clean stereo 16-bit PCM WAV Blob from a chord progression.
   */
  function createSynthWavBlob(options) {
    const sampleRate = 22050;
    const duration = options.duration || 24;
    const numSamples = Math.floor(sampleRate * duration);
    const numChannels = 1;
    const bytesPerSample = 2;
    const dataSize = numSamples * numChannels * bytesPerSample;
    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);

    writeString(view, 0, "RIFF");
    view.setUint32(4, 36 + dataSize, true);
    writeString(view, 8, "WAVE");
    writeString(view, 12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
    view.setUint16(32, numChannels * bytesPerSample, true);
    view.setUint16(34, 16, true);
    writeString(view, 36, "data");
    view.setUint32(40, dataSize, true);

    const chords = options.chords;
    const beatDur = options.beatDur || 0.5;
    const stepDur = options.stepDur || 4.0;
    const timbre = options.timbre || "warm";

    for (let i = 0; i < numSamples; i++) {
      const t = i / sampleRate;
      const chordIdx = Math.floor(t / stepDur) % chords.length;
      const chord = chords[chordIdx];
      const localStepT = t % stepDur;

      // Soft envelope per chord change + fade in/out at track ends
      const stepEnv = Math.min(1, localStepT / 0.15) * Math.min(1, (stepDur - localStepT) / 0.2 + 0.35);
      const trackFade = Math.min(1, t / 0.5) * Math.min(1, (duration - t) / 1.2);

      // Gentle rhythmic pulse
      const beatPos = (t % beatDur) / beatDur;
      const pulse = 0.72 + 0.28 * Math.exp(-beatPos * 4.5);

      let sample = 0;
      for (let c = 0; c < chord.length; c++) {
        const freq = chord[c];
        if (timbre === "pulse") {
          sample += (Math.sin(2 * Math.PI * freq * t) + 0.35 * Math.sin(4 * Math.PI * freq * t)) * 0.24;
        } else if (timbre === "pluck") {
          const arpSlot = Math.floor((t % (beatDur * chord.length)) / beatDur);
          const weight = arpSlot === c ? 0.55 : 0.16;
          sample += Math.sin(2 * Math.PI * freq * t) * weight;
        } else {
          sample += (Math.sin(2 * Math.PI * freq * t) + 0.2 * Math.sin(6 * Math.PI * freq * t)) * 0.26;
        }
      }

      const value = Math.max(-0.92, Math.min(0.92, sample * stepEnv * pulse * trackFade * 0.45));
      view.setInt16(44 + i * 2, Math.round(value * 32767), true);
    }

    return new Blob([buffer], { type: "audio/wav" });
  }

  function createCoverDataUri(title, c1, c2) {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320" viewBox="0 0 320 320">' +
      '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0%" stop-color="' + c1 + '"/>' +
      '<stop offset="100%" stop-color="' + c2 + '"/>' +
      "</linearGradient></defs>" +
      '<rect width="320" height="320" rx="20" fill="url(#g)"/>' +
      '<circle cx="160" cy="145" r="76" fill="rgba(255,255,255,0.12)" stroke="rgba(255,255,255,0.35)" stroke-width="2"/>' +
      '<circle cx="160" cy="145" r="22" fill="rgba(13,16,23,0.65)"/>' +
      '<text x="160" y="268" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="20" font-weight="700">' +
      title.replace(/&/g, "&amp;").replace(/</g, "&lt;") +
      "</text></svg>";
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  }

  const DEMO_DEFINITIONS = [
    {
      id: "demo-midnight-drift",
      title: "Midnight Drift",
      artist: "Bharat Ensemble",
      album: "Bharat Studio Sessions",
      format: "WAV",
      duration: 24,
      favorite: true,
      colors: ["#ff9933", "#138808"],
      synth: {
        duration: 24,
        stepDur: 4,
        beatDur: 0.75,
        timbre: "warm",
        chords: [
          [220.0, 261.63, 329.63, 392.0], // Am7
          [174.61, 220.0, 261.63, 329.63], // Fmaj7
          [130.81, 196.0, 246.94, 329.63], // Cmaj7
          [196.0, 246.94, 293.66, 392.0], // G6
        ],
      },
      lyrics: [
        "[ti:Midnight Drift]",
        "[ar:Bharat Ensemble]",
        "[00:00.50]Neon reflections shimmer on the quiet street",
        "[00:04.20]Soft piano chords fall in a steady beat",
        "[00:08.30]Click any lyric line to jump straight through time",
        "[00:12.40]Drop your MP3, FLAC, OGG, or WAV files anytime",
        "[00:16.50]Load custom .lrc files or stamp lines on the fly",
        "[00:20.40]Midnight drifts slowly underneath the open sky",
      ].join("\n"),
      story: {
        genre: "Ambient Piano / Lo-Fi",
        releaseYear: "2026",
        songSummary:
          "Built around a warm Am7-Fmaj7-Cmaj7-G6 progression, Midnight Drift was composed as a late-night headphone test piece highlighting Rhodes-like overtones and synced lyric transitions.",
        artistSummary:
          "Bharat Ensemble is the player's built-in studio collective—crafting synthesized harmonic sketches directly in your browser with zero external audio files.",
      },
    },
    {
      id: "demo-solaris-pulse",
      title: "Solaris Pulse",
      artist: "Analog Horizon",
      album: "Built-in Demo Sessions",
      format: "WAV",
      duration: 20,
      favorite: false,
      colors: ["#f97316", "#7c2d12"],
      synth: {
        duration: 20,
        stepDur: 4,
        beatDur: 0.5,
        timbre: "pulse",
        chords: [
          [146.83, 220.0, 261.63, 329.63],
          [130.81, 196.0, 246.94, 293.66],
          [110.0, 164.81, 220.0, 261.63],
          [164.81, 246.94, 293.66, 392.0],
        ],
      },
      lyrics: [
        "[ti:Solaris Pulse]",
        "[ar:Analog Horizon]",
        "[00:00.50]Warm copper waveforms rising through the evening haze",
        "[00:04.30]Harmonic oscillators glowing in a golden phase",
        "[00:08.30]Build your playlists, shuffle tracks, or loop a single song",
        "[00:12.30]Adjust timing offset when your lyrics drift along",
        "[00:16.20]Solaris fades gently as the night turns cool and calm",
      ].join("\n"),
      story: {
        genre: "Synthwave / Retro Electronic",
        releaseYear: "2026",
        songSummary:
          "Solaris Pulse pairs second-harmonic analog-style synth tones with a steady half-second rhythmic envelope—a nod to 1980s chrome cassette mixtapes.",
        artistSummary:
          "Analog Horizon explores tape-inspired electronic textures, warm saturation, and retro Hi-Fi deck aesthetics.",
      },
    },
    {
      id: "demo-rain-on-glass",
      title: "Rain on Glass",
      artist: "Lo-Fi Sketchbook",
      album: "Built-in Demo Sessions",
      format: "WAV",
      duration: 20,
      favorite: false,
      colors: ["#10b981", "#064e3b"],
      synth: {
        duration: 20,
        stepDur: 4,
        beatDur: 0.45,
        timbre: "pluck",
        chords: [
          [261.63, 329.63, 392.0, 493.88],
          [220.0, 261.63, 329.63, 440.0],
          [174.61, 220.0, 293.66, 349.23],
          [196.0, 246.94, 293.66, 392.0],
        ],
      },
      lyrics: [
        "[ti:Rain on Glass]",
        "[ar:Lo-Fi Sketchbook]",
        "[00:00.60]Raindrops tracing patterns down the windowpane",
        "[00:04.40]Gentle plucked arpeggios echo in the rain",
        "[00:08.40]Switch between synced karaoke and plain lyric views",
        "[00:12.40]Export edited lyrics as .lrc whenever you choose",
        "[00:16.40]A quiet little corner for your music to stay",
      ].join("\n"),
      story: {
        genre: "Acoustic Lo-Fi",
        releaseYear: "2026",
        songSummary:
          "Rain on Glass cycles through delicate plucked arpeggios inspired by rainy-day café study tapes and handwritten cassette sleeve notes.",
        artistSummary:
          "Lo-Fi Sketchbook focuses on intimate, minimal melodies meant for focus sessions, reading, and late-night coding.",
      },
    },
  ];

  function buildDemoTracks() {
    return DEMO_DEFINITIONS.map((def) => {
      const blob = createSynthWavBlob(def.synth);
      const url = typeof URL !== "undefined" && URL.createObjectURL ? URL.createObjectURL(blob) : "";
      return {
        id: def.id,
        title: def.title,
        artist: def.artist,
        album: def.album,
        format: def.format,
        duration: def.duration,
        favorite: def.favorite,
        isDemo: true,
        blob,
        url,
        coverUrl: createCoverDataUri(def.title, def.colors[0], def.colors[1]),
        lyricsRaw: def.lyrics,
        lyricsOffset: 0,
        story: def.story ? Object.assign({}, def.story) : null,
      };
    });
  }

  global.SonoraDemo = {
    buildDemoTracks,
    createSynthWavBlob,
  };
})(window);
