// L08-collections: `[...]` and `{...}` with every key form, and jq's message for a key that is not a string.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jq } from '../src/index.js';

const run = (filter, input) => [...jq(filter, input)].map((value) => JSON.parse(JSON.stringify(value)));
const fails = (filter, input, value) => assert.throws(() => run(filter, input), (e) => e.name === 'JqError' && e.value === value);
const failsCompile = (filter) => assert.throws(() => run(filter, null), (e) => e.name === 'JqCompileError');

test('arrays collect every output of the body', () => {
  assert.deepEqual(run('[]', null), [[]]);
  assert.deepEqual(run('[1, 2, 3]', [5, 6]), [[1, 2, 3]]);
  assert.deepEqual(run('[.]', [2]), [[[2]]]);
  assert.deepEqual(run('[[2]]', [3]), [[[2]]]);
  assert.deepEqual(run('[{}]', [2]), [[{}]]);
  assert.deepEqual(run('[.[]]', ['a']), [['a']]);
  assert.deepEqual(run('[(., 1), ((., .[]), (2, 3))]', ['a', 'b']), [[['a', 'b'], 1, ['a', 'b'], 'a', 'b', 2, 3]]);
  assert.deepEqual(run('[([5, 5][]), ., .[]]', [1, 2, 3]), [[5, 5, [1, 2, 3], 1, 2, 3]]);
  assert.deepEqual(run('[empty]', null), [[]]);
  assert.deepEqual(run('[.[] | . + 1]', [1, 2]), [[2, 3]]);
});

test('objects take every key form', () => {
  assert.deepEqual(run('{}', null), [{}]);
  assert.deepEqual(run('{a: 1}', null), [{ a: 1 }]);
  assert.deepEqual(run('{"a": 1}', null), [{ a: 1 }]);
  assert.deepEqual(run('{a: 1, b: 2}', null), [{ a: 1, b: 2 }]);
  assert.deepEqual(run('{a: 1,}', null), [{ a: 1 }]);
  assert.deepEqual(run('{a: {b: 2}}', null), [{ a: { b: 2 } }]);
  assert.deepEqual(run('{if: 1}', null), [{ if: 1 }]);
  assert.deepEqual(run('{true: 1}', null), [{ true: 1 }]);
  assert.deepEqual(run('{a: 1 + 2}', null), [{ a: 3 }]);
  assert.deepEqual(run('{a: 1 | 2}', null), [{ a: 2 }]);
  assert.deepEqual(run('{a: 1 | 2, b: 3}', null), [{ a: 2, b: 3 }]);
  assert.deepEqual(run('{("a"): 1, ("a" + "b"): 2}', null), [{ a: 1, ab: 2 }]);
  assert.deepEqual(run('{(. | "a"): 1}', null), [{ a: 1 }]);
  assert.deepEqual(run('{("a" | "b"): 1}', null), [{ b: 1 }]);
});

test('shorthands index the input by the key', () => {
  assert.deepEqual(run('{a}', { a: 5 }), [{ a: 5 }]);
  assert.deepEqual(run('{"a"}', { a: 5 }), [{ a: 5 }]);
  assert.deepEqual(run('{a, b}', { a: 1, b: 2 }), [{ a: 1, b: 2 }]);
  assert.deepEqual(run('1 as $x | 2 as $y | {$x, $y}', null), [{ x: 1, y: 2 }]);
  assert.deepEqual(run('1 as $x | [$x, $x, $x as $x | $x]', null), [[1, 1, 1]]);
  assert.deepEqual(run('1 as $x | 2 as $y | [$x, $y, $x]', null), [[1, 2, 1]]);
});

test('a shorthand reads its interpolated key once', () => {
  assert.deepEqual(run('{"\\("a", "b")"}', { a: 1, b: 2 }), [{ a: 1 }, { b: 2 }]);
  assert.deepEqual(run('{"a\\(1)"}', { a1: 5 }), [{ a1: 5 }]);
});

test('keys and values combine outermost first, a later key wins', () => {
  assert.deepEqual(run('{("a", "b"): (1, 2)}', null), [{ a: 1 }, { a: 2 }, { b: 1 }, { b: 2 }]);
  assert.deepEqual(run('{"a": (1, 2), "b": (3, 4)}', null), [
    { a: 1, b: 3 }, { a: 1, b: 4 }, { a: 2, b: 3 }, { a: 2, b: 4 },
  ]);
  assert.deepEqual(run('{"a": 1, "a": 2}', null), [{ a: 2 }]);
  assert.deepEqual(run('[1, 2, 3][] as $x | [[4, 5, 6, 7][$x]]', null), [[5], [6], [7]]);
  assert.deepEqual(run('{"\\("a", "b")": .["\\("a", "b")"]}', { a: 1, b: 2 }), [
    { a: 1 }, { a: 2 }, { b: 1 }, { b: 2 },
  ]);
});

test('a key that is not a string raises jq’s message', () => {
  fails('{(.a): 1}', { a: 1 }, 'Cannot use number (1) as object key');
  fails('{(-1): 2}', null, 'Cannot use number (-1) as object key');
  fails('{(1, 2): 3}', null, 'Cannot use number (1) as object key');
  fails('{(.): 1}', 5, 'Cannot use number (5) as object key');
  fails('[1] as $x | {($x): 2}', null, 'Cannot use array ([1]) as object key');
  fails('{"a"}', 5, 'Cannot index number with string ("a")');
  fails('{a}', 5, 'Cannot index number with string ("a")');
  assert.deepEqual(run('{(.): 1}', 'k'), [{ k: 1 }]);
  assert.deepEqual(run('{a}', null), [{ a: null }]);
});

test('a constant key that is not a string does not compile', () => {
  failsCompile('{(0): 1}');
  failsCompile('{(1): 2}');
  failsCompile('{(1 + 1): 2}');
  failsCompile('{(true): 1}');
  failsCompile('{(null): 1}');
  failsCompile('{([]): 1}');
  failsCompile('{({}): 1}');
  failsCompile('{([1, 2, 3]): 4}');
  failsCompile('{({a: 1}): 2}');
  failsCompile('{(1 | .): 2}');
  failsCompile('{1: 2}');
  failsCompile('{.a: 1}');
  failsCompile('{($a).b: 1}');
  failsCompile('{a[0]: 1}');
  failsCompile('{a: 1 as $x | $x}');
  failsCompile('{($k)}');
  failsCompile('{, a: 1}');
  failsCompile('[1, 2,]');
});
