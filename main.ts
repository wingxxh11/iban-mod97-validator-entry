// Fastest Bulk IBAN Checksum Validator in Node.
//
// SWAR digit-chunk scan: the body is consumed four bytes at a time
// when all four are digits (the common case). The four bytes form
// one 32-bit word; every byte is a digit exactly when its high
// nibble is 3 both before and after adding 6 to each byte (a carry
// out of a byte only happens from a byte whose high nibble was not
// 3, so it can only turn an already-failing word into another
// failing one). XOR with 0x30303030 turns the digit bytes into
// 0..9 and two lane multiplies extract the chunk value. A chunk
// that is not four digits is sorted out cheaply first: a leading
// space or newline is handled at once, otherwise a two-character
// step through a 256-entry single-byte table (packed
// multiplier<<6 | value) covers letters, and a single-byte path
// covers the rest. No 64K pair table is built at startup.
// Modular-multiplier reduction: the table packs the multiplier
// already reduced mod 97 (digit 10, letter 100 mod 97 = 3), and
// a four-digit chunk folds as rem*9 + pair01*3 + pair23 because
// 10^4 mod 97 = 9 and 100 mod 97 = 3. The running value is
// reduced mod 97 after every step, so before every step it is
// below 97 and the largest value ever reduced is 9740 (two
// letters): always a small integer, never a double, and every
// division operand is about 100x smaller than the naive
// rem*10000+chunk form, with no threshold branch.
// The head (two letters + two check digits) folds in at the end:
// with 10^6 mod 97 = 27 and 100 mod 97 = 3 the final test is one
// small Barrett reduction, exactly the brief's move-first-four-
// to-the-end rearrangement. Lines already known invalid are
// skipped straight to their newline. Answers go into one
// preallocated buffer written once at the end. Startup builds only
// the 256-entry table: no pair table, no module loader beyond the
// CommonJS require Node gives a plain main.ts.

const { readFileSync, writeFileSync, readdirSync } = require("node:fs");

// Single-byte table packed (mult mod 97)<<6 | value; 0 = junk.
const tab = new Array(256).fill(0);
for (let c = 48; c <= 57; c++) tab[c] = (10 << 6) | (c - 48);
for (let c = 65; c <= 90; c++) tab[c] = (3 << 6) | (c - 55);
for (let c = 97; c <= 122; c++) tab[c] = (3 << 6) | (c - 87);

const inputDir = process.env.MAKEFUN_INPUT_DIR || "/input";
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
const name = readdirSync(inputDir)[0];
const raw = readFileSync(inputDir + "/" + name);
const b = new Uint8Array(raw.buffer, raw.byteOffset, raw.length);
const n = b.length;
// Answers run 9 or 11 bytes per line against input lines averaging
// 17+ bytes even for junk, so 3n/4 covers nearly every mix and the
// grow path covers empty-line floods.
let outBuf = Buffer.allocUnsafe((n * 3 >> 2) + 64);
let out = new Uint8Array(outBuf.buffer, outBuf.byteOffset, outBuf.length);
let p = 0;

function grow() {
  const bigger = Buffer.allocUnsafe(out.length * 2 + 64);
  bigger.set(out.subarray(0, p));
  outBuf = bigger;
  out = new Uint8Array(bigger.buffer, bigger.byteOffset, bigger.length);
}
function writeXX() {
  out[p] = 88; out[p + 1] = 88; out[p + 2] = 32; out[p + 3] = 73;
  out[p + 4] = 78; out[p + 5] = 86; out[p + 6] = 65; out[p + 7] = 76;
  out[p + 8] = 73; out[p + 9] = 68; out[p + 10] = 10; p += 11;
}

let i = 0;
while (i < n) {
  if (p + 11 > out.length) grow();
  // Fast head: two letters then two check digits, no spaces.
  let c = 0;
  let cc0 = b[i] & 223;
  let cc1 = b[i + 1] & 223;
  let d0 = b[i + 2] - 48;
  let d1 = b[i + 3] - 48;
  if (i + 3 < n && ((cc0 - 65) >>> 0) < 26 && ((cc1 - 65) >>> 0) < 26 &&
      (d0 >>> 0) < 10 && (d1 >>> 0) < 10) {
    i += 4;
  } else {
    c = b[i];
    while (c === 32) c = b[++i];
    if (c === 10 || i >= n) { writeXX(); i++; continue; }
    cc0 = c;
    if (cc0 >= 97 && cc0 <= 122) cc0 -= 32;
    if (cc0 < 65 || cc0 > 90) {
      writeXX();
      while (i < n && b[i] !== 10) i++;
      i++;
      continue;
    }
    i++;
    c = b[i];
    while (c === 32) c = b[++i];
    cc1 = c;
    if (cc1 >= 97 && cc1 <= 122) cc1 -= 32;
    if (i >= n || cc1 < 65 || cc1 > 90) {
      writeXX();
      while (i < n && b[i] !== 10) i++;
      i++;
      continue;
    }
    i++;
    c = b[i];
    while (c === 32) c = b[++i];
    d0 = -1;
    d1 = -1;
    if (i < n && c !== 10) {
      d0 = c - 48;
      i++;
      c = b[i];
      while (c === 32) c = b[++i];
      if (i < n && c !== 10) {
        d1 = c - 48;
        i++;
      }
    }
  }
  let valid = d0 >= 0 && d0 <= 9 && d1 >= 0 && d1 <= 9;
  let rem = 0;
  let len = 4;
  if (valid) {
    while (i < n) {
      if (i + 3 < n) {
        const w = b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24);
        const x = w ^ 0x30303030;
        if ((x & 0xf0f0f0f0) === 0 &&
            ((w + 0x06060606) & 0xf0f0f0f0) === 0x30303030) {
          len += 4;
          i += 4;
          if (len > 34) { valid = false; break; }
          const q = ((x & 0x00ff00ff) * 10) + ((x >> 8) & 0x00ff00ff);
          rem = rem * 9 + (q & 65535) * 3 + (q >>> 16);
          rem %= 97;
          continue;
        }
        const c0 = b[i];
        if (c0 === 32) { i++; continue; }
        if (c0 === 10) { i++; break; }
        const e1 = tab[c0];
        if (e1 !== 0) {
          const e2 = tab[b[i + 1]];
          if (e2 !== 0) {
            len += 2;
            i += 2;
            if (len > 34) { valid = false; break; }
            const m2 = e2 >> 6;
            rem = rem * ((e1 >> 6) * m2) + ((e1 & 63) * m2 + (e2 & 63));
            rem %= 97;
            continue;
          }
        }
      }
      c = b[i];
      if (c === 10) { i++; break; }
      i++;
      if (c === 32) continue;
      len++;
      if (len > 34) { valid = false; break; }
      const s = tab[c];
      if (s === 0) { valid = false; break; }
      rem = rem * (s >> 6) + (s & 63);
      rem %= 97;
    }
    if (valid) {
      // (rem*10^6 + head) mod 97, head = v0 v1 check as six digits:
      // = 27*(rem mod 97) + 9*v0 + 3*v1 + check (mod 97), v = cc-55,
      // and 9*55+3*55 = 660 folds both offsets into one subtraction.
      // t stays in [120, 3111], where (t*2703)>>18 is exact Barrett
      // division by 97 (2703 = ceil(2^18/97)).
      const t = rem * 27 + 9 * cc0 + 3 * cc1 + d0 * 10 + d1 - 660;
      valid = len >= 15 && t - ((t * 2703) >> 18) * 97 === 1;
    }
  }
  if (!valid && (i === 0 || b[i - 1] !== 10)) {
    while (i < n && b[i] !== 10) i++;
    i++;
  }
  out[p] = cc0;
  out[p + 1] = cc1;
  if (valid) {
    out[p + 2] = 32; out[p + 3] = 86; out[p + 4] = 65; out[p + 5] = 76;
    out[p + 6] = 73; out[p + 7] = 68; out[p + 8] = 10; p += 9;
  } else {
    out[p + 2] = 32; out[p + 3] = 73; out[p + 4] = 78; out[p + 5] = 86;
    out[p + 6] = 65; out[p + 7] = 76; out[p + 8] = 73; out[p + 9] = 68;
    out[p + 10] = 10; p += 11;
  }
}
writeFileSync(outputDir + "/" + name.slice(0, -2) + "out", outBuf.subarray(0, p));
