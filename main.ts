// Fastest Top-10 Word Frequency Sprint in Node.
//
// One pass over the input Buffer, no string allocation per word:
//  - Words of 1-3 letters are packed base-27 into an integer index of a
//    direct counts array (27^3 slots).
//  - Words of 4-10 letters are packed base-27 (first 6 letters, then the
//    remaining up to 4) into one exact Float64 key (k1 * 2^20 + k2; the
//    power-of-two split makes unpacking a multiplication, not a division),
//    counted in a custom open-addressing table allocated lazily, so an
//    all-short-words input never pays for it. Base-27 digits are 1-26, so
//    each half's value range encodes its length: the unaligned pair is
//    already unique, and the left-aligned form (whose numeric order is
//    lexicographic order) is only derived once per candidate word in the
//    finish pass. The scan of the first 10 letters is unrolled by hand.
//  - Words over 10 letters go to a second open-addressing table (allocated
//    lazily) keyed by a custom hash seeded from the exact first 10
//    letters, then mixed over the remaining bytes. The stored first-10
//    packed halves plus a byte comparison of the suffix make hash
//    collisions unable to merge distinct words.
//
// After counting, a threshold pass finds the 10th-highest count and only
// words at or above it are inserted into the best-ten list (count desc,
// then word asc), which keeps tie handling at the 10th place exact
// without sorting every distinct word.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const POW27 = [1, 27, 729, 19683, 531441, 14348907, 387420489, 10460353203, 282429536481, 7625597484987];

// Decode a left-aligned base-27 packed key (10 digit positions) to a word.
function decode(key) {
  let word = '';
  let div = 7625597484987; // 27^9
  while (div >= 1) {
    const d = Math.floor(key / div);
    if (d === 0) break;
    word += String.fromCharCode(96 + d);
    key -= d * div;
    div /= 27;
  }
  return word;
}

function solve(buf) {
  const n = buf.length;
  const src = new Uint8Array(buf.buffer, buf.byteOffset, n);

  // 1-3 letters: direct array.
  const arr = new Uint32Array(19683);
  const presentShort = [];

  // 4-10 letters: open-addressing table on the exact packed key.
  let size = 16384;
  while (size < n / 10 && size < 131072) size <<= 1;
  let mask = size - 1;
  let keys = new Float64Array(0); // allocated on first 4-10 letter word
  let cnts = new Int32Array(0);
  let present = new Int32Array(0);
  let presentN = 0;

  // Over 10 letters: open-addressing table, allocated on first use.
  let lsize = 0;
  let lmask = 0;
  let lstarts = null;
  let llens = null;
  let lhash = null;
  let lk1 = null;
  let lk2 = null;
  let lcnts = null;
  let lpresent = new Int32Array(0);
  let lpresentN = 0;

  let i = 0;
  while (i < n) {
    let b = src[i];
    if (b < 97 || b > 122) { i++; continue; }
    const start = i;
    let k1 = src[i] - 96; // first up-to-6 letters, base-27 digits 1-26
    let k2 = 0; // letters 7-10
    let len = 1;
    let hsh = 0;
    b = src[i + 1];
    if (b >= 97 && b <= 122) {
      k1 = k1 * 27 + (b - 96); len = 2;
      b = src[i + 2];
      if (b >= 97 && b <= 122) {
        k1 = k1 * 27 + (b - 96); len = 3;
        b = src[i + 3];
        if (b >= 97 && b <= 122) {
          k1 = k1 * 27 + (b - 96); len = 4;
          b = src[i + 4];
          if (b >= 97 && b <= 122) {
            k1 = k1 * 27 + (b - 96); len = 5;
            b = src[i + 5];
            if (b >= 97 && b <= 122) {
              k1 = k1 * 27 + (b - 96); len = 6;
              b = src[i + 6];
              if (b >= 97 && b <= 122) {
                k2 = b - 96; len = 7;
                b = src[i + 7];
                if (b >= 97 && b <= 122) {
                  k2 = k2 * 27 + (b - 96); len = 8;
                  b = src[i + 8];
                  if (b >= 97 && b <= 122) {
                    k2 = k2 * 27 + (b - 96); len = 9;
                    b = src[i + 9];
                    if (b >= 97 && b <= 122) {
                      k2 = k2 * 27 + (b - 96); len = 10;
                      b = src[i + 10];
                      if (b >= 97 && b <= 122) {
                        hsh = Math.imul(k1 ^ k2, 16777619);
                        i += 10;
                        for (;;) {
                          b = src[i];
                          if (!(b >= 97 && b <= 122)) break;
                          hsh = Math.imul(hsh ^ b, 16777619); i++;
                          b = src[i];
                          if (!(b >= 97 && b <= 122)) break;
                          hsh = Math.imul(hsh ^ b, 16777619); i++;
                          b = src[i];
                          if (!(b >= 97 && b <= 122)) break;
                          hsh = Math.imul(hsh ^ b, 16777619); i++;
                          b = src[i];
                          if (!(b >= 97 && b <= 122)) break;
                          hsh = Math.imul(hsh ^ b, 16777619); i++;
                        }
                        len = i - start;
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
    if (len <= 10) i = start + len;

    if (len <= 3) {
      if (arr[k1] === 0) presentShort.push(k1);
      arr[k1]++;
    } else if (len <= 10) {
      if (keys.length === 0) { keys = new Float64Array(size); cnts = new Int32Array(size); present = new Int32Array(size); }
      const key = k1 * 1048576 + k2;
      const slotHash = Math.imul(k1 ^ k2, 2654435761);
      let h = slotHash & mask;
      for (;;) {
        const ek = keys[h];
        if (ek === key) { cnts[h]++; break; }
        if (ek === 0) {
          if (presentN > size * 0.7) {
            const nsize = size << 1;
            const nmask = nsize - 1;
            const nk = new Float64Array(nsize);
            const nc = new Int32Array(nsize);
            const np = new Int32Array(nsize);
            let npN = 0;
            for (let pi = 0; pi < presentN; pi++) {
              const oh = present[pi];
              const okey = keys[oh];
              const ok1 = Math.floor(okey * 9.5367431640625e-7);
              const ok2 = okey - ok1 * 1048576;
              let nh = Math.imul(ok1 ^ ok2, 2654435761) & nmask;
              while (nk[nh] !== 0) nh = (nh + 1) & nmask;
              nk[nh] = okey; nc[nh] = cnts[oh];
              np[npN++] = nh;
            }
            size = nsize; mask = nmask;
            keys = nk; cnts = nc; present = np; presentN = npN;
            h = slotHash & mask;
            continue;
          }
          keys[h] = key; cnts[h] = 1;
          present[presentN++] = h;
          break;
        }
        h = (h + 1) & mask;
      }
    } else {
      if (lsize === 0) {
        lsize = 4096; lmask = lsize - 1;
        lstarts = new Int32Array(lsize);
        llens = new Int32Array(lsize);
        lhash = new Int32Array(lsize);
        lk1 = new Int32Array(lsize);
        lk2 = new Int32Array(lsize);
        lcnts = new Int32Array(lsize);
        lpresent = new Int32Array(lsize);
      }
      hsh = Math.imul(hsh ^ len, 2654435761);
      let h = (hsh ^ (hsh >>> 16)) & lmask;
      for (;;) {
        if (lcnts[h] === 0) {
          if (lpresentN > lsize * 0.7) {
            const nsize = lsize << 1;
            const nmask = nsize - 1;
            const ns = new Int32Array(nsize);
            const nl = new Int32Array(nsize);
            const nh2 = new Int32Array(nsize);
            const nk1 = new Int32Array(nsize);
            const nk2 = new Int32Array(nsize);
            const nc = new Int32Array(nsize);
            const np = new Int32Array(nsize);
            let npN = 0;
            for (let pi = 0; pi < lpresentN; pi++) {
              const oh = lpresent[pi];
              let nh = (lhash[oh] ^ (lhash[oh] >>> 16)) & nmask;
              while (nc[nh] !== 0) nh = (nh + 1) & nmask;
              ns[nh] = lstarts[oh]; nl[nh] = llens[oh];
              nh2[nh] = lhash[oh]; nk1[nh] = lk1[oh]; nk2[nh] = lk2[oh];
              nc[nh] = lcnts[oh];
              np[npN++] = nh;
            }
            lsize = nsize; lmask = nmask;
            lstarts = ns; llens = nl; lhash = nh2;
            lk1 = nk1; lk2 = nk2; lcnts = nc; lpresent = np; lpresentN = npN;
            h = (hsh ^ (hsh >>> 16)) & lmask;
            continue;
          }
          lstarts[h] = start; llens[h] = len; lhash[h] = hsh;
          lk1[h] = k1; lk2[h] = k2; lcnts[h] = 1;
          lpresent[lpresentN++] = h;
          break;
        }
        if (lhash[h] === hsh && llens[h] === len && lk1[h] === k1 && lk2[h] === k2) {
          const st = lstarts[h];
          let eq = true;
          let j = 10;
          for (; j + 3 < len; j += 4) {
            if (src[st + j] !== src[start + j] ||
                src[st + j + 1] !== src[start + j + 1] ||
                src[st + j + 2] !== src[start + j + 2] ||
                src[st + j + 3] !== src[start + j + 3]) { eq = false; break; }
          }
          if (eq) {
            for (; j < len; j++) {
              if (src[st + j] !== src[start + j]) { eq = false; break; }
            }
          }
          if (eq) { lcnts[h]++; break; }
        }
        h = (h + 1) & lmask;
      }
    }
  }

  // Threshold: the 10th-highest count (0 when fewer than 10 distinct).
  const top = new Int32Array(10);
  let topN = 0;
  const feed = (c) => {
    let j = topN < 10 ? topN++ : 9;
    while (j > 0 && top[j - 1] < c) { top[j] = top[j - 1]; j--; }
    top[j] = c;
  };
  for (const k of presentShort) { const c = arr[k]; if (topN < 10 || c > top[9]) feed(c); }
  for (let pi = 0; pi < presentN; pi++) { const c = cnts[present[pi]]; if (topN < 10 || c > top[9]) feed(c); }
  for (let pi = 0; pi < lpresentN; pi++) { const c = lcnts[lpresent[pi]]; if (topN < 10 || c > top[9]) feed(c); }
  const threshold = topN < 10 ? 0 : top[9];

  // Best ten among words at or above the threshold. Every candidate is
  // keyed by its left-aligned first-10-letters packed value, whose numeric
  // order is lexicographic order; equal keys mean a 10-letter word that
  // prefixes a long word, or two long words sharing a 10-letter prefix,
  // resolved by comparing the suffix bytes.
  const bk = new Float64Array(10); // left-aligned packed key
  const bc = new Int32Array(10); // count
  const bl = new Int32Array(10); // word length (10 placeholder when <= 10)
  const bst = new Int32Array(10); // start offset for long words, else -1
  let bN = 0;
  // Is candidate (key,len,start) lexicographically before entry j?
  const before = (key, len, start, j) => {
    if (key !== bk[j]) return key < bk[j];
    // Equal first-10 keys: a numeric (<=10) word here is exactly the
    // 10-letter prefix of the long word, so it sorts first.
    if (start < 0) return bst[j] >= 0;
    if (bst[j] < 0) return false;
    const st = bst[j];
    const lim = len < bl[j] ? len : bl[j];
    for (let t = 10; t < lim; t++) {
      const d = src[start + t] - src[st + t];
      if (d !== 0) return d < 0;
    }
    return len < bl[j];
  };
  const consider = (key, len, start, c) => {
    if (bN === 10) {
      if (c < bc[9]) return;
      if (c === bc[9] && !before(key, len, start, 9)) return;
    }
    let j = bN < 10 ? bN : 9;
    while (j > 0 && c > bc[j - 1]) j--;
    while (j > 0 && c === bc[j - 1] && before(key, len, start, j - 1)) j--;
    const last = bN < 10 ? bN++ : 9;
    for (let t = last; t > j; t--) {
      bk[t] = bk[t - 1]; bc[t] = bc[t - 1]; bl[t] = bl[t - 1]; bst[t] = bst[t - 1];
    }
    bk[j] = key; bc[j] = c; bl[j] = len; bst[j] = start;
  };

  for (const k of presentShort) {
    const c = arr[k];
    if (c >= threshold) {
      const len = k < 27 ? 1 : k < 729 ? 2 : 3;
      consider(k * POW27[10 - len], 10, -1, c);
    }
  }
  for (let pi = 0; pi < presentN; pi++) {
    const h = present[pi];
    const c = cnts[h];
    if (c >= threshold) {
      const key = keys[h];
      const k1 = Math.floor(key * 9.5367431640625e-7);
      const k2 = key - k1 * 1048576;
      let aligned;
      if (k2 === 0) {
        const len = k1 < 551881 ? 4 : k1 < 14900865 ? 5 : 6;
        aligned = k1 * POW27[6 - len] * 531441;
      } else {
        const l2 = k2 < 27 ? 1 : k2 < 757 ? 2 : k2 < 20440 ? 3 : 4;
        aligned = k1 * 531441 + k2 * POW27[4 - l2];
      }
      consider(aligned, 10, -1, c);
    }
  }
  for (let pi = 0; pi < lpresentN; pi++) {
    const h = lpresent[pi];
    const c = lcnts[h];
    if (c >= threshold) {
      consider(lk1[h] * 531441 + lk2[h], llens[h], lstarts[h], c);
    }
  }

  let out = '';
  for (let j = 0; j < bN; j++) {
    out += (bst[j] < 0 ? decode(bk[j]) : buf.toString('latin1', bst[j], bst[j] + bl[j])) + ' ' + bc[j] + '\n';
  }
  return out;
}

const inputDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

let inputPath = null;
let outputPath = null;
try {
  const names = readdirSync(inputDir).filter((name) => name.endsWith('.in')).sort();
  if (names.length > 0) {
    inputPath = join(inputDir, names[0]);
    outputPath = join(outputDir, names[0].slice(0, -3) + '.out');
  }
} catch {
  // No input directory mounted: fall through to the argv fallback below.
}
if (inputPath === null && process.argv[2]) {
  inputPath = process.argv[2];
  outputPath = process.argv[3] || null;
}

const answer = solve(readFileSync(inputPath));
if (outputPath === null) {
  process.stdout.write(answer);
} else {
  try {
    writeFileSync(outputPath, answer);
  } catch {
    mkdirSync(outputDir, { recursive: true });
    writeFileSync(outputPath, answer);
  }
}
