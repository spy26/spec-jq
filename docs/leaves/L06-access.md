# L06-access — `.foo`, `."foo"`, `.[e]` and slices `.[a:b]`

## What was built

- `src/eval/access.js` (whole file, replaces the seed stub): the prefix
  `field` syntax, the postfix `field`, `[` and `dotstring` syntaxes, the
  `Index` and `Slice` nodes, and the shared `indexValue` and `sliceValue`
  exports.
- `test/L06-access.test.js`: the public examples plus oracle cases for this
  leaf — every index type pair and its jq 1.8.2 error message, float
  truncation, array-indexes, slices on arrays and strings (counted in code
  points), slice bounds, object-key slices with missing start or end, and
  the optional forms.
- This file: notes only.

## Semantics

- An object with a string key yields that key's value, or null when the key
  is absent. Null indexed with a string, number or object key yields null.
- An array with a number key truncates the key toward zero, wraps a
  negative key once from the end, yields null for NaN and for out-of-range
  keys.
- Any other value/key pair raises `Cannot index <type> with <type>
  (<key>)` — the jq 1.8.2 wording, with the key in parentheses.
- An array key on an array yields the start positions where the whole
  sub-array matches, overlaps included.
- An object key `{start, end}` on an array or a string is a slice; a
  missing `start` or `end` raises `Array/string slice indices must be
  integers` (missing is not null — null means the open end).
- A slice `.[a:b]` yields null on null; on an array or a string it cuts by
  the parse_slice bounds: null or NaN is the open end, a negative bound
  wraps once then clamps to zero, the start truncates toward zero, the end
  truncates then rounds up by one when a fraction is left and the end is
  still short of the length, and an end short of the start becomes the
  start. Strings slice by code point, not by UTF-16 unit.
- A slice on an object, number or boolean raises the index error quoting
  the object `{end, start}` (keys in jq dump order).
- Keys and bounds are evaluated on the original input before the term;
  outputs come key-outermost, term-innermost. For a slice the start bound
  is outermost, the end bound next, the term innermost.
- The optional forms (`.foo?`, `.[e]?`, `.[a:b]?`) swallow only the error
  of that access itself; an error from the term before it, or from a key or
  bound, still rises.
- Path mode is not part of this leaf (it belongs to L26-paths): no path
  registration lives here.

## How to check

From the repository root, with Node 22 or later:

```sh
node tools/run.mjs --cases examples --out /tmp/spec-jq-result.json
```

then compare every case's record against the canonical expectation with the
script in the README ("Checking on your own machine"). The leaf's own
public cases are `L06-access.ex1`–`ex7` in `examples/L06-access.json`.

Lint the files the leaf sends:

```sh
(cd tools/gate && npm ci)
tools/gate/node_modules/.bin/eslint -c tools/gate/eslint.config.mjs --max-warnings 0 src/eval/access.js test/L06-access.test.js
```

Run the leaf's tests:

```sh
node --test test/L06-access.test.js
```
