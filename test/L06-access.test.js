// L06-access: access, `.foo`, `."foo"`, `.[e]` and slices `.[a:b]` on arrays, strings and null.
// Cases mirror the public examples in examples/L06-access.json and the oracle
// cases for this leaf (jq 1.8.2 behaviour, including the parenthesised error
// wording). Outputs are compared as JSON text so object prototypes do not matter.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jq, JqError } from '../src/index.js';
import { indexValue, sliceValue } from '../src/eval/access.js';

function outputs(filter, input) {
  return [...jq(filter, input)];
}

function errorValue(filter, input) {
  try {
    outputs(filter, input);
  } catch (error) {
    if (error instanceof JqError) return error.value;
    throw error;
  }
  return null;
}

function same(actual, expected) {
  assert.equal(JSON.stringify(actual), JSON.stringify(expected));
}

test('public examples: field access', () => {
  same(outputs('.foo', { foo: 42, bar: 43 }), [42]);
  same(outputs('.foo | .bar', { foo: { bar: 42 }, bar: 'badvalue' }), [42]);
  same(outputs('.foo.bar', { foo: { bar: 42 }, bar: 'badvalue' }), [42]);
  same(outputs('.foo_bar', { foo_bar: 2 }), [2]);
  same(outputs('.["foo"].bar', { foo: { bar: 42 }, bar: 'badvalue' }), [42]);
  same(outputs('."foo"."bar"', { foo: { bar: 20 } }), [20]);
  same(outputs('.foo[.baz]', { foo: { bar: 4 }, baz: 'bar' }), [4]);
});

test('object key present and missing, null input', () => {
  same(outputs('.foo', { foo: 1 }), [1]);
  same(outputs('.missing', { a: 1 }), [null]);
  same(outputs('.foo', null), [null]);
  same(outputs('.[0]', null), [null]);
});

test('array index: int, float truncation, out of range', () => {
  // Negative literals need L09-additive (not landed) — they are covered
  // through indexValue below instead of through a filter.
  same(outputs('.[1]', [10, 20, 30]), [20]);
  same(outputs('.[1.5]', [10, 20, 30]), [20]);
  same(outputs('.[0.5]', [10, 20, 30]), [10]);
  same(outputs('.[5]', [1, 2]), [null]);
});

test('array index via indexValue: negative, float truncation, NaN', () => {
  same(indexValue([10, 20, 30], -1), 30);
  same(indexValue([10, 20, 30], -1.5), 30);
  same(indexValue([10, 20, 30], -0.5), 10);
  same(indexValue([10, 20, 30], -2.9), 20);
  same(indexValue([10, 20, 30], 2.9), 30);
  same(indexValue([1, 2], -3), null);
  same(indexValue([10, 20], NaN), null);
  same(indexValue([10, 20], 1e2), null);
});

test('wrong type pairs raise the jq 1.8.2 error', () => {
  // Boolean, null and array literals need L12-call / L08-collections
  // (not landed) — those pairs are covered through indexValue below.
  assert.equal(errorValue('.["a"]', 1), 'Cannot index number with string ("a")');
  assert.equal(errorValue('.[0]', 'abc'), 'Cannot index string with number (0)');
  assert.equal(errorValue('.["a"]', [1, 2]), 'Cannot index array with string ("a")');
  assert.equal(errorValue('.[0]', { a: 1 }), 'Cannot index object with number (0)');
  assert.equal(errorValue('.["foo"]', true), 'Cannot index boolean with string ("foo")');
  assert.equal(errorValue('.[0]', true), 'Cannot index boolean with number (0)');
});

test('wrong type pairs via indexValue: bool, null and array keys', () => {
  assert.throws(() => indexValue([1, 2], true), (e) => e.value === 'Cannot index array with boolean (true)');
  assert.throws(() => indexValue({ a: 1 }, null), (e) => e.value === 'Cannot index object with null (null)');
  assert.throws(() => indexValue('abc', [1]), (e) => e.value === 'Cannot index string with array ([1])');
  assert.throws(() => indexValue({ a: 1 }, []), (e) => e.value === 'Cannot index object with array ([])');
  assert.throws(() => indexValue(null, []), (e) => e.value === 'Cannot index null with array ([])');
  assert.throws(() => indexValue(null, true), (e) => e.value === 'Cannot index null with boolean (true)');
});

test('array key on array gives matching positions, overlaps included', () => {
  // Array literals need L08-collections (not landed) — covered via indexValue.
  same(indexValue([1, 2, 2, 3], [2]), [1, 2]);
  same(indexValue([1, 2, 1, 2], [1, 2]), [0, 2]);
  same(indexValue([1, 2, 3], []), []);
  same(indexValue([1, 2, 3], [9]), []);
});

test('slices on arrays and strings', () => {
  // Negative bounds need L09-additive (not landed) — covered via sliceValue below.
  same(outputs('.[1:]', [1, 2, 3]), [[2, 3]]);
  same(outputs('.[1:3]', 'abc'), ['bc']);
  same(outputs('.[2:1]', [1, 2, 3]), [[]]);
  same(outputs('.[0:0]', [1, 2]), [[]]);
  same(outputs('.[0:0]', 'abc'), ['']);
  same(outputs('.[0.5:2.5]', [10, 20, 30]), [[10, 20, 30]]);
  same(outputs('.[1.5:2.5]', [10, 20, 30]), [[20, 30]]);
  same(outputs('.[:1.5]', [10, 20, 30]), [[10, 20]]);
  same(outputs('.[0.5:]', [10, 20, 30]), [[10, 20, 30]]);
  same(outputs('.[0:]', null), [null]);
});

test('slices via sliceValue: negative bounds and clamps', () => {
  same(sliceValue('a\u{1F600}bcd', -2, null), 'cd');
  same(sliceValue([1, 2], -100, 100), [1, 2]);
  same(sliceValue([10, 20, 30], -2.5, -0.5), [10, 20, 30]);
  same(sliceValue([10, 20, 30], 0, -100), []);
});

test('string slices count code points, not UTF-16 units', () => {
  same(outputs('.[0:2]', 'a\u{1F600}bcd'), ['a\u{1F600}']);
  same(outputs('.[1:3]', 'a\u{1F600}bcd'), ['\u{1F600}b']);
});

test('slice via object key, and missing start or end', () => {
  // Object literals need L08-collections (not landed) — covered via indexValue.
  same(indexValue([1, 2, 3], { start: 0, end: 2 }), [1, 2]);
  same(indexValue('abc', { start: 1, end: 3 }), 'bc');
  assert.throws(() => indexValue([1, 2, 3], { start: 0 }), (e) => e.value === 'Array/string slice indices must be integers');
  assert.throws(() => indexValue([1, 2, 3], { end: 2 }), (e) => e.value === 'Array/string slice indices must be integers');
  assert.throws(() => indexValue([1, 2, 3], {}), (e) => e.value === 'Array/string slice indices must be integers');
  assert.equal(errorValue('.["a":1]', [1, 2, 3]), 'Array/string slice indices must be integers');
});

test('slice on object, number and boolean raises the object-key error', () => {
  assert.equal(errorValue('.[1:2]', { a: 1 }), 'Cannot index object with object ({"end":2,"start":1})');
  assert.equal(errorValue('.[1:2]', 5), 'Cannot index number with object ({"end":2,"start":1})');
  assert.equal(errorValue('.[0:1]', true), 'Cannot index boolean with object ({"end":1,"start":0})');
});

test('optional form swallows only the access error itself', () => {
  same(outputs('.foo?', 1), []);
  same(outputs('.[0]?', 'abc'), []);
  same(outputs('.[0:1]?', 5), []);
  same(outputs('.foo?', { foo: 7 }), [7]);
  assert.equal(errorValue('1 | .a.b?', null), 'Cannot index number with string ("a")');
  // `1 | (.a.b)?` needs the try leaf (postfix `?` on a group is still a stub) — not asserted here.
});

test('multi-output keys evaluate outermost first', () => {
  same(outputs('.[0,1]', [10, 20, 30]), [10, 20]);
  same(outputs('.[(0,1):(2,3)]', [10, 20, 30, 40]), [[10, 20], [10, 20, 30], [20], [20, 30]]);
});

test('indexValue and sliceValue exports match the oracle cases', () => {
  same(indexValue([1, 2, 2, 3], [2]), [1, 2]);
  same(indexValue(null, 'foo'), null);
  same(sliceValue('a\u{1F600}bcd', 0, 2), 'a\u{1F600}');
  same(sliceValue(null, 0, 1), null);
  same(sliceValue([1, 2], -100, 100), [1, 2]);
  try {
    sliceValue({ a: 1 }, 1, 2);
  } catch (error) {
    assert.equal(error.value, 'Cannot index object with object ({"end":2,"start":1})');
    return;
  }
  assert.fail('sliceValue on an object should throw');
});
