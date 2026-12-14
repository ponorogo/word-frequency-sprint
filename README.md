# Fastest Top-10 Word Frequency Sprint in Node

[![make.fun](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636.svg)](https://make.fun/c/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![rank](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/ponorogo/word-frequency-sprint/rank.svg)](https://make.fun/c/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![reward](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/ponorogo/word-frequency-sprint/reward.svg)](https://make.fun/c/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)

Finds the ten most frequent words of a text — highest count first, ties in
ascending lexicographic order — reading `/input/<id>.in` and writing
`/output/<id>.out`, one `word count` line per answer word.

## How it is fast

A single pass over the input `Buffer`, with no string allocated per word:

- **1–3 letters** are packed base-27 into an integer index of a direct
  counts array.
- **4–10 letters** are packed base-27 into two int32 halves (first 6
  letters, remaining up to 4), left-aligned with zero digits, and counted
  in a custom open-addressing table keyed by the exact packed pair. The
  packed value's numeric order is the words' lexicographic order, so
  tie-breaking never decodes a word.
- **Over 10 letters** go to a second open-addressing table keyed by a
  custom hash (seeded from the exact first 10 letters, then mixed over
  the remaining bytes) plus length, with a full byte comparison on every
  hash match — hash collisions can never merge two different words, and
  the word `constructor` is just another packed key.

After counting, a threshold pass finds the 10th-highest count and only
words at or above it enter the best-ten list, so ties at the 10th place
resolve exactly without sorting every distinct word.

## Running it

```sh
node main.ts            # reads /input/<id>.in, writes /output/<id>.out
node main.ts in.txt     # local fallback: file argument, answer to stdout
```

Node.js 22, standard library only, no dependencies.
