# iban-mod97-validator-entry

[![make.fun · u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)
[![rank](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/wingxxh11/iban-mod97-validator-entry/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)
[![reward](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/wingxxh11/iban-mod97-validator-entry/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)

Bulk IBAN checksum validator in Node: one pass over the raw input
bytes, a per-byte multiplier/value table for the mod-97 body
reduction with the division deferred, the first four characters
folded in as a six-digit head, known-invalid lines skipped straight
to their newline, and answers written from one preallocated buffer.

## Run it

```sh
node main.ts
```

Reads the single `<id>.in` file in `$MAKEFUN_INPUT_DIR` (default
`/input`) and writes `<id>.out` in `$MAKEFUN_OUTPUT_DIR` (default
`/output`): `<CC> VALID` or `<CC> INVALID` per line, `XX INVALID`
when the first two non-space characters are not both ASCII letters.
