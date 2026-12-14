import assert from 'node:assert/strict';
import { parseExpression, validExpression } from '../dist/expressions.js';

for (const [text, expected] of [
  ['  -2.5 + .5 * 4. ', -.5], ['1e-3 + 2E+2', 200.001],
  ['20 - 3 * 4 + 8 / 2 / 2', 10], ['12 / 3 * 2', 8], ['10 - 2 - 3', 5],
  ['-2 * -3 + +4 / -2', 4], ['1--2', 3], ['.5e1', 5],
  ['(2 + 3) * 4', 20], ['12 / (3 * 2)', 2], ['10 - (2 - 3)', 11],
  [' -( 2 + (3 * -4) ) / +(2 + 3) ', 2], ['(1e-3 + .002) * 1000', 3]
]) {
  assert.ok(validExpression(text), text);
  const parsed = parseExpression(text);
  assert.equal(parsed.usesVar, false);
  assert.equal(parsed.evaluate(), expected, text);
}

const expression = parseExpression(' -var * var + 1 / +var \t+ 2 ');
assert.equal(expression.usesVar, true);
assert.equal(expression.evaluate(2), -1.5);
assert.equal(expression.evaluate(-2), -2.5);
assert.throws(() => expression.evaluate(0), /zero/);
assert.equal(expression.evaluate(1), 2);
for (const value of [undefined, null, NaN, Infinity, -Infinity]) {
  assert.throws(() => expression.evaluate(value), /finite/);
}

const grouped = parseExpression('180 * ((var) - (1 - var))');
assert.equal(grouped.usesVar, true);
assert.deepEqual([0, .5, 1].map(grouped.evaluate), [-180, 0, 180]);
assert.equal(parseExpression('('.repeat(510) + 'var' + ')'.repeat(510)).evaluate(.25), .25);

for (const text of [null, 2, '', '    ', '.', '2..3', '2e-', '1 2', '1var', 'var2', 'var_x',
  'VAR', 'x', 'sin(var)', 'var.value', 'var=1', 'var;0', '1//2', '2**3', '2^3',
  '()', '( )', '((var)', '(var))', '1+(2+)', '2(var)', '(1)(2)', '(var)3', 'var(2)', '(-)',
  '3%2', '1/*2*/', '1*/2', '/var', 'var +', '0xFF', 'NaN', 'Infinity', '1+'.repeat(1024) + '1']) {
  assert.equal(validExpression(text), false, String(text));
  assert.throws(() => parseExpression(text), Error);
}

// Syntax checks are independent of variable values and arithmetic errors.
for (const text of ['1 / -0', '0/0', 'var / var', '1 / (2 - (2 + var))']) {
  assert.ok(validExpression(text));
  assert.throws(() => parseExpression(text).evaluate(0), /zero/);
}
for (const text of ['1e309', '1 / 1e309', '1e308 * 2 / 2', '1e308 + 1e308']) {
  assert.ok(validExpression(text));
  assert.throws(() => parseExpression(text).evaluate(), /finite/);
}
assert.equal(parseExpression('1+'.repeat(500) + '1').evaluate(), 501);
console.log('Passed: expression syntax, nested parentheses, arithmetic, reusable var, limits and numeric errors.');
