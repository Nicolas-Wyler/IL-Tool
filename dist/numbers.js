import { parseExpression } from './expressions.js';

let variable = .5;
export function setVariable(value) { variable = value; }
export function numberText(input) { return input.dataset.rawValue ?? input.value; }

// Keep the expression separate from the value used by the optics and plots.
const cache = new Map();
export function expressionValue(text, value = variable) {
  if (!text || !text.trim()) return { text: '', value: NaN, usesVar: false };
  let expression = cache.get(text);
  try {
    if (!expression) {
      expression = parseExpression(text);
      if (cache.size >= 512) cache.clear();
      cache.set(text, expression);
    }
    const result = expression.evaluate(value);
    return { text: Number.isFinite(Number(text)) ? text : String(result), value: result, usesVar: expression.usesVar };
  } catch {
    return { text: '', value: NaN, usesVar: expression?.usesVar ?? /\bvar\b/.test(text) };
  }
}
export function numberValue(input) { return expressionValue(numberText(input)).value; }

export function formatNumber(value, digits = 2) {
  if (String(value).trim() === '' || !Number.isFinite(Number(value))) return '';
  // Preserve an explicitly entered exponent and its significant digits.
  if (typeof value === 'string' && /[eE]/.test(value)) return value.trim();
  const number = Number(value);
  const formatted = number !== 0 && (Math.abs(number) < .5 * 10 ** -digits || Math.abs(number) >= 1e21)
    ? number.toExponential(digits) : (Object.is(number, -0) ? 0 : number).toFixed(digits);
  const [coefficient, exponent] = formatted.split('e');
  const trimmed = coefficient.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
  return exponent === undefined ? trimmed : `${trimmed}e${exponent}`;
}
export function setNumber(input, value) {
  const raw = String(value ?? '');
  input.dataset.rawValue = raw;
  const result = expressionValue(raw);
  const editing = document.activeElement === input && !input.readOnly && input.dataset.derived !== 'true';
  // Expressions still show their evaluated value when the field loses focus.
  const displayValue = result.text === raw && input.dataset.derived !== 'true' ? raw : result.value;
  input.value = editing || !Number.isFinite(result.value) || input.getAttribute('aria-invalid') === 'true'
    ? raw : formatNumber(displayValue, ['radius', 'pathLength', 'spreadPercent', 'wavelength', 'polarizationAngle', 'ellipticity'].includes(input.name) ? 6 : 2);
}
const fields = 'input[data-parameter], input[type="number"]';
export function formatNumbers(root = document) {
  for (const input of root.querySelectorAll(fields)) setNumber(input, numberText(input));
}
export function setupNumbers() {
  document.addEventListener('input', event => {
    if (event.target.matches(fields)) event.target.dataset.rawValue = event.target.value;
  }, true);
  document.addEventListener('focusin', event => {
    const input = event.target;
    if (input.matches(fields) && !input.readOnly && input.dataset.derived !== 'true') input.value = numberText(input);
  });
  document.addEventListener('focusout', event => {
    if (event.target.matches(fields)) setNumber(event.target, numberText(event.target));
  });
}
