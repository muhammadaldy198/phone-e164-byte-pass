// Fastest Phone Normalizer: one pass over the input bytes, no strings,
// no regular expressions. Digits land speculatively in a preallocated
// output buffer; a valid line only shifts them left over its prefix.
const { readFileSync, writeSync, openSync, readdirSync } = process.getBuiltinModule('node:fs');

// Calling-code table from the brief: [code, trunk 0?, national-length mask].
// Bit L of the mask is set when a national number of L digits is allowed.
const CODES = new Int32Array([
  1,0,1024, 20,1,1792, 27,1,512, 30,0,1024, 31,1,512, 32,1,768,
  33,1,512, 34,0,512, 39,0,4032, 40,1,512, 41,1,512, 44,1,1536,
  45,0,256, 46,1,896, 47,0,256, 48,0,512, 49,1,4032, 51,1,768,
  52,0,1024, 55,1,3072, 56,0,512, 60,1,1792, 61,1,512, 64,1,1792,
  65,0,256, 66,1,768, 81,1,1536, 82,1,1792, 84,1,1536, 86,1,3072,
  90,1,1024, 91,1,1024, 92,1,1536, 94,1,512, 212,1,512, 234,1,1280,
  254,1,512, 351,0,512, 353,1,896, 380,1,512, 420,0,512, 852,0,256,
  886,1,768, 966,1,512, 971,1,768, 972,1,768,
]);
// Lookup by the first three digits: short codes fill every completion, so
// one indexed load gives code length, trunk flag and the length mask.
// Bit 15 marks Italy (+39), whose national number may begin with 0.
const T = new Int32Array(1000);
for (let k = 0; k < CODES.length; k += 3) {
  const code = CODES[k];
  const cl = code < 10 ? 1 : code < 100 ? 2 : 3;
  const span = cl === 1 ? 100 : cl === 2 ? 10 : 1;
  const info = cl | (CODES[k + 1] << 2) | (CODES[k + 2] << 3) |
    (code === 39 ? 32768 : 0);
  const base = code * span;
  T.fill(info, base, base + span);
}

const name = readdirSync('/input')[0];
let b = readFileSync('/input/' + name, null);
// Every line ends with LF; pad a missing final LF once so the scan loop
// needs no end-of-input check per byte.
if (b.length && b[b.length - 1] !== 10) b = Buffer.concat([b, Buffer.from([10])]);
const len = b.length;
// Plain Uint8Array views index faster than Buffer in the hot loop.
b = new Uint8Array(b.buffer, b.byteOffset, len);
let cap = len + 1024;
let out = new Uint8Array(cap);
let o = 0;
let lim = cap - 80;
let i = 0;

while (i < len) {
  if (o > lim) {
    const nb = new Uint8Array(cap * 2);
    nb.set(out); out = nb; cap *= 2; lim = cap - 80;
  }
  // Digits land speculatively in the output buffer at p, as raw bytes;
  // a valid line then only shifts them left over its prefix and trunk.
  const p = o + 2;
  let n = 0;      // digits collected for this line
  let plus = 0;
  let bad = 0;
  if (b[i] === 43) { // common case: leading +, then digits
    plus = 1; i++;
    while (i < len) {
      const e = b[i];
      if (e < 48 || e > 57) break;
      out[p + n++] = e; i++;
    }
  }
  // Scan one line: collect digits, skip noise, validate any extension tail.
  for (;;) {
    const c = b[i++];
    if (c >= 48 && c <= 57) {
      let q = p + n;
      out[q++] = c;
      while (i < len) {
        const e = b[i];
        if (e < 48 || e > 57) break;
        out[q++] = e; i++;
      }
      n = q - p;
      continue;
    }
    if (c === 32 || c === 45 || c === 40 || c === 41) continue;
    if (c === 10) break;
    if (c === 9 || c === 46 || c === 47) continue;
    if (c === 43) { if (plus || n) bad = 1; plus = 1; continue; }
    if (c === 13) { // CR of a CR LF line ending is not part of the line
      if (i < len && b[i] === 10) { i++; break; }
      bad = 1; continue;
    }
    if (c === 35 || (c >= 65 && c <= 90) || (c >= 97 && c <= 122)) {
      // First letter or #: the rest of the line must be an extension,
      // marker x / ext / ext. / extension / # (any case), blanks,
      // 1 to 6 digits, blanks, end of line. A good tail is dropped.
      let ok = 0;
      const lc = c | 32;
      if (c === 35 || lc === 120) ok = 1;
      else if (lc === 101 && i + 1 < len &&
               (b[i] | 32) === 120 && (b[i + 1] | 32) === 116) {
        i += 2; ok = 1;
        if (i < len && b[i] === 46) i++;
        else if (i < len && (b[i] | 32) === 101) {
          if (i + 5 < len && (b[i + 1] | 32) === 110 &&
              (b[i + 2] | 32) === 115 && (b[i + 3] | 32) === 105 &&
              (b[i + 4] | 32) === 111 && (b[i + 5] | 32) === 110) i += 6;
          else ok = 0;
        }
      }
      if (ok) {
        while (i < len && (b[i] === 32 || b[i] === 9)) i++;
        let e = 0;
        while (i < len && b[i] >= 48 && b[i] <= 57) { i++; e++; }
        if (e < 1 || e > 6) ok = 0;
        else {
          while (i < len && (b[i] === 32 || b[i] === 9)) i++;
          if (i < len && b[i] === 13) i++;
          if (i < len && b[i] === 10) i++;
          else if (i < len) ok = 0;
        }
      }
      if (!ok) {
        bad = 1;
        while (i < len && b[i] !== 10) i++;
        if (i < len) i++;
      }
      break;
    }
    bad = 1;
    while (i < len && b[i] !== 10) i++;
    if (i < len) i++;
    break;
  }

  let done = 0;
  if (!bad && n) {
    let s = 0; // index of the calling code within the digits at p
    if (!plus && n === 10 && out[p] > 49) {
      // Ten digits, first 2-9, no prefix: North American national number.
      out[o] = 43; out[o + 1] = 49; out[p + 10] = 10;
      o = p + 11; done = 1;
    } else if (!plus) {
      const d0 = out[p];
      if (n > 1 && d0 === 48 && out[p + 1] === 48) s = 2;
      else if (n > 2 && out[p] === 48 && out[p + 1] === 49 &&
               out[p + 2] === 49) s = 3;
      else if (d0 === 48) bad = 1;
      else if (n === 10 && d0 > 49) {
        // Ten digits, first 2-9, no prefix: North American national number.
        out[o] = 43; out[o + 1] = 49; out[p + 10] = 10;
        o = p + 11; done = 1;
      }
    }
    if (!bad && !done) {
      if (s >= n) bad = 1;
      else {
        const idx = (out[p + s] - 48) * 100 +
          (s + 1 < n ? (out[p + s + 1] - 48) * 10 : 0) +
          (s + 2 < n ? out[p + s + 2] - 48 : 0);
        const info = T[idx];
        if (!info) bad = 1;
        else {
          const cl = info & 3;
          let a = s + cl;       // index of the national number
          let nl = n - a;       // its length
          if ((info & 4) && nl > 0 && out[p + a] === 48) { a++; nl--; }
          if (nl < 0 || nl > 11 || !((info >> (3 + nl)) & 1)) bad = 1;
          else if (out[p + a] === 48 && !(info & 32768)) bad = 1;
          else if (cl === 1 && out[p + a] < 50) bad = 1;
          else {
            // Keep code digits [s, s+cl) and national [a, n): copy them
            // left over the reserved two bytes, closing any trunk gap.
            // A manual loop beats copyWithin calls at this size.
            out[o] = 43;
            const keep = cl + nl;
            if (a === s + cl) {
              for (let k = 0; k < cl + nl; k++) out[o + 1 + k] = out[p + s + k];
            } else {
              for (let k = 0; k < cl; k++) out[o + 1 + k] = out[p + s + k];
              for (let k = 0; k < nl; k++) out[o + 1 + cl + k] = out[p + a + k];
            }
            out[o + 1 + keep] = 10;
            o += 2 + keep; done = 1;
          }
        }
      }
    }
  }
  if (!done) { // INVALID
    out[o++] = 73; out[o++] = 78; out[o++] = 86; out[o++] = 65;
    out[o++] = 76; out[o++] = 73; out[o++] = 68; out[o++] = 10;
  }
}
writeSync(openSync('/output/' + name.slice(0, -2) + 'out', 'w'), out, 0, o);
process.exit(0); // answer file is written; skip runtime teardown
