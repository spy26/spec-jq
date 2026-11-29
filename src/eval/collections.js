// L08-collections: construction, arrays `[...]` and objects `{...}` with every key form jq takes (DESIGN.md "Leaves").
// An array collects every output of its body into one array. An object takes its entries in order: each key runs
// before its value, the key's outputs outermost, the value's fastest, and a later key replaces an earlier one in
// place. A key that is not a string raises `Cannot use <type> (<value>) as object key`; a `(query)` key that is a
// constant but not a string is the same error at compile time, as jq folds constants while it parses. A shorthand
// `{a}`, `{$a}` or `{"a"}` indexes the input by its key; for a string key the template is read once and shared by
// the key and the index, as jq reads it.

import { JqCompileError, JqError } from '../core/errors.js';
import { dumpTrunc } from '../core/dump.js';
import { evaluate } from '../core/eval.js';
import { defineNode, defineSyntax, operatorOf, syntaxOf } from '../core/registry.js';
import { BINDING_POWER } from '../core/syntax.js';
import { objectOf, typeOf } from '../core/value.js';
import { indexValue } from './access.js';
import { parseTemplate } from './basics.js';

// The message of a key that is not a string, at run time and at compile time alike.
function keyError(value) {
  return `Cannot use ${typeOf(value)} (${dumpTrunc(value)}) as object key`;
}

// A `(query)` key that is a constant but not a string does not compile (DESIGN.md "Grammar notes").
function checkKeyConstant(key) {
  const value = constValue(key);
  if (value !== undefined && typeof value !== 'string') {
    throw new JqCompileError(keyError(value));
  }
}

// The constant value of `node`, or undefined when it is not a constant (DESIGN.md "Grammar notes"): a Literal, a
// Template with no interpolation, a constant piped through `.`, a Binary of constants whose operator does not raise,
// an array of constants joined by a left-nested `,`, or an object whose every key and value is a constant, every
// key a string.
function constValue(node) {
  switch (node.kind) {
    case 'Literal':
      return node.value;
    case 'Template':
      return node.parts.every((part) => typeof part === 'string') ? node.parts.join('') : undefined;
    case 'Pipe':
      if (node.left.kind === 'Identity') return constValue(node.right);
      if (node.right.kind === 'Identity') return constValue(node.left);
      return undefined;
    case 'Binary': {
      const left = constValue(node.left);
      const right = constValue(node.right);
      if (left === undefined || right === undefined) return undefined;
      const op = operatorOf(node.op);
      if (op === undefined) return undefined;
      try {
        return op(left, right);
      } catch {
        return undefined;
      }
    }
    case 'ArrayCons':
      return node.body === null ? [] : constArray(node.body);
    case 'ObjectCons':
      return constObject(node.entries);
    default:
      return undefined;
  }
}

// The values of a left-nested `,` chain of constants, or undefined when any part is not one.
function constArray(node) {
  if (node.kind !== 'Comma') {
    const value = constValue(node);
    return value === undefined ? undefined : [value];
  }
  const left = constArray(node.left);
  const right = constValue(node.right);
  if (left === undefined || right === undefined) return undefined;
  return [...left, right];
}

// The object of constant entries, or undefined when any key or value is not a constant, or any key not a string.
function constObject(entries) {
  const pairs = [];
  for (const entry of entries) {
    const key = constValue(entry.key);
    const value = constValue(entry.value);
    if (key === undefined || value === undefined || typeof key !== 'string') return undefined;
    pairs.push([key, value]);
  }
  return objectOf(pairs);
}

// --- syntax ---------------------------------------------------------------------------------------------------------

// An object value is an Expr with `|` allowed (DESIGN.md "Grammar notes"): parseExpr(as.bp), joined on `|`.
function parseValue(p) {
  let value = p.parseExpr(BINDING_POWER.as.bp);
  while (p.accept('|')) {
    value = { kind: 'Pipe', left: value, right: p.parseExpr(BINDING_POWER.as.bp) };
  }
  return value;
}

function describeToken(token) {
  return token.type === 'eof' ? 'the end of the program' : `${token.type} ${JSON.stringify(token.value)}`;
}

// One `{...}` entry: a bare word, a string, a `$name`, or a `(query)` for the key; a `:` and a value, or a shorthand
// that indexes the input by the key. A shorthand shares its key node with the index, so one reading serves both.
function parseEntry(p) {
  const token = p.peek();
  let key;
  let shorthand = null;
  if (token.type === 'ident' || token.type === 'keyword') {
    p.next();
    key = { kind: 'Literal', value: token.value };
    shorthand = { kind: 'Index', target: { kind: 'Identity' }, key };
  } else if (token.type === 'string') {
    p.next();
    key = parseTemplate(p, token, (node) => node);
    shorthand = { kind: 'Index', target: { kind: 'Identity' }, key };
  } else if (token.type === 'binding') {
    p.next();
    key = { kind: 'Literal', value: token.value };
    shorthand = syntaxOf('prefix', 'binding')(p, token);
  } else if (token.type === 'punct' && token.value === '(') {
    p.next();
    key = syntaxOf('prefix', '(')(p, token);
    checkKeyConstant(key);
  } else {
    p.fail(`expected an object key, not ${describeToken(token)}`);
  }
  if (p.accept(':')) return { key, value: parseValue(p) };
  if (shorthand === null) p.fail(`expected ':', not ${describeToken(p.peek())}`);
  return { key, value: shorthand };
}

function parseArray(p) {
  if (p.accept(']')) return { kind: 'ArrayCons', body: null };
  const body = p.parseQuery();
  p.expect(']');
  return { kind: 'ArrayCons', body };
}

function parseObject(p) {
  const entries = [];
  if (!p.accept('}')) {
    for (;;) {
      entries.push(parseEntry(p));
      if (!p.accept(',')) break;
      if (p.accept('}')) return { kind: 'ObjectCons', entries };
    }
    p.expect('}');
  }
  return { kind: 'ObjectCons', entries };
}

defineSyntax('prefix', '[', parseArray);
defineSyntax('prefix', '{', parseObject);

// --- evaluation -----------------------------------------------------------------------------------------------------

function keyString(key) {
  if (typeof key !== 'string') throw new JqError(keyError(key));
  return key;
}

// Whether an entry's value is an index by the very node its key is, a shorthand whose one reading serves both.
function isSharedIndex(entry) {
  return entry.value.kind === 'Index'
    && entry.value.target.kind === 'Identity'
    && entry.value.key === entry.key;
}

// The object of `entries[i..]` on `input`: each key runs before its value, the key's outputs outermost, the
// value's fastest; a later key replaces an earlier one in place.
function* buildObject(entries, i, pairs, input, env) {
  if (i === entries.length) {
    yield objectOf(pairs);
    return;
  }
  const entry = entries[i];
  for (const key of evaluate(entry.key, input, env)) {
    const name = keyString(key);
    if (isSharedIndex(entry)) {
      yield* buildObject(entries, i + 1, [...pairs, [name, indexValue(input, name)]], input, env);
    } else {
      for (const value of evaluate(entry.value, input, env)) {
        yield* buildObject(entries, i + 1, [...pairs, [name, value]], input, env);
      }
    }
  }
}

defineNode('ArrayCons', function* arrayCons(node, input, env) {
  if (node.body === null) {
    yield [];
    return;
  }
  const out = [];
  for (const value of evaluate(node.body, input, env)) out.push(value);
  yield out;
});

defineNode('ObjectCons', (node, input, env) => buildObject(node.entries, 0, [], input, env));
