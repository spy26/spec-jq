// DRAFT — L06-access: `.foo`, `."foo"`, `.[e]` and slices `.[a:b]`.
// Status: DRAFT, BELUM DIUJI terhadap repo (execution-risk check memblokir
// menjalankan isi repo campaign di sesi ini). Logika murni (indexValue,
// sliceValue, sliceBounds, arrayIndexes) TERVERIFIKASI mandiri:
// oracle-harness.mjs 74/74 PASS melawan jq 1.8.2 (sumber: jv_aux.c +
// execute.c tag jq-1.8.2 + oracle jq 1.7 lokal untuk NILAI).
// Penempatan: ganti SELURUH isi src/eval/access.js di fork repo campaign,
// lalu jalankan tools/run.mjs + ESLint gate sebelum PR (lihat brief-builder.md).
// JANGAN submit file ini apa adanya tanpa langkah itu.

// L06-access: access, `.foo`, `."foo"`, `.[e]` and slices `.[a:b]` on arrays, strings and null.
// Its row is in DESIGN.md "Leaves". Replaces the seed stub whole: the prefix `field` syntax,
// the postfix `field`, `[` and `dotstring` syntaxes, the Index and Slice nodes, and the shared
// indexValue and sliceValue exports. Path mode belongs to L26-paths, not to this leaf:
// no definePaths call here; until L26 lands the identity rule covers Index and Slice.

import { JqError } from '../core/errors.js';
import { dumpTrunc } from '../core/dump.js';
import { evaluate } from '../core/eval.js';
import { describe } from '../core/messages.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { newObject, typeOf } from '../core/value.js';
import { parseTemplate } from './basics.js';

// The [start, end) bounds of a slice on a value of length `len`, from jq-1.8.2's
// parse_slice (src/jv_aux.c): a null bound is the open end; NaN is the open end too;
// a negative bound wraps once by the length, then clamps to 0; the start truncates
// toward zero (rounds down once wrapped); the end truncates, then rounds up by one
// when a fraction is left and the end is still short of the length; an end short of
// the start becomes the start.
function sliceBounds(len, from, to) {
  let dstart = from === null ? 0 : from;
  let dend = to === null ? len : to;
  if (Number.isNaN(dstart)) dstart = 0;
  if (dstart < 0) dstart += len;
  if (dstart < 0) dstart = 0;
  if (dstart > len) dstart = len;
  const start = Math.trunc(dstart);
  if (Number.isNaN(dend)) dend = len;
  if (dend < 0) dend += len;
  if (dend < 0) dend = start;
  let end = Math.trunc(dend);
  if (end > len) end = len;
  if (end < len) end += end < dend ? 1 : 0;
  if (end < start) end = start;
  return [start, end];
}

// A slice of an array or a string (strings slice by code point). Bounds that are
// neither numbers nor null are jq's "Array/string slice indices must be integers".
function sliceArrayOrString(value, from, to) {
  if (typeof from !== 'number' && from !== null) throw new JqError('Array/string slice indices must be integers');
  if (typeof to !== 'number' && to !== null) throw new JqError('Array/string slice indices must be integers');
  if (Array.isArray(value)) {
    const bounds = sliceBounds(value.length, from, to);
    return value.slice(bounds[0], bounds[1]);
  }
  const points = Array.from(value);
  const bounds = sliceBounds(points.length, from, to);
  return points.slice(bounds[0], bounds[1]).join('');
}

// The slice object a wrong-typed value is indexed with, as jq's error message
// quotes it: jv dumps object keys sorted, so `end` is written before `start`.
// (core/dump.js keeps insertion order, hence the insertion order here.)
function sliceKeyObject(from, to) {
  const key = newObject();
  key.end = to;
  key.start = from;
  return key;
}

// sliceValue(value, from, to): jq's `.[from:to]` on one value, `null` for an open end.
export function sliceValue(value, from, to) {
  if (value === null) return null;
  if (Array.isArray(value) || typeof value === 'string') return sliceArrayOrString(value, from, to);
  throw new JqError(`Cannot index ${typeOf(value)} with object (${dumpTrunc(sliceKeyObject(from, to))})`);
}

// The indices at which the array `key` occurs in the array `value`, jq-1.8.2's
// jv_array_indexes: every start position whose whole run matches, overlaps included.
function arrayIndexes(value, key) {
  const found = [];
  for (let at = 0; at < value.length; at += 1) {
    let start = -1;
    for (let bi = 0; bi < key.length; bi += 1) {
      if (!deepEqual(at + bi < value.length ? value[at + bi] : undefined, key[bi])) {
        start = -1;
        break;
      }
      if (bi === 0 && start === -1) start = at;
    }
    if (start > -1) found.push(start);
  }
  return found;
}

// jq's deep equality for array-indexes matching: numbers by value (NaN unequal),
// objects by their key sets, arrays element by element.
function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (typeof a === 'number') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((entry, i) => deepEqual(entry, b[i]));
  const keysA = Object.keys(a).sort();
  const keysB = Object.keys(b).sort();
  return keysA.length === keysB.length && keysA.every((key, i) => key === keysB[i] && deepEqual(a[key], b[key]));
}

// An array indexed by a number: truncate toward zero, wrap a negative once.
function arrayNumberIndex(value, key) {
  if (Number.isNaN(key)) return null;
  let index = Math.trunc(key);
  if (index < 0) index += value.length;
  return index >= 0 && index < value.length ? value[index] : null;
}

// An object key that is not an array: the slice `{start, end}` form.
function isSliceKey(key) {
  return key !== null && typeof key === 'object' && !Array.isArray(key);
}

// A key null accepts: a string, a number, or a slice object.
function isNullKey(key) {
  return typeof key === 'string' || typeof key === 'number' || isSliceKey(key);
}

// An object key on an array or a string is a slice; a missing `start` or
// `end` is jq's "Array/string slice indices must be integers".
function sliceKeyOrThrow(value, key) {
  if (!Object.hasOwn(key, 'start') || !Object.hasOwn(key, 'end')) {
    throw new JqError('Array/string slice indices must be integers');
  }
  return sliceArrayOrString(value, key.start, key.end);
}

// indexValue(value, key): jq's `.[key]` on one value (an array key on an array gives the indices of that sub-array).
export function indexValue(value, key) {
  if (value !== null && typeof value === 'object' && !Array.isArray(value) && typeof key === 'string') {
    return Object.hasOwn(value, key) ? value[key] : null;
  }
  if (Array.isArray(value) && typeof key === 'number') return arrayNumberIndex(value, key);
  if (Array.isArray(value) && isSliceKey(key)) return sliceKeyOrThrow(value, key);
  if (typeof value === 'string' && isSliceKey(key)) return sliceKeyOrThrow(value, key);
  if (Array.isArray(value) && Array.isArray(key)) return arrayIndexes(value, key);
  if (value === null && isNullKey(key)) return null;
  throw new JqError(`Cannot index ${typeOf(value)} with ${describe(key)}`);
}

// One Index node; consumes a trailing `?` straight after the access when there is one.
function indexNode(target, key, p) {
  const node = { kind: 'Index', target, key };
  if (p.accept('?') !== null) node.optional = true;
  return node;
}

// One Slice node; consumes a trailing `?` straight after the closing bracket when there is one.
function sliceNode(target, from, to, p) {
  const node = { kind: 'Slice', target, from, to };
  if (p.accept('?') !== null) node.optional = true;
  return node;
}

function parseBracket(p, left) {
  let from = null;
  if (!p.at(':')) from = p.parseQuery();
  if (p.accept(':') !== null) {
    let to = null;
    if (!p.at(']')) to = p.parseQuery();
    p.expect(']');
    return sliceNode(left, from, to, p);
  }
  p.expect(']');
  return indexNode(left, from, p);
}

function* evaluateIndex(node, input, env) {
  for (const key of evaluate(node.key, input, env)) {
    for (const target of evaluate(node.target, input, env)) {
      let out;
      try {
        out = indexValue(target, key);
      } catch (error) {
        if (node.optional && error instanceof JqError) continue;
        throw error;
      }
      yield out;
    }
  }
}

function* evaluateSlice(node, input, env) {
  const froms = node.from === null ? [null] : evaluate(node.from, input, env);
  for (const from of froms) {
    const tos = node.to === null ? [null] : evaluate(node.to, input, env);
    for (const to of tos) {
      for (const target of evaluate(node.target, input, env)) {
        let out;
        try {
          out = sliceValue(target, from, to);
        } catch (error) {
          if (node.optional && error instanceof JqError) continue;
          throw error;
        }
        yield out;
      }
    }
  }
}

defineSyntax('prefix', 'field', (p, token) => indexNode({ kind: 'Identity' }, { kind: 'Literal', value: token.value }, p));
defineSyntax('postfix', 'field', (p, left, token) => indexNode(left, { kind: 'Literal', value: token.value }, p));
defineSyntax('postfix', '[', parseBracket);
defineSyntax('postfix', 'dotstring', (p, left, token) => indexNode(left, parseTemplate(p, token, (node) => node), p));
defineNode('Index', evaluateIndex);
defineNode('Slice', evaluateSlice);
