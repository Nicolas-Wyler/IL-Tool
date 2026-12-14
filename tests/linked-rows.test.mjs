import assert from 'node:assert/strict';
import { defaultRows, linkRow, updateRow, reconcileRow, pitchFromTheta, phaseFromPath, waveFromRow, gratingAzimuth, normalizeLinkedState } from '../dist/linked-rows.js';
import { inPlaneWavevector, superpositionAt } from '../dist/field.js';
import { gratingSquare } from '../dist/grating-geometry.js';
const near = (a, b, tolerance = 1e-7) => assert.ok(Math.abs(a - b) < tolerance, `${a} != ${b}`);
near(pitchFromTheta(20, 30), 40);
near(pitchFromTheta(20, -30), 40);
assert.equal(pitchFromTheta(20, 0), Infinity);
for (const theta of [30, -30, 60, -60]) {
  const row = linkRow({ theta: String(theta), phase: '450', efficiency: '.25', azimuth: '120' }, 20, 2000, 'wave');
  near(Number(row.radius), 2000 * Math.tan(Math.abs(theta) * Math.PI / 180));
  const reverse = linkRow(row, 20, 2000, 'pitch');
  near(Number(reverse.theta), theta);
  const pathNm = 2000 * 1000 / Math.cos(theta * Math.PI / 180);
  const expectedPhase = (pathNm % 20) / 20 * 360;
  near(((Number(row.phase) - expectedPhase + 540) % 360) - 180, 0, 1e-3);
  const phaseError = ((Number(reverse.phase) - expectedPhase + 540) % 360) - 180;
  near(phaseError, 0, 1e-3);
  const wave = waveFromRow(row, 20);
  near(wave.amplitude, .5);
  const square = gratingSquare({ wavelengthNm: 20, pitchNm: Number(row.pitch), workingDistanceUm: 2000, widthUm: 80, azimuthDeg: gratingAzimuth(row) });
  const k = inPlaneWavevector(wave);
  assert.ok(k.ku * square.center.x + k.kv * square.center.y < 0);
}
const normal = gratingSquare({ wavelengthNm: 20, pitchNm: Infinity, workingDistanceUm: 2000, widthUm: 80, azimuthDeg: 0 });
assert.equal(normal.r, 0);
assert.equal(linkRow({ pitch: '19', theta: '30' }, 20, 2000, 'pitch').theta, '');
assert.equal(linkRow({ pitch: '' }, 20, 2000, 'pitch').phase, '');
assert.equal(linkRow({ theta: '', phase: '' }, 20, 2000, 'wave').pitch, '');
near(phaseFromPath(20, 2000, 0), 0);
near(phaseFromPath(20, 0, 30), 0);
assert.equal(defaultRows().length, 6);
assert.deepEqual(defaultRows().map(row => row.azimuth), ['0','60','120','180','240','300']);
assert.ok(defaultRows().every(row => row.pitch === '40' && row.efficiency === '1'));
const preset = linkRow(defaultRows()[0], 3.1, 2000, 'pitch');
near(Number(preset.theta), 4.44, .005);
near(Number(preset.phase), 202.35, .005);
near(Number(preset.radius), 155.47, .005);
const legacy = normalizeLinkedState({ schemaVersion: 2, wavelength: '20', waves: [['.5','-30','450','120']],
  gratings: { schemaVersion: 3, rows: [['64','.4','30','#123abc'],['80','.2','60','#abcdef']], fields: ['1500','50','3000'] } });
assert.equal(legacy.rows.length, 2);
assert.equal(legacy.rows[0].theta, '-30');
assert.equal(legacy.rows[0].phase, '450');
assert.equal(legacy.rows[0].efficiency, '.4');
assert.equal(legacy.rows[0].color, '#123abc');
assert.ok(Number(legacy.rows[1].theta) < 0);
assert.equal(legacy.workingDistance, '1500');
assert.equal(legacy.layoutWidth, '3000');
const current = { schemaVersion: 3, editMode: 'pitch', rows: [{theta:'-30',phase:'20',pitch:'40',efficiency:'.4',azimuth:'120',color:'#123abc',angleSign:-1}] };
assert.deepEqual(normalizeLinkedState(current), current);
console.log('Passed: bidirectional pitch/angle links, optical-path phase and units, efficiency amplitude, inward propagation for both signs, defaults, and saved-state migration.');

near(Number(linkRow({ pitch: '40', theta: '-30', angleSign: 1 }, 20, 2000, 'pitch').theta), 30);
near(Number(linkRow({ pitch: '40', theta: '30', angleSign: -1 }, 20, 2000, 'pitch').theta), -30);

// The default calculation ignores old projects' unmarked free phase.
const target = { theta: '0', phase: '123', pitch: '40', angleSign: 1 };
near(Number(linkRow(target, 20, 1.005, 'wave').phase), 90);
near(Number(linkRow(target, 20, 1.01, 'wave').phase), 180);
near(Number(linkRow(target, 10, 1.005, 'wave').phase), 180);
near(Number(linkRow({ ...target, theta: '60' }, 20, 1.005, 'wave').phase), 180, 1e-6);
assert.equal(linkRow({ ...target, theta: '' }, 20, 1, 'wave').phase, '');
assert.equal(linkRow({ ...target, theta: '90' }, 20, 1, 'wave').phase, '');
assert.equal(linkRow({ ...target, pitch: '19' }, 20, 1, 'pitch').phase, '');
for (const theta of [-60, -30, 0, 30, 60]) {
  const row = linkRow({ ...target, theta: String(theta) }, 20, 1.005, 'wave');
  if (theta !== 0) near(Number(linkRow(row, 20, 1.005, 'pitch').phase), Number(row.phase), 1e-6);
}

const initial = updateRow(defaultRows()[0], 3.1, 2000, 'pitch');
const change = (prev, values, wavelength = prev.wavelength, gap = prev.workingDistance, mode = prev.mode, edits) =>
  updateRow({ ...prev.row, ...values }, wavelength, gap, mode, prev, edits);
const pair = state => [state.row.phase, state.row.radius];
assert.deepEqual(pair(initial), ['202.345222565', '155.467591787']);
const zeroRadius = change(initial, { radius: '0' });
const custom = change(zeroRadius, { phase: '-17.25' });
near(Number(custom.row.radius), ((360 - 17.25) - Number(zeroRadius.row.phase)) / 360 * .04);
assert.equal(waveFromRow(custom.row, 3.1).phase, -17.25);
assert.deepEqual(pair(change(custom, { efficiency: '.4', azimuth: '90', pitch: '40.0' })), pair(custom));
assert.deepEqual(pair(change(custom, { phase: '' })), pair(initial));
assert.deepEqual(pair(change(custom, { radius: '' })), pair(initial));
assert.deepEqual(updateRow(JSON.parse(JSON.stringify(custom.row)), 3.1, 2000, 'pitch'), custom);
assert.deepEqual(pair(updateRow({ ...initial.row, phase: '123', radius: '123' }, 3.1, 2000, 'pitch')), pair(initial));
for (const next of [change(custom, { pitch: '60' }), change(custom, {}, 4), change(custom, {}, 3.1, 1200)]) {
  const automatic = linkRow(next.row, next.wavelength, next.workingDistance, next.mode);
  assert.deepEqual(pair(next), [automatic.phase, automatic.radius]);
  assert.equal(next.row.manualPhase, undefined);
  assert.equal(next.row.manualRadius, undefined);
}
const byAngle = change(custom, {}, 3.1, 2000, 'wave');
assert.deepEqual(pair(byAngle), pair(custom));
const newLambda = change(byAngle, {}, 4);
const angle = Number(byAngle.row.theta) * Math.PI / 180;
const projectedPathNm = 1000 * (2000 * Math.cos(angle) + Number(custom.row.radius) * Math.sin(angle));
near(Number(newLambda.row.phase), (projectedPathNm % 4) / 4 * 360, 1e-5);
assert.equal(newLambda.row.radius, custom.row.radius);
const newAngle = change(byAngle, { theta: '-30' });
near(Number(newAngle.row.phase), phaseFromPath(3.1, 2000, -30));
near(Number(newAngle.row.radius), 2000 * Math.tan(Math.PI / 6));
const pasted = change(custom, { pitch: '50' }, 3.1, 2000, 'pitch', new Set(['phase', 'pitch', 'radius']));
assert.deepEqual(pair(pasted), pair(custom));
assert.deepEqual(pair(change(pasted, { pitch: '40' })), pair(initial));
console.log('Passed: manual phase and distance, reset, paste, mode switch and saved overrides.');

// Moving one of six equal beams rotates just its phasor. Compare with the
// superposition at the wafer origin, where all six initially add in phase.
const others = defaultRows().slice(1).map(row => waveFromRow(linkRow(row, 3.1, 2000, 'pitch'), 3.1));
for (const [nm, degrees, intensity] of [[-10, -90, 26], [10, 90, 26], [20, 180, 16], [40, 0, 36], [1000, 0, 36]]) {
  const radius = String(Number(initial.row.radius) + nm / 1000);
  const moved = change(change(initial, { phase: '17' }), { radius });
  near(Number(moved.row.phase), (Number(initial.row.phase) + degrees) % 360);
  assert.equal(moved.row.manualPhase, undefined);
  const wave = waveFromRow(moved.row, 3.1);
  near(superpositionAt(0, 0, 0, [wave, ...others]).intensity, intensity);
  assert.deepEqual(change(moved, {}), moved);
  assert.deepEqual(updateRow({ ...moved.row, phase: initial.row.phase }, 3.1, 2000, 'pitch'), moved);
  assert.deepEqual(change(change(moved, { phase: '17' }), { phase: '' }), initial);
}
for (const theta of [-30, 0, 30]) {
  const base = updateRow({ theta: String(theta), azimuth: '120', efficiency: '1' }, 20, 2000, 'wave');
  const moved = change(base, { radius: String(Number(base.row.radius) + .010) });
  const shift = Number(moved.row.phase) - Number(base.row.phase);
  near((shift + 360) % 360, theta === 0 ? 0 : 90);
  const rephased = change(base, { phase: String(Number(base.row.phase) + 90) });
  near(Number(rephased.row.radius) - Number(base.row.radius), theta === 0 ? 0 : .010);
  if (theta === 0) assert.equal(change(rephased, { radius: '1' }).row.phase, rephased.row.phase);
}
// Anchor the closest solution to the start of the edit, not to each digit.
const displaced = change(initial, { radius: '155.507591787' });
let typing = displaced;
for (const phase of ['1', '11', '112', '112.345222565']) {
  typing = updateRow({ ...typing.row, phase }, 3.1, 2000, 'pitch', typing, undefined, displaced.row.radius);
}
near(Number(typing.row.radius), 155.497591787, 1e-10);
assert.equal(change(typing, { phase: '472.345222565' }).row.radius, typing.row.radius);
near(Number(change(zeroRadius, { phase: String(Number(zeroRadius.row.phase) - 90) }).row.radius), .030);
console.log('Passed: grating translation, phase periodicity, signed angles and six-wave intensity.');

// An existing formula is not a simultaneous edit when the geometry changes.
for (const field of ['phase', 'radius']) {
  const variables = new Set([field]);
  const supplied = { ...initial.row, [field]: field === 'phase' ? '180' : '155.5' };
  const manual = reconcileRow(supplied, 3.1, 2000, 'pitch', initial, { edits: variables, variables }).state;
  const unchanged = reconcileRow(manual.row, 3.1, 2000, 'pitch', manual, { edits: new Set(['azimuth']), variables });
  assert.deepEqual(pair(unchanged.state), pair(manual));
  assert.equal(unchanged.reset.size, 0);
  const fresh = linkRow(initial.row, 3.1, 1500, 'pitch');
  for (const value of [manual.row[field], fresh[field]]) {
    const { state, reset } = reconcileRow({ ...manual.row, [field]: value }, 3.1, 1500, 'pitch', manual,
      { edits: new Set(), variables });
    assert.deepEqual(pair(state), [fresh.phase, fresh.radius]);
    assert.deepEqual(reset, new Set(['phase', 'radius']));
  }
  const other = field === 'phase' ? 'radius' : 'phase';
  const cleared = reconcileRow({ ...manual.row, [other]: '' }, 3.1, 2000, 'pitch', manual,
    { edits: new Set([other]), variables });
  assert.deepEqual(pair(cleared.state), pair(initial));
  assert.ok(cleared.reset.has(field));
}

// A toggle alone preserves placement. Editing the newly active driver must
// work even when the former driver was still controlling a slider sweep.
const switched = reconcileRow({ ...custom.row, theta: '8' }, 3.1, 2000, 'wave', custom,
  { edits: new Set(['theta']), variables: new Set(['pitch']) });
const expected = linkRow({ theta: '8' }, 3.1, 2000, 'wave');
assert.deepEqual(pair(switched.state), [expected.phase, expected.radius]);
assert.ok(switched.reset.has('pitch'));
const invalidDraft = { ...custom, row: { ...custom.row, pitch: '' } };
const repaired = reconcileRow(initial.row, 3.1, 2000, 'pitch', invalidDraft, { edits: new Set(['pitch']) });
assert.ok(repaired.reset.has('phase') && repaired.reset.has('radius'));
console.log('Passed: formula resets, equal-value collisions, clearing, driver switches and invalid draft recovery.');
