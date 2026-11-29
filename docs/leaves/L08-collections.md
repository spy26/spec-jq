# L08-collections

Array construction `[...]` and object construction `{...}` with every key form jq takes.

## What it builds

- An array takes the whole body query and collects every output it yields, in order, into one array. An empty pair of brackets is the empty array.
- An object takes its entries in order. For each entry the key runs before the value, the key's outputs are outermost and the value's fastest, so several outputs of either multiply into several objects. A later entry with the same key replaces the earlier one in place.
- Key forms: a bare word, a keyword, a string (with interpolation), a `$name`, and a parenthesised query. A bare word, a `$name`, or a string with no colon after it is a shorthand that indexes the input by that key. For a string key the template is read once and shared by the key and the index, as jq reads it.
- A key that is not a string raises jq's message for it. A parenthesised key that is a constant but not a string is the same error at compile time, as jq folds constants while it parses; a key that is not a constant is checked when it runs.
- An object value is an expression with `|` allowed, so a pipe, an arithmetic expression, a condition, or a call may stand bare as a value, while `as` may not.

## How to check it

- Run the leaf test with the node test runner from the repository root.
- Run the public examples through the runner and compare each record with the canonical expectation from the examples file; all fifteen of this leaf's examples must match, and no other example may change.
- Run the gate's linter over the three files of this leaf with no warnings.
- Compare against jq 1.8.2 itself for any case in doubt: the values a filter yields, the error a failing filter raises, and whether a program compiles at all.
