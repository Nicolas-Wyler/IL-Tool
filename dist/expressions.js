const MAX_LENGTH = 1024;

function finite(value) {
  if (!Number.isFinite(value)) throw new Error('The result must be a finite number.');
  return value;
}

export function parseExpression(text) {
  if (typeof text !== 'string' || !text.length) throw new Error('Enter a number or expression.');
  if (text.length > MAX_LENGTH) throw new Error(`Use at most ${MAX_LENGTH} characters.`);

  // Sticky matching keeps every character accounted for, including invalid tokens.
  const operand = /\s*(?:([+-])\s*)?(var\b|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*/y;
  const steps = [];
  let operator = '+', usesVar = false;
  while (true) {
    const start = operand.lastIndex;
    const match = operand.exec(text);
    if (!match) throw new Error(`Expected a number or var at position ${start + 1}.`);
    const [, sign, token] = match;
    if (token === 'var') usesVar = true;
    steps.push({ operator, negative: sign === '-', number: token === 'var' ? null : Number(token) });
    if (operand.lastIndex === text.length) break;
    operator = text[operand.lastIndex++];
    if (!'+-*/'.includes(operator)) throw new Error(`Expected +, -, * or / at position ${operand.lastIndex}.`);
  }

  function evaluate(value) {
    if (usesVar && !Number.isFinite(value)) throw new Error('Enter a finite value for var.');
    // Finish each product before adding it to the running sum.
    let sum = 0, term = 0;
    for (const { operator, negative, number } of steps) {
      const n = finite(number ?? value);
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
  return { usesVar, evaluate };
}

export function validExpression(text) {
  try { parseExpression(text); return true; } catch { return false; }
}
