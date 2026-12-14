import assert from 'node:assert/strict';
import { createSweepResolver, positionProject } from '../dist/sweep-parameters.js';
import { parseSettings, serializeSettings } from '../dist/settings.js';
import { resolveProject } from '../dist/parameter-inputs.js';
import { linkRow } from '../dist/linked-rows.js';
import { expressionValue } from '../dist/numbers.js';

const near = (a, b, eps = 1e-8) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
const row = linkRow({ pitch: '50', azimuth: '12', efficiency: '1', efficiencyTE: '.4', angleSign: -1 },
  10, 140, 'pitch');
const project = { wavelength: '10', workingDistance: '140', gratingWidth: '65', editMode: 'pitch',
  varValue: .25, rows: [row] };
const sweep = (changes, settings) => createSweepResolver({ ...project, ...settings, rows: [{ ...row, ...changes }] });

// An anchor several periods away from nominal must survive a jump of multiple turns.
const anchor = Number(row.radius) + .2;
const snapshot = { ...project, rows: [{ ...row, phase: `${row.phase}+1080*(var-.25)`,
  radius: String(anchor), manualRadius: true, azimuth: '180*var', efficiencyTE: '1-var' }] };
const before = JSON.stringify(snapshot), globalValue = expressionValue('var').value;
const at = createSweepResolver(snapshot);
for (const v of [1, 0, .25, .8, 1]) {
  const result = at(v), r = result.rows[0];
  assert.equal(result.varValue, v);
  near(r.radius, anchor + .15 * (v - .25));
  near(r.phase, Number(row.phase) + 1080 * (v - .25));
  assert.equal(r.efficiencyTE, String(1 - v));
  assert.equal(r.azimuth, String(180 * v));
}
assert.equal(JSON.stringify(snapshot), before);
assert.equal(expressionValue('var').value, globalValue);

const moved = sweep({ radius: `${row.radius}+.05*var` })(.25).rows[0];
near(moved.phase, (Number(row.phase) + 90) % 360);
const pitch = sweep({ pitch: '50+10*var', manualRadius: true, radius: '22' },
  { wavelength: '10+var', workingDistance: '140-10*var', spreadPercent: '4*var', gratingWidth: '65+var' })(1);
assert.deepEqual([pitch.wavelength, pitch.workingDistance, pitch.spreadPercent, pitch.gratingWidth], ['11','130','4','66']);
const expected = linkRow({ ...row, pitch: '60' }, 11, 130, 'pitch');
for (const name of ['theta','radius','phase','pitch']) assert.equal(pitch.rows[0][name], expected[name]);

// A formula can remain in the disabled column after switching edit modes.
const angle = sweep({ theta: '30*(1-var)' });
near(angle(0).rows[0].pitch, 20);
assert.equal(angle(1).rows[0].pitch, '');
const fixedAngle = sweep({ theta: '30', radius: '100+var' }, { editMode: 'wave', wavelength: '10+var' })(1);
near(fixedAngle.rows[0].pitch, 22);
near(fixedAngle.rows[0].radius, 101);

for (const v of [-.1, 1.1, NaN]) assert.throws(() => at(v), /var/);
for (const [changes, settings] of [
  [{ phase: '360*var', radius: 'var' }], [{ radius: 'var' }, { wavelength: '10+var' }],
  [{ pitch: '50-40*var' }], [{ phase: '1/(1-var)' }], [{ radius: '1-2*var' }],
  [{ efficiencyTE: '2*var' }], [{ theta: '-90*var' }], [{}, { workingDistance: '10-20*var' }]
]) assert.throws(() => sweep(changes, settings)(1), /Invalid|Conflicting/);
console.log('Passed: independent slider evaluation, phase anchoring, linked geometry, invalid steps and conflicts.');

// Verify both raw project data and the state rebuilt at the saved position.
function reopenProject(source, value) {
  const camera = { x: 0, y: 0, zoom: 1 };
  const full = { schemaVersion: 3, autoFramingVersion: 1, paletteVersion: 1, presetVersion: 'test',
    view: 'intensity', fieldViewport: camera, layoutViewport: camera, timeSeconds: 0, playbackSpeed: 1,
    running: true, ...source, rows: source.rows.map(r => ({ ...r, color: '#00aabb', selected: false })) };
  const evaluated = createSweepResolver(full)(value);
  const saved = parseSettings(serializeSettings(positionProject(full, evaluated)));
  assert.equal(saved.running, false);
  assert.equal(saved.varValue, value);
  assert.deepEqual(resolveProject(saved).rows, evaluated.rows);
  assert.deepEqual(createSweepResolver(saved)(value).rows, evaluated.rows);
  return saved;
}

const polarized = { ...project, incidentPolarization: 'custom', polarizationAngle: '90*var', ellipticity: '2*var-1' };
const states = createSweepResolver(polarized);
for (const [value, angle, epsilon] of [[0, '0', '-1'], [.5, '45', '0'], [1, '90', '1']]) {
  const saved = reopenProject(polarized, value);
  assert.equal(saved.polarizationAngle, polarized.polarizationAngle);
  assert.equal(saved.ellipticity, polarized.ellipticity);
  const restored = createSweepResolver(saved);
  for (const result of [states(value), resolveProject(saved), restored(value)]) {
    assert.equal(result.incidentPolarization, 'custom');
    assert.equal(result.polarizationAngle, angle);
    assert.equal(result.ellipticity, epsilon);
  }
  assert.equal(restored(1 - value).ellipticity, states(1 - value).ellipticity);
}
for (const ellipticity of ['2*var', '-2*var']) {
  const evaluate = createSweepResolver({ ...polarized, ellipticity });
  assert.throws(() => evaluate(1), /ellipticity/i);
  assert.equal(Math.abs(Number(evaluate(.5).ellipticity)), 1);
}
assert.throws(() => createSweepResolver({ ...polarized, polarizationAngle: '90/(1-var)' })(1), /angle/i);

const reopen = (source, value) => reopenProject(source, value).rows[0];
const phaseSweep = { ...snapshot, rows: [{ ...snapshot.rows[0], radius: `${row.radius}+.2` }] };
const frame = reopen(phaseSweep, 1);
assert.equal(frame.phase, phaseSweep.rows[0].phase);
near(frame.radius, anchor + .1125);
const next = linkRow(row, 10, 143, 'pitch');
for (const overrides of [{ radius: '7*4', phase: '2+19' },
  { radius: `${next.radius}+0`, phase: `${next.phase}+0` }]) {
  const gap = { ...project, workingDistance: '140+4*(var-.25)',
    rows: [{ ...row, ...overrides, manualRadius: true, manualPhase: true, efficiency: '1/2' }] };
  assert.equal(reopen(gap, .25).radius, overrides.radius);
  const reset = reopen(gap, 1);
  assert.equal(reset.radius, next.radius);
  assert.equal(reset.phase, next.phase);
  assert.equal(reset.manualPhase, undefined);
  assert.equal(reset.manualRadius, undefined);
  assert.equal(reset.efficiency, '1/2');
}
const byAngle = reopen({ ...project, editMode: 'wave', wavelength: '10+var', rows: [
  { ...row, theta: '15*2', radius: '2*40', phase: '4*5', manualPhase: true, manualRadius: true }
] }, 1);
assert.equal(byAngle.radius, '2*40');
assert.notEqual(byAngle.phase, '4*5');
console.log('Passed: sweep project reload, raw formulas, expired overrides and manual flags.');
