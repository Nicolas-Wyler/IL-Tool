const MAX_LENGTH = 1024;

function finite(value) {
  if (!Number.isFinite(value)) throw new Error('The result must be a finite number.');
  return value;
}

export function parseExpression(text) {
  if (typeof text !== 'string' || !text.length) throw new Error('Enter a number or expression.');
  if (text.length > MAX_LENGTH) throw new Error(`Use at most ${MAX_LENGTH} characters.`);

  // Sticky matching keeps every character accounted for, including invalid tokens.
  const operand = /\s*(?:([+-])\s*)?(\(|var\b|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)/y;
  const separator = /\s*([+*/)-]|$)/y;
  let cursor = 0, usesVar = false;

  // Each parenthesized group acts as a single operand in its enclosing group.
  function readGroup(terminator) {
    const steps = [];
    let operator = '+';
    while (true) {
      operand.lastIndex = cursor;
      const match = operand.exec(text);
      if (!match) throw new Error(`Expected a number, var or ( at position ${cursor + 1}.`);
      cursor = operand.lastIndex;
      const [, sign, token] = match;
      if (token === 'var') usesVar = true;
      const group = token === '(' ? readGroup(')') : null;
      const number = token === 'var' || group ? null : Number(token);
      steps.push({ operator, negative: sign === '-', number, group });

      separator.lastIndex = cursor;
      const next = separator.exec(text);
      if (!next) throw new Error(`Expected an operator at position ${cursor + 1}.`);
      cursor = separator.lastIndex;
      operator = next[1];
      if (operator === terminator) return steps;
      if (!operator) throw new Error('Missing closing parenthesis.');
      if (operator === ')') throw new Error('Unexpected closing parenthesis.');
    }
  }

  function evaluateGroup(steps, value) {
    // Finish each product before adding it to the running sum.
    let sum = 0, term = 0;
    for (const { operator, negative, number, group } of steps) {
      const n = group ? evaluateGroup(group, value) : finite(number ?? value);
      const factor = negative ? -n : n;
      if (operator === '*') term = finite(term * factor);
      else if (operator === '/') {
        if (factor === 0) throw new Error('Cannot divide by zero.');
        term = finite(term / factor);
      } else {
        sum = finite(sum + term);
        term = operator === '-' ? -factor : factor;
      }
    }
    return finite(sum + term);
  }

  const steps = readGroup('');
  function evaluate(value) {
    if (usesVar && !Number.isFinite(value)) throw new Error('Enter a finite value for var.');
    return evaluateGroup(steps, value);
  }
  return { usesVar, evaluate };
}

export function validExpression(text) {
  try { parseExpression(text); return true; } catch { return false; }
}
