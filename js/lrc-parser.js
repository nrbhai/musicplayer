(function (global) {
  "use strict";

  const TIMESTAMP_REGEX = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
  const META_REGEX = /^\[(ti|ar|al|au|by|offset|length):(.*)\]$/i;

  function formatTimestamp(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    const hundredths = Math.floor((seconds - Math.floor(seconds)) * 100);
    return (
      String(mins).padStart(2, "0") +
      ":" +
      String(secs).padStart(2, "0") +
      "." +
      String(hundredths).padStart(2, "0")
    );
  }

  function parseTimestampToSeconds(minStr, secStr, fracStr) {
    const mins = parseInt(minStr, 10) || 0;
    const secs = parseInt(secStr, 10) || 0;
    let frac = 0;
    if (fracStr) {
      if (fracStr.length === 1) frac = parseInt(fracStr, 10) / 10;
      else if (fracStr.length === 2) frac = parseInt(fracStr, 10) / 100;
      else frac = parseInt(fracStr.slice(0, 3), 10) / 1000;
    }
    return mins * 60 + secs + frac;
  }

  /**
   * Parse raw LRC or plain lyrics text.
   * Returns { synced: boolean, lines: Array<{ time: number|null, text: string }>, plainText: string, meta: object }
   */
  function parseLyrics(rawText) {
    if (!rawText || typeof rawText !== "string") {
      return { synced: false, lines: [], plainText: "", meta: {} };
    }

    const normalized = rawText.replace(/\r\n?/g, "\n").trim();
    if (!normalized) {
      return { synced: false, lines: [], plainText: "", meta: {} };
    }

    const rawLines = normalized.split("\n");
    const timedLines = [];
    const plainLines = [];
    const meta = {};

    for (const rawLine of rawLines) {
      const trimmed = rawLine.trim();
      if (!trimmed) {
        plainLines.push("");
        continue;
      }

      const metaMatch = trimmed.match(META_REGEX);
      if (metaMatch) {
        meta[metaMatch[1].toLowerCase()] = metaMatch[2].trim();
        continue;
      }

      TIMESTAMP_REGEX.lastIndex = 0;
      const matches = [];
      let m;
      while ((m = TIMESTAMP_REGEX.exec(trimmed)) !== null) {
        matches.push({
          time: parseTimestampToSeconds(m[1], m[2], m[3]),
          endIndex: m.index + m[0].length,
        });
      }

      if (matches.length > 0) {
        const textOnly = trimmed.replace(TIMESTAMP_REGEX, "").trim();
        plainLines.push(textOnly);
        for (const ts of matches) {
          timedLines.push({
            time: ts.time,
            text: textOnly || "♪",
          });
        }
      } else {
        plainLines.push(trimmed);
      }
    }

    if (timedLines.length > 0) {
      const offsetMs = meta.offset ? parseFloat(meta.offset) || 0 : 0;
      if (offsetMs !== 0) {
        for (const item of timedLines) {
          item.time = Math.max(0, item.time + offsetMs / 1000);
        }
      }
      timedLines.sort((a, b) => a.time - b.time);
      return {
        synced: true,
        lines: timedLines,
        plainText: plainLines.join("\n").trim(),
        meta,
      };
    }

    return {
      synced: false,
      lines: plainLines.map((text) => ({ time: null, text })),
      plainText: plainLines.join("\n").trim(),
      meta,
    };
  }

  /**
   * Find the active lyric line index given current playback time (seconds) and user offset (seconds).
   */
  function findActiveLineIndex(lines, currentTimeSeconds, offsetSeconds) {
    if (!Array.isArray(lines) || lines.length === 0) return -1;
    const effectiveTime = currentTimeSeconds + (offsetSeconds || 0);
    let active = -1;
    for (let i = 0; i < lines.length; i++) {
      const lineTime = lines[i].time;
      if (lineTime !== null && lineTime <= effectiveTime + 0.05) {
        active = i;
      } else if (lineTime !== null && lineTime > effectiveTime + 0.05) {
        break;
      }
    }
    return active;
  }

  /**
   * Sort LRC lines chronologically while preserving metadata header tags.
   */
  function sortLrcText(rawText) {
    const parsed = parseLyrics(rawText);
    if (!parsed.synced) return rawText;
    const out = [];
    for (const [k, v] of Object.entries(parsed.meta)) {
      out.push("[" + k + ":" + v + "]");
    }
    for (const line of parsed.lines) {
      out.push("[" + formatTimestamp(line.time) + "]" + line.text);
    }
    return out.join("\n");
  }

  /**
   * Build downloadable .lrc string for a track.
   */
  function exportToLrc(track, rawLyricsText) {
    const parsed = parseLyrics(rawLyricsText);
    const header = [];
    if (track && track.title) header.push("[ti:" + track.title + "]");
    if (track && track.artist) header.push("[ar:" + track.artist + "]");
    if (track && track.album) header.push("[al:" + track.album + "]");

    if (parsed.synced) {
      const body = parsed.lines.map(
        (l) => "[" + formatTimestamp(l.time) + "]" + (l.text === "♪" ? "" : l.text)
      );
      return header.concat(body).join("\n");
    }
    return header.concat((rawLyricsText || "").split(/\r?\n/)).join("\n");
  }

  /**
   * Build clean plain-text (.txt) lyrics without LRC timestamps or metadata tags.
   */
  function exportToTxt(track, rawLyricsText) {
    const parsed = parseLyrics(rawLyricsText);
    const body = parsed.plainText || (rawLyricsText || "").trim();
    if (track && track.title) {
      const header = track.artist && track.artist !== "Unknown Artist"
        ? track.title + " - " + track.artist
        : track.title;
      return header + "\n\n" + body;
    }
    return body;
  }

  global.SoundArisLrc = {
    parseLyrics,
    findActiveLineIndex,
    formatTimestamp,
    sortLrcText,
    exportToLrc,
    exportToTxt,
  };
})(window);
