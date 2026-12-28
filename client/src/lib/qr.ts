/*
 * QR codes for short links, without a library: byte mode, error correction M, versions 1 to 6 (up to 106 bytes),
 * which covers every join link. Checked against another encoder and a real scanner when it was written; the
 * server tests keep a known-good code to compare with (server/test/units.test.ts).
 */

// Per version: error correction bytes per block, and the number of data bytes in each block
const VERSIONS: { ec: number; blocks: number[] }[] = [
  { ec: 10, blocks: [16] },
  { ec: 16, blocks: [28] },
  { ec: 26, blocks: [44] },
  { ec: 18, blocks: [32, 32] },
  { ec: 24, blocks: [43, 43] },
  { ec: 16, blocks: [27, 27, 27, 27] },
];

/** Multiplication in the field of 256 elements that the error correction works in */
function multiply(a: number, b: number) {
  let r = 0;
  for (let i = 7; i >= 0; i--) {
    r = (r << 1) ^ ((r >> 7) * 0x11d);
    if ((b >> i) & 1) r ^= a;
  }
  return r;
}

/** Reed-Solomon error correction bytes for one block */
function errorCorrection(data: number[], count: number) {
  const divisor = [...Array(count - 1).fill(0), 1] as number[];
  let root = 1;
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < count; j++) {
      divisor[j] = multiply(divisor[j], root);
      if (j + 1 < count) divisor[j] ^= divisor[j + 1];
    }
    root = multiply(root, 2);
  }
  const rest = Array(count).fill(0) as number[];
  for (const byte of data) {
    const factor = byte ^ rest.shift()!;
    rest.push(0);
    divisor.forEach((d, i) => (rest[i] ^= multiply(d, factor)));
  }
  return rest;
}

/** The data with its length, padding and error correction, in the order it is drawn */
function codewords(bytes: Uint8Array, { ec, blocks }: (typeof VERSIONS)[number]) {
  const capacity = blocks.reduce((a, b) => a + b, 0);
  const bits: number[] = [];
  const push = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >> i) & 1);
  };
  push(4, 4);
  push(bytes.length, 8);
  bytes.forEach((b) => push(b, 8));
  push(0, Math.min(4, capacity * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xec; data.length < capacity; pad ^= 0xec ^ 0x11) data.push(pad);

  let at = 0;
  const split = blocks.map((length) => data.slice(at, (at += length)));
  const corrections = split.map((block) => errorCorrection(block, ec));
  const interleave = (list: number[][]) => list[0].flatMap((_, i) => list.map((block) => block[i]));
  return [...interleave(split), ...interleave(corrections)];
}

const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

function draw(version: number, data: number[], mask: number) {
  const size = version * 4 + 17;
  const dark = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  // Squares that are part of the code's frame rather than its data
  const fixed = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const set = (x: number, y: number, on: boolean) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    dark[y][x] = on;
    fixed[y][x] = true;
  };

  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const ring = Math.max(Math.abs(dx), Math.abs(dy));
        set(cx + dx, cy + dy, ring !== 2 && ring !== 4);
      }
    }
  }
  if (version > 1) {
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) set(size - 7 + dx, size - 7 + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  }

  // Which mask and error correction level (M is 0) was used, twice, with its own error correction
  let rest = mask;
  for (let i = 0; i < 10; i++) rest = (rest << 1) ^ ((rest >> 9) * 0x537);
  const format = ((mask << 10) | rest) ^ 0x5412;
  const bit = (i: number) => ((format >> i) & 1) === 1;
  for (let i = 0; i <= 5; i++) set(8, i, bit(i));
  set(8, 7, bit(6));
  set(8, 8, bit(7));
  set(7, 8, bit(8));
  for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
  for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
  set(8, size - 8, true);

  // The data, zigzagging up and down in columns two wide from the bottom right
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let step = 0; step < size; step++) {
      const y = upward ? size - 1 - step : step;
      for (const x of [right, right - 1]) {
        if (fixed[y][x]) continue;
        const on = i < data.length * 8 && ((data[i >> 3] >> (7 - (i & 7))) & 1) === 1;
        dark[y][x] = on !== MASKS[mask](x, y);
        i++;
      }
    }
  }
  return dark;
}

/** How hard a pattern is to scan, by the standard's rules: long runs, blocks, finder look-alikes, uneven darkness */
function penalty(dark: boolean[][]) {
  const size = dark.length;
  let score = 0;
  const lines = [...dark, ...dark.map((_, x) => dark.map((row) => row[x]))].map((l) => l.map((d) => (d ? '1' : '0')).join(''));
  for (const line of lines) {
    for (const run of line.match(/0{5,}|1{5,}/g) ?? []) score += run.length - 2;
    for (let i = 0; i + 11 <= size; i++) {
      const part = line.slice(i, i + 11);
      if (part === '10111010000' || part === '00001011101') score += 40;
    }
  }
  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      if (dark[y][x] === dark[y][x + 1] && dark[y][x] === dark[y + 1][x] && dark[y][x] === dark[y + 1][x + 1]) score += 3;
    }
  }
  const share = dark.flat().filter(Boolean).length / (size * size);
  return score + Math.floor(Math.abs(share * 100 - 50) / 5) * 10;
}

/** The squares of a QR code, row by row (true is dark), without the empty border scanners need around it */
export function qrCode(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  const index = VERSIONS.findIndex((v) => bytes.length + 2 <= v.blocks.reduce((a, b) => a + b, 0));
  if (index < 0) throw new Error('Too long for this QR code');
  const data = codewords(bytes, VERSIONS[index]);
  return MASKS.map((_, mask) => draw(index + 1, data, mask)).reduce((best, next) => (penalty(next) < penalty(best) ? next : best));
}
