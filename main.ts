// Fastest Bulk IBAN Checksum Validator in Node.
//
// One pass over the raw input bytes, no strings per line. The head
// (two letters + two check digits) takes a fast path when it arrives
// compact; otherwise spaces are skipped and short or XX lines are
// sorted out. The body (chars 5..end) is reduced mod 97 through a
// per-byte table packing multiplier<<6 | value (a digit contributes
// one decimal digit, a letter two: A=10 .. Z=35), with the division
// deferred until the running value passes 10^7 so most characters
// cost one table read, one multiply and one add. The first four
// characters fold in at the end as a fixed six-digit head, which is
// exactly the brief's move-first-four-to-the-end rearrangement. A
// line already known invalid (bad leading letters, a letter in the
// check digits, a non-alphanumeric in the body, length past 34) is
// skipped straight to its newline. Answers go into one preallocated
// buffer written once at the end.

import { readFileSync, writeFileSync, readdirSync } from "node:fs";

// Per-byte body table packed mult<<6 | value; 0 = not alphanumeric.
const tab = new Array(256).fill(0);
for (let c = 48; c <= 57; c++) tab[c] = (10 << 6) | (c - 48);
for (let c = 65; c <= 90; c++) tab[c] = (100 << 6) | (c - 55);
for (let c = 97; c <= 122; c++) tab[c] = (100 << 6) | (c - 87);

const inputDir = process.env.MAKEFUN_INPUT_DIR || "/input";
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
const name = readdirSync(inputDir)[0];
const raw = readFileSync(inputDir + "/" + name);
const b = new Uint8Array(raw.buffer, raw.byteOffset, raw.length);
const n = b.length;
let outBuf = Buffer.allocUnsafe(n * 2 + 64);
let out = new Uint8Array(outBuf.buffer, outBuf.byteOffset, outBuf.length);
let p = 0;

function grow() {
  const bigger = Buffer.allocUnsafe(out.length * 2 + 64);
  bigger.set(out.subarray(0, p));
  outBuf = bigger;
  out = new Uint8Array(bigger.buffer, bigger.byteOffset, bigger.length);
}
// Write "XX INVALID\n" unrolled: junk-heavy tests take this path for
// two lines in five, so it should not pay a loop or a template copy.
function writeXX() {
  out[p++] = 88; out[p++] = 88; out[p++] = 32; out[p++] = 73;
  out[p++] = 78; out[p++] = 86; out[p++] = 65; out[p++] = 76;
  out[p++] = 73; out[p++] = 68; out[p++] = 10;
}

let i = 0;
while (i < n) {
  if (p + 11 > out.length) grow();
  // Fast head: two letters then two check digits, no spaces (the
  // common layout). Anything else takes the slow path below, which
  // skips spaces and sorts out XX lines and short lines.
  let c = 0;
  let cc0 = b[i] & 223;
  let cc1 = b[i + 1] & 223;
  let d0 = b[i + 2] - 48;
  let d1 = b[i + 3] - 48;
  if (i + 3 < n && ((cc0 - 65) >>> 0) < 26 && ((cc1 - 65) >>> 0) < 26 &&
      (d0 >>> 0) < 10 && (d1 >>> 0) < 10) {
    i += 4;
  } else {
    // Leading letters, skipping spaces.
    c = b[i];
    while (c === 32) c = b[++i];
    if (c === 10 || i >= n) { // empty / spaces-only line
      writeXX();
      i++;
      continue;
    }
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
    // Check digits. A newline or EOF here ends the line: never consume
    // past it, or the next line's first character would be eaten.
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
    // Body: alphanumeric only, length 15..34 in total.
    while (i < n) {
      c = b[i];
      if (c === 10) { i++; break; }
      i++;
      if (c === 32) continue;
      len++;
      if (len > 34) { valid = false; break; }
      const e = tab[c];
      if (e === 0) { valid = false; break; }
      rem = rem * (e >> 6) + (e & 63);
      if (rem > 10000000) rem %= 97;
    }
    if (valid) {
      // Six-digit head: (cc0-55)*10000 + (cc1-55)*100 + check digits,
      // with the constant folded: cc0*10000 + cc1*100 - 555500.
      const head = cc0 * 10000 + cc1 * 100 - 555500 + d0 * 10 + d1;
      valid = len >= 15 && (rem * 1000000 + head) % 97 === 1;
    }
  }
  if (!valid && i <= n) {
    // Skip the rest of a line already known invalid, but only when we
    // stopped mid-line: a clean body end (bad length or checksum)
    // already consumed the newline, and skipping then would eat the
    // next line.
    if (i === 0 || b[i - 1] !== 10) {
      while (i < n && b[i] !== 10) i++;
      i++;
    }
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
