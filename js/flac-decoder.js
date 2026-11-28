(function (global) {
  "use strict";

  function BitReader(bytes, startOffset) {
    this.bytes = bytes;
    this.bytePos = startOffset || 0;
    this.bitBuf = 0;
    this.bitCount = 0;
  }

  BitReader.prototype.alignToByte = function () {
    const drop = this.bitCount & 7;
    if (drop > 0) {
      this.bitCount -= drop;
      this.bitBuf &= (1 << this.bitCount) - 1;
    }
  };

  BitReader.prototype.readBits = function (n) {
    if (n === 0) return 0;
    if (n > 16) {
      const hi = this.readBits(n - 16);
      const lo = this.readBits(16);
      return hi * 65536 + lo;
    }
    while (this.bitCount < n) {
      if (this.bytePos >= this.bytes.length) {
        throw new Error("Unexpected EOF in FLAC bitstream");
      }
      this.bitBuf = (this.bitBuf << 8) | this.bytes[this.bytePos++];
      this.bitCount += 8;
    }
    const shift = this.bitCount - n;
    const val = (this.bitBuf >>> shift) & ((1 << n) - 1);
    this.bitCount = shift;
    this.bitBuf &= shift === 0 ? 0 : (1 << shift) - 1;
    return val >>> 0;
  };

  BitReader.prototype.readSignedBits = function (n) {
    if (n === 0) return 0;
    const u = this.readBits(n);
    const signBit = Math.pow(2, n - 1);
    return u >= signBit ? u - Math.pow(2, n) : u;
  };

  BitReader.prototype.readUnary = function () {
    let q = 0;
    while (true) {
      while (this.bitCount === 0) {
        if (this.bytePos >= this.bytes.length) {
          throw new Error("Unexpected EOF in Rice unary");
        }
        this.bitBuf = this.bytes[this.bytePos++];
        this.bitCount = 8;
      }
      this.bitCount--;
      const bit = (this.bitBuf >>> this.bitCount) & 1;
      this.bitBuf &= (1 << this.bitCount) - 1;
      if (bit === 1) return q;
      q++;
    }
  };

  BitReader.prototype.readUtf8Uint = function () {
    const first = this.readBits(8);
    if ((first & 0x80) === 0) return first;
    let len = 0;
    let mask = 0x40;
    let val = first;
    while ((first & mask) !== 0) {
      len++;
      mask >>= 1;
    }
    val &= mask - 1;
    for (let i = 0; i < len; i++) {
      val = val * 64 + (this.readBits(8) & 0x3f);
    }
    return val;
  };

  const SAMPLE_RATE_TABLE = [
    0, 88200, 176400, 192000, 8000, 16000, 22050, 24000, 32000, 44100, 48000, 96000,
  ];
  const BPS_TABLE = [0, 8, 12, 0, 16, 20, 24, 32];

  function decodeResidual(br, blockSize, predictorOrder, out, offset) {
    const method = br.readBits(2);
    if (method > 1) throw new Error("Unsupported FLAC residual method");
    const paramBits = method === 0 ? 4 : 5;
    const escapeParam = method === 0 ? 15 : 31;
    const partitionOrder = br.readBits(4);
    const numPartitions = 1 << partitionOrder;
    const partSize = blockSize >> partitionOrder;

    let sampleIdx = offset;
    for (let p = 0; p < numPartitions; p++) {
      const count = p === 0 ? partSize - predictorOrder : partSize;
      const param = br.readBits(paramBits);
      if (param === escapeParam) {
        const rawBits = br.readBits(5);
        for (let i = 0; i < count; i++) {
          out[sampleIdx++] = rawBits === 0 ? 0 : br.readSignedBits(rawBits);
        }
      } else {
        for (let i = 0; i < count; i++) {
          const q = br.readUnary();
          const rem = br.readBits(param);
          const u = q * Math.pow(2, param) + rem;
          out[sampleIdx++] = (u % 2) !== 0 ? -Math.floor((u + 1) / 2) : Math.floor(u / 2);
        }
      }
    }
  }

  function decodeSubframe(br, blockSize, bps) {
    const zeroPad = br.readBits(1);
    if (zeroPad !== 0) throw new Error("Invalid FLAC subframe padding");
    const type = br.readBits(6);
    let wastedBits = 0;
    if (br.readBits(1) === 1) {
      wastedBits = br.readUnary() + 1;
    }
    const effBps = bps - wastedBits;
    const out = new Array(blockSize);

    if (type === 0) {
      // CONSTANT
      const val = br.readSignedBits(effBps);
      for (let i = 0; i < blockSize; i++) out[i] = val;
    } else if (type === 1) {
      // VERBATIM
      for (let i = 0; i < blockSize; i++) out[i] = br.readSignedBits(effBps);
    } else if (type >= 8 && type <= 12) {
      // FIXED
      const order = type & 7;
      for (let i = 0; i < order; i++) out[i] = br.readSignedBits(effBps);
      decodeResidual(br, blockSize, order, out, order);
      for (let i = order; i < blockSize; i++) {
        const r = out[i];
        if (order === 1) out[i] = r + out[i - 1];
        else if (order === 2) out[i] = r + 2 * out[i - 1] - out[i - 2];
        else if (order === 3) out[i] = r + 3 * out[i - 1] - 3 * out[i - 2] + out[i - 3];
        else if (order === 4) {
          out[i] = r + 4 * out[i - 1] - 6 * out[i - 2] + 4 * out[i - 3] - out[i - 4];
        }
      }
    } else if (type >= 32 && type <= 63) {
      // LPC
      const order = (type & 31) + 1;
      for (let i = 0; i < order; i++) out[i] = br.readSignedBits(effBps);
      const qlpPrecision = br.readBits(4) + 1;
      const shift = br.readSignedBits(5);
      const coefs = new Array(order);
      for (let i = 0; i < order; i++) coefs[i] = br.readSignedBits(qlpPrecision);
      decodeResidual(br, blockSize, order, out, order);
      const divisor = Math.pow(2, shift);
      for (let i = order; i < blockSize; i++) {
        let sum = 0;
        for (let j = 0; j < order; j++) {
          sum += coefs[j] * out[i - 1 - j];
        }
        out[i] = out[i] + Math.floor(sum / divisor);
      }
    } else {
      throw new Error("Unsupported FLAC subframe type: " + type);
    }

    if (wastedBits > 0) {
      const mult = Math.pow(2, wastedBits);
      for (let i = 0; i < blockSize; i++) out[i] *= mult;
    }
    return out;
  }

  function decodeFlacToWavBlob(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    let pos = 0;

    // Skip optional leading ID3v2 tag
    if (bytes.length >= 10 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
      const id3Size =
        ((bytes[6] & 0x7f) << 21) |
        ((bytes[7] & 0x7f) << 14) |
        ((bytes[8] & 0x7f) << 7) |
        (bytes[9] & 0x7f);
      pos = 10 + id3Size;
    }

    if (
      pos + 4 > bytes.length ||
      bytes[pos] !== 0x66 ||
      bytes[pos + 1] !== 0x4c ||
      bytes[pos + 2] !== 0x61 ||
      bytes[pos + 3] !== 0x43
    ) {
      throw new Error("Not a valid native FLAC stream");
    }
    pos += 4;

    let streamSampleRate = 44100;
    let streamChannels = 2;
    let streamBps = 16;
    let isLast = false;

    while (!isLast && pos + 4 <= bytes.length) {
      const hdr = bytes[pos];
      isLast = (hdr & 0x80) !== 0;
      const blockType = hdr & 0x7f;
      const len = (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3];
      const blockStart = pos + 4;
      const blockEnd = blockStart + len;
      if (blockType === 0 && len >= 18 && blockEnd <= bytes.length) {
        const b10 = bytes[blockStart + 10];
        const b11 = bytes[blockStart + 11];
        const b12 = bytes[blockStart + 12];
        const b13 = bytes[blockStart + 13];
        streamSampleRate = (b10 << 12) | (b11 << 4) | (b12 >> 4);
        streamChannels = ((b12 >> 1) & 7) + 1;
        streamBps = (((b12 & 1) << 4) | (b13 >> 4)) + 1;
      }
      pos = blockEnd;
    }

    const br = new BitReader(bytes, pos);
    const decodedChunks = [];
    let totalSamplesPerCh = 0;

    while (br.bytePos < bytes.length - 2) {
      br.alignToByte();
      if (br.bytePos >= bytes.length - 2 && br.bitCount === 0) break;

      const sync = br.readBits(14);
      if (sync !== 0x3ffe) {
        break;
      }
      br.readBits(1); // reserved
      br.readBits(1); // blocking strategy

      const bsCode = br.readBits(4);
      const srCode = br.readBits(4);
      const chAssign = br.readBits(4);
      const bpsCode = br.readBits(3);
      br.readBits(1); // reserved

      br.readUtf8Uint(); // frame/sample number

      let blockSize = 0;
      if (bsCode === 1) blockSize = 192;
      else if (bsCode >= 2 && bsCode <= 5) blockSize = 576 << (bsCode - 2);
      else if (bsCode === 6) blockSize = br.readBits(8) + 1;
      else if (bsCode === 7) blockSize = br.readBits(16) + 1;
      else if (bsCode >= 8) blockSize = 256 << (bsCode - 8);
      if (blockSize <= 0) throw new Error("Invalid FLAC block size");

      let sampleRate = streamSampleRate;
      if (srCode >= 1 && srCode <= 11) sampleRate = SAMPLE_RATE_TABLE[srCode];
      else if (srCode === 12) sampleRate = br.readBits(8) * 1000;
      else if (srCode === 13) sampleRate = br.readBits(16);
      else if (srCode === 14) sampleRate = br.readBits(16) * 10;
      if (sampleRate > 0) streamSampleRate = sampleRate;

      const frameBps = bpsCode === 0 ? streamBps : BPS_TABLE[bpsCode] || streamBps;
      br.readBits(8); // header CRC-8

      const numChannels = chAssign <= 7 ? chAssign + 1 : 2;
      const subframes = new Array(numChannels);
      for (let ch = 0; ch < numChannels; ch++) {
        let chBps = frameBps;
        if (chAssign === 8 && ch === 1) chBps++;
        else if (chAssign === 9 && ch === 0) chBps++;
        else if (chAssign === 10 && ch === 1) chBps++;
        subframes[ch] = decodeSubframe(br, blockSize, chBps);
      }

      br.alignToByte();
      br.readBits(16); // footer CRC-16

      // Channel decorrelation into left/right (or mono)
      const outChannels = numChannels === 1 ? 1 : 2;
      const scale = Math.pow(2, frameBps - 1);
      const pcm = new Int16Array(blockSize * outChannels);

      for (let i = 0; i < blockSize; i++) {
        let l = subframes[0][i];
        let r = numChannels > 1 ? subframes[1][i] : l;

        if (chAssign === 8) {
          r = l - r;
        } else if (chAssign === 9) {
          l = r + l;
        } else if (chAssign === 10) {
          let mid = l * 2;
          const side = r;
          if ((side & 1) !== 0) mid += 1;
          l = Math.floor((mid + side) / 2);
          r = Math.floor((mid - side) / 2);
        }

        if (outChannels === 1) {
          const s = Math.max(-1, Math.min(1, l / scale));
          pcm[i] = Math.round(s * 32767);
        } else {
          const sl = Math.max(-1, Math.min(1, l / scale));
          const sr = Math.max(-1, Math.min(1, r / scale));
          pcm[i * 2] = Math.round(sl * 32767);
          pcm[i * 2 + 1] = Math.round(sr * 32767);
        }
      }

      decodedChunks.push(pcm);
      totalSamplesPerCh += blockSize;
    }

    if (totalSamplesPerCh === 0) {
      throw new Error("No audio frames decoded from FLAC");
    }

    const outChannels = streamChannels === 1 ? 1 : 2;
    return encodeInt16ChunksToWavBlob(decodedChunks, totalSamplesPerCh, outChannels, streamSampleRate);
  }

  function encodeInt16ChunksToWavBlob(chunks, totalSamplesPerCh, numChannels, sampleRate) {
    const dataSize = totalSamplesPerCh * numChannels * 2;
    const headerBuffer = new ArrayBuffer(44);
    const view = new DataView(headerBuffer);

    function writeAscii(off, s) {
      for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
    }

    writeAscii(0, "RIFF");
    view.setUint32(4, 36 + dataSize, true);
    writeAscii(8, "WAVE");
    writeAscii(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * numChannels * 2, true);
    view.setUint16(32, numChannels * 2, true);
    view.setUint16(34, 16, true);
    writeAscii(36, "data");
    view.setUint32(40, dataSize, true);

    return new Blob([headerBuffer].concat(chunks), { type: "audio/wav" });
  }

  function audioBufferToWavBlob(audioBuffer) {
    const numChannels = Math.min(2, audioBuffer.numberOfChannels || 1);
    const sampleRate = audioBuffer.sampleRate || 44100;
    const length = audioBuffer.length;
    const pcm = new Int16Array(length * numChannels);
    const ch0 = audioBuffer.getChannelData(0);
    const ch1 = numChannels > 1 ? audioBuffer.getChannelData(1) : ch0;

    for (let i = 0; i < length; i++) {
      const s0 = Math.max(-1, Math.min(1, ch0[i]));
      if (numChannels === 1) {
        pcm[i] = Math.round(s0 * 32767);
      } else {
        const s1 = Math.max(-1, Math.min(1, ch1[i]));
        pcm[i * 2] = Math.round(s0 * 32767);
        pcm[i * 2 + 1] = Math.round(s1 * 32767);
      }
    }

    return encodeInt16ChunksToWavBlob([pcm], length, numChannels, sampleRate);
  }

  global.SoundArisFlac = {
    decodeFlacToWavBlob,
    audioBufferToWavBlob,
  };
})(window);
