(function (global) {
  "use strict";

  function readUint32BE(view, offset) {
    return (
      ((view[offset] << 24) >>> 0) |
      (view[offset + 1] << 16) |
      (view[offset + 2] << 8) |
      view[offset + 3]
    ) >>> 0;
  }

  function readUint24BE(view, offset) {
    return (view[offset] << 16) | (view[offset + 1] << 8) | view[offset + 2];
  }

  function readSyncsafe32(view, offset) {
    return (
      ((view[offset] & 0x7f) << 21) |
      ((view[offset + 1] & 0x7f) << 14) |
      ((view[offset + 2] & 0x7f) << 7) |
      (view[offset + 3] & 0x7f)
    );
  }

  function decodeText(bytes, encodingByte) {
    if (!bytes || bytes.length === 0) return "";
    try {
      if (encodingByte === 1 || encodingByte === 2) {
        // UTF-16 with optional BOM or UTF-16BE
        let littleEndian = false;
        let start = 0;
        if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
          littleEndian = true;
          start = 2;
        } else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
          littleEndian = false;
          start = 2;
        } else if (encodingByte === 2) {
          littleEndian = false;
        }
        const decoder = new TextDecoder(littleEndian ? "utf-16le" : "utf-16be");
        return decoder.decode(bytes.subarray(start)).replace(/\0+$/, "").trim();
      }
      if (encodingByte === 3) {
        return new TextDecoder("utf-8").decode(bytes).replace(/\0+$/, "").trim();
      }
      // 0 = ISO-8859-1 / UTF-8 fallback
      return new TextDecoder("iso-8859-1").decode(bytes).replace(/\0+$/, "").trim();
    } catch (_err) {
      let str = "";
      for (let i = 0; i < bytes.length; i++) {
        if (bytes[i] !== 0) str += String.fromCharCode(bytes[i]);
      }
      return str.trim();
    }
  }

  function findNullTerminator(bytes, start, isUtf16) {
    if (isUtf16) {
      for (let i = start; i + 1 < bytes.length; i += 2) {
        if (bytes[i] === 0 && bytes[i + 1] === 0) return i;
      }
      return bytes.length;
    }
    for (let i = start; i < bytes.length; i++) {
      if (bytes[i] === 0) return i;
    }
    return bytes.length;
  }

  function parseId3v2(bytes) {
    if (bytes.length < 10) return null;
    if (bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return null; // "ID3"

    const majorVersion = bytes[3];
    const flags = bytes[5];
    const tagSize = readSyncsafe32(bytes, 6);
    const tagEnd = Math.min(bytes.length, 10 + tagSize);

    let pos = 10;
    // Skip extended header if present (bit 6)
    if ((flags & 0x40) !== 0 && pos + 4 <= tagEnd) {
      const extSize = majorVersion === 4 ? readSyncsafe32(bytes, pos) : readUint32BE(bytes, pos);
      pos += majorVersion === 4 ? extSize : extSize + 4;
    }

    const result = {};

    while (pos < tagEnd) {
      let frameId = "";
      let frameSize = 0;
      let headerLen = 0;

      if (majorVersion === 2) {
        if (pos + 6 > tagEnd) break;
        frameId = String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2]);
        frameSize = readUint24BE(bytes, pos + 3);
        headerLen = 6;
      } else {
        if (pos + 10 > tagEnd) break;
        frameId = String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]);
        frameSize = majorVersion === 4 ? readSyncsafe32(bytes, pos + 4) : readUint32BE(bytes, pos + 4);
        headerLen = 10;
      }

      if (!frameId.trim() || frameId.charCodeAt(0) === 0 || frameSize <= 0) break;
      const frameStart = pos + headerLen;
      const frameEnd = Math.min(tagEnd, frameStart + frameSize);
      const payload = bytes.subarray(frameStart, frameEnd);

      if (frameId === "TIT2" || frameId === "TT2") {
        result.title = decodeText(payload.subarray(1), payload[0]);
      } else if (frameId === "TPE1" || frameId === "TP1") {
        result.artist = decodeText(payload.subarray(1), payload[0]);
      } else if (frameId === "TALB" || frameId === "TAL") {
        result.album = decodeText(payload.subarray(1), payload[0]);
      } else if (frameId === "USLT" || frameId === "ULT") {
        if (payload.length > 4) {
          const enc = payload[0];
          const isUtf16 = enc === 1 || enc === 2;
          const descEnd = findNullTerminator(payload, 4, isUtf16);
          const textStart = Math.min(payload.length, descEnd + (isUtf16 ? 2 : 1));
          const lyrics = decodeText(payload.subarray(textStart), enc);
          if (lyrics) result.lyrics = lyrics;
        }
      } else if (frameId === "APIC" && payload.length > 4 && !result.coverBlob) {
        const enc = payload[0];
        const isUtf16 = enc === 1 || enc === 2;
        const mimeEnd = findNullTerminator(payload, 1, false);
        const mime = decodeText(payload.subarray(1, mimeEnd), 0) || "image/jpeg";
        const picTypePos = mimeEnd + 1;
        if (picTypePos + 1 < payload.length) {
          const descEnd = findNullTerminator(payload, picTypePos + 1, isUtf16);
          const imgStart = descEnd + (isUtf16 ? 2 : 1);
          if (imgStart < payload.length && typeof Blob !== "undefined") {
            result.coverBlob = new Blob([payload.subarray(imgStart)], { type: mime });
          }
        }
      }

      pos = frameEnd;
    }

    return result;
  }

  function parseFlac(bytes) {
    if (bytes.length < 8) return null;
    let pos = 0;
    // Skip optional leading ID3v2 header sometimes prepended to FLAC files
    if (bytes.length >= 10 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
      pos = 10 + readSyncsafe32(bytes, 6);
    }
    if (pos + 8 > bytes.length) return null;
    if (bytes[pos] !== 0x66 || bytes[pos + 1] !== 0x4c || bytes[pos + 2] !== 0x61 || bytes[pos + 3] !== 0x43) {
      return null; // "fLaC"
    }

    const result = {};
    pos += 4;
    let isLast = false;

    while (!isLast && pos + 4 <= bytes.length) {
      const header = bytes[pos];
      isLast = (header & 0x80) !== 0;
      const blockType = header & 0x7f;
      const blockLen = readUint24BE(bytes, pos + 1);
      const blockStart = pos + 4;
      const blockEnd = Math.min(bytes.length, blockStart + blockLen);
      const block = bytes.subarray(blockStart, blockEnd);

      // 4 = VORBIS_COMMENT
      if (blockType === 4 && block.length >= 8) {
        let vp = 0;
        const vendorLen =
          (block[vp] | (block[vp + 1] << 8) | (block[vp + 2] << 16) | (block[vp + 3] << 24)) >>> 0;
        vp += 4 + vendorLen;
        if (vp + 4 <= block.length) {
          const count =
            (block[vp] | (block[vp + 1] << 8) | (block[vp + 2] << 16) | (block[vp + 3] << 24)) >>> 0;
          vp += 4;
          const utf8 = new TextDecoder("utf-8");
          for (let i = 0; i < count && vp + 4 <= block.length; i++) {
            const len =
              (block[vp] | (block[vp + 1] << 8) | (block[vp + 2] << 16) | (block[vp + 3] << 24)) >>> 0;
            vp += 4;
            if (vp + len > block.length) break;
            const entry = utf8.decode(block.subarray(vp, vp + len));
            vp += len;
            const eq = entry.indexOf("=");
            if (eq > 0) {
              const key = entry.slice(0, eq).toUpperCase();
              const val = entry.slice(eq + 1).trim();
              if (key === "TITLE" && !result.title) result.title = val;
              else if (key === "ARTIST" && !result.artist) result.artist = val;
              else if (key === "ALBUM" && !result.album) result.album = val;
              else if ((key === "LYRICS" || key === "UNSYNCEDLYRICS") && !result.lyrics) {
                result.lyrics = val;
              }
            }
          }
        }
      }

      // 6 = PICTURE
      if (blockType === 6 && block.length >= 32 && !result.coverBlob) {
        let pp = 4; // skip picture type
        const mimeLen = readUint32BE(block, pp);
        pp += 4;
        const mime = new TextDecoder("ascii").decode(block.subarray(pp, pp + mimeLen)) || "image/jpeg";
        pp += mimeLen;
        const descLen = readUint32BE(block, pp);
        pp += 4 + descLen + 16; // skip width, height, depth, colors
        if (pp + 4 <= block.length) {
          const dataLen = readUint32BE(block, pp);
          pp += 4;
          if (pp + dataLen <= block.length && typeof Blob !== "undefined") {
            result.coverBlob = new Blob([block.subarray(pp, pp + dataLen)], { type: mime });
          }
        }
      }

      pos = blockEnd;
    }

    return result;
  }

  function parseMp4Atoms(bytes, start, end, result, depth) {
    if (depth > 8) return;
    let pos = start;
    while (pos + 8 <= end) {
      let size = readUint32BE(bytes, pos);
      const type = String.fromCharCode(
        bytes[pos + 4],
        bytes[pos + 5],
        bytes[pos + 6],
        bytes[pos + 7]
      );
      if (size === 0) size = end - pos;
      if (size < 8 || pos + size > end) break;

      const bodyStart = pos + 8;
      const bodyEnd = pos + size;

      if (type === "moov" || type === "udta" || type === "ilst") {
        parseMp4Atoms(bytes, bodyStart, bodyEnd, result, depth + 1);
      } else if (type === "meta") {
        // meta box has 4-byte version/flags before children
        if (bodyStart + 4 < bodyEnd) {
          parseMp4Atoms(bytes, bodyStart + 4, bodyEnd, result, depth + 1);
        }
      } else if (type === "\xa9nam" || type === "\xa9ART" || type === "\xa9alb" || type === "\xa9lyr" || type === "covr") {
        // Look inside for 'data' atom
        let dp = bodyStart;
        while (dp + 16 <= bodyEnd) {
          const dSize = readUint32BE(bytes, dp);
          const dType = String.fromCharCode(bytes[dp + 4], bytes[dp + 5], bytes[dp + 6], bytes[dp + 7]);
          if (dSize < 16 || dp + dSize > bodyEnd) break;
          if (dType === "data") {
            const dataFlag = readUint32BE(bytes, dp + 8);
            const payload = bytes.subarray(dp + 16, dp + dSize);
            if (type === "covr" && !result.coverBlob && typeof Blob !== "undefined") {
              const mime = dataFlag === 14 ? "image/png" : "image/jpeg";
              result.coverBlob = new Blob([payload], { type: mime });
            } else {
              const text = new TextDecoder("utf-8").decode(payload).trim();
              if (type === "\xa9nam") result.title = text;
              else if (type === "\xa9ART") result.artist = text;
              else if (type === "\xa9alb") result.album = text;
              else if (type === "\xa9lyr") result.lyrics = text;
            }
          }
          dp += dSize;
        }
      }

      pos = bodyEnd;
    }
  }

  function parseFilenameMetadata(filename) {
    const base = (filename || "Untitled Track").replace(/\.[^.]+$/, "");
    const extMatch = (filename || "").match(/\.([^.]+)$/);
    const ext = extMatch ? extMatch[1].toUpperCase() : "AUDIO";

    const dashIdx = base.indexOf(" - ");
    if (dashIdx > 0) {
      return {
        title: base.slice(dashIdx + 3).trim() || base,
        artist: base.slice(0, dashIdx).trim() || "Unknown Artist",
        album: "",
        format: ext,
      };
    }

    return {
      title: base,
      artist: "Unknown Artist",
      album: "",
      format: ext,
    };
  }

  async function extractMetadata(fileOrBlob, filename) {
    const fallback = parseFilenameMetadata(filename || fileOrBlob.name || "Untitled");
    try {
      // Read up to 2 MB header slice for tags/art (safe and fast even for large FLAC/WAV files)
      const slice = fileOrBlob.slice(0, Math.min(fileOrBlob.size, 2 * 1024 * 1024));
      const buffer = await slice.arrayBuffer();
      const bytes = new Uint8Array(buffer);

      let tags = parseId3v2(bytes);
      if (!tags) tags = parseFlac(bytes);
      if (!tags && bytes.length >= 12) {
        const box = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]);
        if (box === "ftyp") {
          tags = {};
          parseMp4Atoms(bytes, 0, bytes.length, tags, 0);
        }
      }

      if (!tags) return fallback;
      return {
        title: tags.title || fallback.title,
        artist: tags.artist || fallback.artist,
        album: tags.album || fallback.album,
        lyrics: tags.lyrics || "",
        coverBlob: tags.coverBlob || null,
        format: fallback.format,
      };
    } catch (_err) {
      return fallback;
    }
  }

  global.SoundArisMetadata = {
    extractMetadata,
    parseFilenameMetadata,
    parseId3v2,
    parseFlac,
  };
})(window);
