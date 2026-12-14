import assert from 'node:assert/strict';
import { expressionValue } from '../dist/numbers.js';
import { conflictPairs, inRange, inspectParameters, resolveProject } from '../dist/parameter-inputs.js';

const inputs = {
  wavelength: '3+var', workingDistance: '1e3*2', gratingWidth: '80+20*var', varValue: .25,
  rows: [{ pitch: '40', theta: '4.44', phase: '90', radius: '155', efficiency: '1-var', azimuth: '360*var' }]
};
const result = resolveProject(inputs);
assert.equal(result.wavelength, '3.25');
assert.equal(result.workingDistance, '2000');
assert.equal(result.gratingWidth, '85');
assert.equal(result.rows[0].azimuth, '90');
assert.equal(result.rows[0].efficiency, '0.75');
assert.equal(inputs.rows[0].azimuth, '360*var');
assert.equal(resolveProject({ ...inputs, varValue: 0 }).rows[0].efficiency, '1');
assert.equal(resolveProject({ ...inputs, varValue: 1 }).rows[0].efficiency, '0');
assert.equal(expressionValue('0 / var', 0).usesVar, true);
assert.ok(Number.isNaN(expressionValue('0 / var', 0).value));
assert.equal(expressionValue('0 / var', .01).value, 0);
for (const value of ['a', '0x10', 'var+7x', '1e999', '15/0', ' ']) {
  assert.equal(expressionValue(value, .1).text, '');
}
for (const [name, value] of [['theta',90], ['theta',-90], ['pitch',3.1], ['efficiency',1.01],
  ['radius',-1], ['workingDistance',-1], ['gratingWidth',0], ['wavelength',0], ['phase',NaN]]) {
  assert.equal(inRange(name, value, 3.1), false);
}
for (const field of ['theta','phase','azimuth','workingDistance','radius','efficiency']) {
  assert.equal(inRange(field, 0, 3.1), true);
}
for (const mode of ['wave', 'pitch']) {
  const conflicts = (a,b) => conflictPairs(mode).some(pair => pair.includes(a) && pair.includes(b));
  for (const [a,b] of [['theta','pitch'], ['theta','phase'], ['radius','pitch'], ['phase','radius'],
    ['workingDistance','phase'], ['workingDistance','radius'], ['wavelength','phase']]) {
    assert.ok(conflicts(a,b));
  }
  assert.equal(conflicts('wavelength', 'radius'), mode === 'pitch');
  for (const [a,b] of [['pitch','efficiency'], ['phase','azimuth'], ['radius','gratingWidth'], ['azimuth','efficiency']]) {
    assert.equal(conflicts(a,b), false);
  }
}
console.log('Passed: expression resolution for exports, slider endpoints, optical input ranges and dependency checks.');

// A bad field must blank the plots without blocking unrelated calculations.
const first = {}, second = {};
function blockedBy(name) {
  // The invalid field is already marked, as in a draft saved between edits.
  const field = (row, key, value) => {
    const bad = name === key && row !== second;
    return { name: key, value: bad ? 'bad' : value, dataset: {}, closest: () => row,
      getAttribute: () => bad ? 'true' : null, setAttribute: () => assert.ok(bad) };
  };
  const wavelength = field(null, 'wavelength', '3.1');
  const fields = [wavelength, field(null, 'workingDistance', '2000'), field(null, 'gratingWidth', '80')];
  for (const row of [first, second]) {
    for (const [key, value] of Object.entries(inputs.rows[0])) fields.push(field(row, key, value));
  }
  const form = { elements: { wavelength }, querySelectorAll: () => fields };
  const { valid, blockedRows } = inspectParameters(form, 'pitch');
  assert.equal(valid, false);
  return [...blockedRows];
}
for (const name of ['efficiency', 'azimuth', 'gratingWidth']) assert.deepEqual(blockedBy(name), []);
for (const name of ['pitch', 'phase', 'radius']) assert.deepEqual(blockedBy(name), [first]);
for (const name of ['workingDistance', 'wavelength']) assert.deepEqual(blockedBy(name), [first, second]);
console.log('Passed: invalid entries block only dependent row calculations.');

assert.equal(resolveProject(inputs).spreadPercent, '0');
assert.equal(resolveProject({ ...inputs, spreadPercent: '2*(1+var)' }).spreadPercent, '2.5');
assert.equal(inRange('spreadPercent', 0), true);
assert.equal(inRange('spreadPercent', -1), false);

assert.equal(resolveProject(inputs).rows[0].efficiencyTE, '0.75');
assert.equal(resolveProject({ ...inputs, rows: [{ ...inputs.rows[0], efficiencyTE: 'var*2' }] }).rows[0].efficiencyTE, '0.5');
assert.ok(inRange('efficiencyTE', 0, 10) && inRange('efficiencyTE', 1, 10));
for (const value of [-.1, 1.1, NaN]) assert.equal(inRange('efficiencyTE', value, 10), false);
