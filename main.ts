// Fastest Bulk IBAN Checksum Validator in Node.
//
// Repair challenger: the body is consumed two bytes at a time. A
// 64K-entry pair table maps each ordered byte pair to a packed
// multiplier<<12 | value (a digit contributes one decimal digit, a
// letter two: A=10 .. Z=35, so a pair multiplies the running value
// by 100, 1000 or 10000 and adds at most 3535); a zero entry means at
// least one byte is not alphanumeric and the single-byte path sorts
// out spaces, newlines and junk. The running value is reduced mod 97
// only once it passes 10^5, so before every pair step it is at most
// 10^5 and after at most 10^5*10^4+3535 < 2^30: always a small
// integer, never a double, and most pairs cost one table read, one
// multiply and one add for two characters. The head (two letters +
// two check digits) folds in at the end as a fixed six-digit number,
// exactly the brief's move-first-four-to-the-end rearrangement.
// Lines already known invalid are skipped straight to their newline.
// Answers go into one preallocated buffer written once at the end.

import { readFileSync, writeFileSync, readdirSync } from "node:fs";

// Single-byte table packed mult<<6 | value; 0 = not alphanumeric.
const tab = new Array(256).fill(0);
const codes = [];
for (let c = 48; c <= 57; c++) { tab[c] = (10 << 6) | (c - 48); codes.push(c); }
for (let c = 65; c <= 90; c++) { tab[c] = (100 << 6) | (c - 55); codes.push(c); }
for (let c = 97; c <= 122; c++) { tab[c] = (100 << 6) | (c - 87); codes.push(c); }

// Pair table over the 62 alphanumeric bytes only: 3844 fills, so the
// table build never scans the 61K pairs that stay zero.
const pair = new Array(65536).fill(0);
for (let x = 0; x < 62; x++) {
  const a = codes[x], ea = tab[a], ma = ea >> 6, va = ea & 63;
  for (let y = 0; y < 62; y++) {
    const b = codes[y], eb = tab[b], mb = eb >> 6;
    pair[a | (b << 8)] = ((ma * mb) << 12) | (va * mb + (eb & 63));
  }
}

const inputDir = process.env.MAKEFUN_INPUT_DIR || "/input";
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
const name = readdirSync(inputDir)[0];
const raw = readFileSync(inputDir + "/" + name);
const b = new Uint8Array(raw.buffer, raw.byteOffset, raw.length);
const n = b.length;
// Answers run 9 or 11 bytes per line against input lines averaging
// 17+ bytes even for junk, so 3n/4 covers nearly every mix (measured
// faster than n or the old 2n: less allocator and page-touch work)
// and the grow path covers empty-line floods.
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
  out[p++] = 88; out[p++] = 88; out[p++] = 32; out[p++] = 73;
  out[p++] = 78; out[p++] = 86; out[p++] = 65; out[p++] = 76;
  out[p++] = 73; out[p++] = 68; out[p++] = 10;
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
      const e = i + 1 < n ? pair[b[i] | (b[i + 1] << 8)] : 0;
      if (e !== 0) {
        len += 2;
        i += 2;
        if (len > 34) { valid = false; break; }
        rem = rem * (e >> 12) + (e & 4095);
        if (rem > 100000) rem %= 97;
        continue;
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
      if (rem > 100000) rem %= 97;
    }
    if (valid) {
      const head = cc0 * 10000 + cc1 * 100 - 555500 + d0 * 10 + d1;
      valid = len >= 15 && ((rem % 97) * 1000000 + head) % 97 === 1;
    }
  }
  if (!valid && (i === 0 || b[i - 1] !== 10)) {
    while (i < n && b[i] !== 10) i++;
    i++;
  }
  out[p++] = cc0;
  out[p++] = cc1;
  if (valid) {
    out[p++] = 32; out[p++] = 86; out[p++] = 65; out[p++] = 76;
    out[p++] = 73; out[p++] = 68; out[p++] = 10;
  } else {
    out[p++] = 32; out[p++] = 73; out[p++] = 78; out[p++] = 86;
    out[p++] = 65; out[p++] = 76; out[p++] = 73; out[p++] = 68;
    out[p++] = 10;
  }
}
writeFileSync(outputDir + "/" + name.slice(0, -2) + "out", outBuf.subarray(0, p));
