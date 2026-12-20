import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

// Bulk IBAN checksum validator.
//
// Per line: drop spaces, upper-case, require ^[A-Z]{2}[0-9]{2}[A-Z0-9]+$
// with total length 15..34, and the first four characters moved to the end
// (letters read as 10..35) must be 1 mod 97.
//
// Speed notes:
// - One pass over the raw input bytes; bytes >= 128 are simply not in the
//   tables, so non-ASCII letters fail the pattern like any punctuation.
// - VAL[b] is the numeric value of a byte (digit 0..9, letter 10..35) or -1.
//   MUL[b] is how far the running remainder shifts for that byte, already
//   reduced mod 97: a digit appends one decimal digit (x10), a letter
//   appends two (x100, and 100 mod 97 = 3), so rem = rem * MUL[b] + VAL[b]
//   stays congruent to the full expanded number mod 97.
// - The remainder is only reduced every four body characters. Starting
//   below 97, four steps peak under 970,000, so one small % 97 per chunk
//   replaces a division per character.
// - The four head characters are not fed through the body loop at all.
//   Their combined value h is built while scanning them, and because the
//   head belongs at the end of the rotated number, the final test is
//   (bodyRem * 27 + h) % 97 === 1, where 27 = 3*3*10*10 mod 97 is the
//   head's total shift (two letters, two digits).
// - Answers are written as raw bytes into a preallocated buffer that only
//   grows if empty lines make the output longer than the input.
// - A line that is already known invalid (bad leading letters, bad check
//   digits, junk byte, over-long) skips to its newline with Buffer.indexOf
//   instead of walking the rest byte by byte.

const VAL = new Int8Array(256).fill(-1);
const MUL = new Uint8Array(256);
const UP = new Uint8Array(256);
for (let b = 0; b < 256; b++) UP[b] = b;
for (let d = 0; d < 10; d++) {
  VAL[48 + d] = d;
  MUL[48 + d] = 10;
}
for (let l = 0; l < 26; l++) {
  VAL[65 + l] = 10 + l;
  MUL[65 + l] = 3;
  VAL[97 + l] = 10 + l;
  MUL[97 + l] = 3;
  UP[97 + l] = 65 + l;
}

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = readdirSync(inDir).find((f) => f.endsWith('.in'));
const buf = readFileSync(join(inDir, name));
const n = buf.length;

let cap = n + 64;
let out = Buffer.allocUnsafe(cap);
let op = 0;

function emit(c0, c1, valid) {
  out[op] = c0;
  out[op + 1] = c1;
  out[op + 2] = 32;
  if (valid) {
    out[op + 3] = 86; // V
    out[op + 4] = 65; // A
    out[op + 5] = 76; // L
    out[op + 6] = 73; // I
    out[op + 7] = 68; // D
    out[op + 8] = 10;
    op += 9;
  } else {
    out[op + 3] = 73; // I
    out[op + 4] = 78; // N
    out[op + 5] = 86; // V
    out[op + 6] = 65; // A
    out[op + 7] = 76; // L
    out[op + 8] = 73; // I
    out[op + 9] = 68; // D
    out[op + 10] = 10;
    op += 11;
  }
}

let i = 0;
line: while (i < n) {
  if (op + 11 > cap) {
    const bigger = Buffer.allocUnsafe(cap * 2 + 64);
    out.copy(bigger, 0, 0, op);
    out = bigger;
    cap = bigger.length;
  }

  // Head: two letters then two check digits, spaces anywhere between.
  let c0 = 88; // X until a real first letter is seen
  let c1 = 88;
  let h = 0;
  let head = 0;
  // Fast path: the common compact head LLDD with no spaces in between is
  // taken in one step; anything else uses the general loop below.
  if (i + 3 < n) {
    const hb0 = buf[i];
    const hb1 = buf[i + 1];
    const hb2 = buf[i + 2];
    const hb3 = buf[i + 3];
    const hv0 = VAL[hb0];
    const hv1 = VAL[hb1];
    const hv2 = VAL[hb2];
    const hv3 = VAL[hb3];
    if (
      hv0 >= 10 &&
      hv1 >= 10 &&
      hv2 >= 0 &&
      hv2 <= 9 &&
      hv3 >= 0 &&
      hv3 <= 9
    ) {
      c0 = UP[hb0];
      c1 = UP[hb1];
      h = ((hv0 * 3 + hv1) * 10 + hv2) * 10 + hv3;
      head = 4;
      i += 4;
    }
  }
  while (head < 4) {
    // Fewer than two leading letters means XX, whatever the first was.
    if (i >= n) {
      emit(head < 2 ? 88 : c0, head < 2 ? 88 : c1, false);
      break line;
    }
    const b = buf[i];
    if (b === 32) {
      i++;
      continue;
    }
    if (b === 10) {
      i++;
      emit(head < 2 ? 88 : c0, head < 2 ? 88 : c1, false);
      continue line;
    }
    const v = VAL[b];
    const ok = head < 2 ? v >= 10 : v >= 0 && v <= 9;
    if (!ok) {
      emit(head < 2 ? 88 : c0, head < 2 ? 88 : c1, false);
      const nl = buf.indexOf(10, i);
      i = nl < 0 ? n : nl + 1;
      continue line;
    }
    if (head === 0) c0 = UP[b];
    else if (head === 1) c1 = UP[b];
    h = h * MUL[b] + v;
    head++;
    i++;
  }

  // Body: alphanumeric bytes until the newline. count is the compact
  // length so far, head included; anything past 34 is invalid outright.
  let rem = 0;
  let chunk = 0;
  let count = 4;
  while (i < n) {
    // Fast path: four alphanumeric bytes in a row (compact lines, and the
    // groups-of-four layout between its spaces) fold into the remainder
    // with one % 97 and no per-byte branching. VAL is -1 for space,
    // newline and junk alike, so one OR tests all four bytes. The count
    // guard keeps the 34-character cap exact; longer tails and anything
    // with spaces inside fall through to the single-step loop below,
    // which also refills a partial chunk after a space.
    if (chunk === 0 && count <= 30 && i + 3 < n) {
      const b0 = buf[i];
      const b1 = buf[i + 1];
      const b2 = buf[i + 2];
      const b3 = buf[i + 3];
      const v0 = VAL[b0];
      const v1 = VAL[b1];
      const v2 = VAL[b2];
      const v3 = VAL[b3];
      if ((v0 | v1 | v2 | v3) >= 0) {
        rem =
          (((rem * MUL[b0] + v0) * MUL[b1] + v1) * MUL[b2] + v2) * MUL[b3] +
          v3;
        rem %= 97;
        count += 4;
        i += 4;
        continue;
      }
    }
    const b = buf[i++];
    if (b === 32) continue;
    if (b === 10) break;
    const v = VAL[b];
    if (v < 0 || count === 34) {
      emit(c0, c1, false);
      const nl = buf.indexOf(10, i);
      i = nl < 0 ? n : nl + 1;
      continue line;
    }
    count++;
    rem = rem * MUL[b] + v;
    if (++chunk === 4) {
      rem %= 97;
      chunk = 0;
    }
  }

  emit(c0, c1, count >= 15 && (rem * 27 + h) % 97 === 1);
}

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, name.slice(0, -3) + '.out'), out.subarray(0, op));
