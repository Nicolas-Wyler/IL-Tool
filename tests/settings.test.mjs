import assert from 'node:assert/strict';
import { serializeSettings, parseSettings, polarizationSettings, projectFingerprint, projectFilename } from '../dist/settings.js';
const state = {
  schemaVersion: 3, autoFramingVersion: 1, paletteVersion: 1, presetVersion: '2026-10-22-unified-screenshot',
  editMode: 'pitch', wavelength: '13.51234567890123', workingDistance: '2000', gratingWidth: '80',
  rows: [{ theta: '-31.123456789', phase: '722.123456789', pitch: '27.123456789', efficiency: '.35', azimuth: '-999.75', radius: '1207.123456789', color: '#123abc', selected: true, angleSign: -1 }],
  view: 'realSquared', fieldViewport: { zoom: 3.125, x: -12.75, y: 17.321 },
  layoutViewport: { zoom: 10, x: 500, y: -777 }, timeSeconds: 1.23456789e-16, playbackSpeed: .125, running: true
};
assert.deepEqual(parseSettings(serializeSettings(state)), state);
assert.deepEqual(parseSettings(serializeSettings({ ...state, rows: [], running: false })), { ...state, rows: [], running: false });
for (const invalid of ['{}', 'no json', JSON.stringify({ format:'Other', version:1, settings:state }),
  JSON.stringify({ format:'IL Tool', version:2, settings:state }),
  JSON.stringify({ format:'IL Tool', version:1, settings:{ ...state, fieldViewport:{ zoom:0, x:0, y:0 } } }),
  JSON.stringify({ format:'IL Tool', version:1, settings:{ ...state, rows:[{ ...state.rows[0], theta:'NaN' }] } })]) {
  assert.throws(() => parseSettings(invalid), /Invalid IL Tool/);
}
console.log('Passed: full settings round trip preserves raw precision, rows, colors, selection, mode, cameras, time, speed and playback; invalid files rejected.');

const project = { ...state, projectName: 'My mask', exportResolution: 1024 };
assert.equal(parseSettings(serializeSettings(project)).exportResolution, 1024);
for (const exportResolution of [0, -1, 1.5, 4097, '640']) assert.throws(() => parseSettings(JSON.stringify({format:'IL Tool',version:1,settings:{...project,exportResolution}})));
assert.equal(parseSettings(serializeSettings(project)).projectName, 'My mask');
assert.equal(projectFilename(''), 'Untitled.iltool');
assert.equal(projectFilename('My mask'), 'My mask.iltool');
assert.equal(projectFilename('A/B'), 'A-B.iltool');
assert.equal(projectFingerprint(project), projectFingerprint({ ...project, timeSeconds:99, running:false, selectionMode:true, rows:project.rows.map(row=>({...row,selected:false})) }));
assert.notEqual(projectFingerprint(project), projectFingerprint({ ...project, wavelength:'9' }));
assert.notEqual(projectFingerprint(project), projectFingerprint({ ...project, projectName:'Renamed' }));
assert.equal(parseSettings(serializeSettings({ ...project, projectSavedFingerprint:'internal' })).projectSavedFingerprint, undefined);
const manual = { ...project, rows: project.rows.map(row => ({ ...row, manualColor:true, manualPhase:true, manualRadius:true })) };
assert.deepEqual(parseSettings(serializeSettings(manual)), manual);
for (const flag of ['manualColor', 'manualPhase', 'manualRadius']) {
  assert.throws(() => serializeSettings({ ...manual, rows: manual.rows.map(row => ({ ...row, [flag]: 'true' })) }));
}

const sweep = { ...project, varValue: 0, gratingWidth: '80+20*var',
  rows: project.rows.map(row => ({ ...row, phase: '360*(var-0.5)', efficiency: '1-var/2' })) };
assert.deepEqual(parseSettings(serializeSettings(sweep)), sweep);
for (const varValue of [-.01, 1.01, null, '0']) assert.throws(() => serializeSettings({ ...sweep, varValue }));
assert.throws(() => serializeSettings({ ...sweep, gratingWidth: 'var+foo' }));

assert.equal(projectFingerprint(sweep), projectFingerprint({ ...sweep, sweepPositions: 100 }));
assert.notEqual(projectFingerprint(sweep), projectFingerprint({ ...sweep, sweepPositions: 1 }));
for (const sweepPositions of [1, 2, 100, 10001]) {
  const configured = { ...sweep, sweepPositions };
  assert.deepEqual(parseSettings(serializeSettings(configured)), configured);
}
for (const sweepPositions of [0, 1.5, 10002, '10', null]) {
  assert.throws(() => serializeSettings({ ...sweep, sweepPositions }));
}

const broadband = { ...sweep, spreadPercent: '4*var', wavelengthSamples: 181 };
assert.deepEqual(parseSettings(serializeSettings(broadband)), broadband);
assert.equal(projectFingerprint(project), projectFingerprint({ ...project, spreadPercent: '0', wavelengthSamples: 257 }));
assert.notEqual(projectFingerprint(project), projectFingerprint({ ...project, spreadPercent: '0.5' }));
assert.notEqual(projectFingerprint(project), projectFingerprint({ ...project, wavelengthSamples: 7 }));
for (const wavelengthSamples of [0, 2.5, 10002, '257', null]) {
  assert.throws(() => serializeSettings({ ...project, wavelengthSamples }));
}
for (const spreadPercent of [4, 'bad', null]) assert.throws(() => serializeSettings({ ...project, spreadPercent }));

assert.equal(projectFingerprint(project), projectFingerprint({ ...project, phaseSeed: 35 }));
assert.notEqual(projectFingerprint(broadband), projectFingerprint({ ...broadband, phaseSeed: 3 }));
for (const phaseSeed of [0, 45, 4294967295]) {
  const seeded = { ...broadband, phaseSeed };
  assert.deepEqual(parseSettings(serializeSettings(seeded)), seeded);
}
for (const phaseSeed of [-1, .5, 4294967296, '35', null]) assert.throws(() => serializeSettings({ ...project, phaseSeed }));

const vector = { ...broadband, incidentPolarization: 'horizontal', fieldComponent: 'z', combineReal: true, normalizeBrightness: true,
  rows: broadband.rows.map(r => ({ ...r, efficiencyTE: '.1+var/2' })) };
assert.deepEqual(parseSettings(serializeSettings(vector)), vector);
assert.equal(projectFingerprint(broadband), projectFingerprint({ ...broadband, incidentPolarization: 'vertical',
  fieldComponent: 'y', combineReal: false, rows: broadband.rows.map(r => ({ ...r, efficiencyTE: r.efficiency })) }));
assert.notEqual(projectFingerprint(vector), projectFingerprint({ ...vector, incidentPolarization: 'vertical' }));
for (const [mode, polarizationAngle, ellipticity] of [
  [undefined, '90', '0'], ['vertical', '90', '0'], ['horizontal', '0', '0'],
  ['diagonal', '45', '0'], ['diagonal-minus', '-45', '0'], ['circular', '0', '1']
]) {
  const saved = mode === undefined ? broadband : { ...vector, incidentPolarization: mode };
  assert.deepEqual(parseSettings(serializeSettings(saved)), saved);
  const migrated = polarizationSettings(saved);
  assert.deepEqual(migrated, { incidentPolarization: 'custom', polarizationAngle, ellipticity });
  assert.equal(projectFingerprint({ ...saved, ...migrated }), projectFingerprint(saved));
}
const polarization = { incidentPolarization: 'custom', polarizationAngle: '90*var', ellipticity: '2*var-1' };
assert.equal(projectFingerprint(vector), projectFingerprint({ ...vector, normalizeMask: false }));
assert.notEqual(projectFingerprint(vector), projectFingerprint({ ...vector, normalizeMask: true }));
const custom = { ...vector, ...polarization, normalizeMask: true };
assert.deepEqual(parseSettings(serializeSettings(custom)), custom);
assert.deepEqual(polarizationSettings(custom), polarization);
for (const key of ['polarizationAngle', 'ellipticity']) {
  assert.notEqual(projectFingerprint(custom), projectFingerprint({ ...custom, [key]: '0' }));
  for (const bad of [0, false, null, ['0'], 'bad+var']) {
    assert.throws(() => serializeSettings({ ...custom, [key]: bad }), /Invalid IL Tool/);
  }
}
for (const bad of [{ fieldComponent: 'combined' }, { incidentPolarization: 'unknown' }, { incidentPolarization: ['vertical'] }, { combineReal: 1 }, { normalizeBrightness: 'yes' }, { normalizeMask: 1 },
  { rows: vector.rows.map(r => ({ ...r, efficiencyTE: 'bad' })) }]) {
  assert.throws(() => serializeSettings({ ...vector, ...bad }));
}
