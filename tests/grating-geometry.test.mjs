import assert from 'node:assert/strict';
import { pathLengthUm, gratingSquare, rowGeometry } from '../dist/grating-geometry.js';
import { maskBounds } from '../dist/framing.js';
import { normalizeGratingState } from '../dist/gratings.js';
import { wavelengthSamples } from '../dist/spectrum.js';

const parameters = { wavelengthNm: 20, pitchNm: 64, workingDistanceUm: 2000, widthUm: 80, azimuthDeg: 0 };
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);
const expectedRadius = 20 * 2000 / Math.sqrt(64 ** 2 - 20 ** 2);
for (const azimuthDeg of [0, 45, 90, 180, -90, 450]) {
  const square = gratingSquare({ ...parameters, azimuthDeg });
  near(square.r, expectedRadius);
  near(Math.hypot(square.center.x, square.center.y), expectedRadius);
  near(square.center.x, expectedRadius * Math.cos(azimuthDeg * Math.PI / 180));
  near(square.center.y, expectedRadius * Math.sin(azimuthDeg * Math.PI / 180));
  const { corners } = square;
  near(corners.reduce((sum, point) => sum + point.x, 0) / 4, square.center.x);
  near(corners.reduce((sum, point) => sum + point.y, 0) / 4, square.center.y);
  for (let i = 0; i < 4; i++) {
    const next = corners[(i + 1) % 4];
    near(Math.hypot(next.x - corners[i].x, next.y - corners[i].y), 80);
  }
  near(corners[1].x - corners[0].x, 80 * Math.cos(azimuthDeg * Math.PI / 180));
  near(corners[1].y - corners[0].y, 80 * Math.sin(azimuthDeg * Math.PI / 180));
}
near(gratingSquare({ ...parameters, workingDistanceUm: 1000 }).r, expectedRadius / 2);
near(gratingSquare({ ...parameters, workingDistanceUm: 0 }).r, 0);
assert.equal(gratingSquare({ ...parameters, pitchNm: 20 }), null);
assert.equal(gratingSquare({ ...parameters, pitchNm: 19 }), null);
assert.equal(gratingSquare({ ...parameters, widthUm: 0 }), null);
assert.equal(gratingSquare({ ...parameters, azimuthDeg: NaN }), null);

const row = { pitch: '64', gratingAzimuth: 90, radius: '0', manualRadius: true };
const layout = r => rowGeometry(r, 20, 2000, 80, r.gratingAzimuth);
const automatic = layout({ ...row, manualRadius: false });
near(automatic.grating.center.y, expectedRadius);
near(automatic.footprint.center.y, 0);
near(layout(row).grating.center.y, 0);
near(layout(row).footprint.center.y, -expectedRadius);
near(maskBounds([row], 20, 2000, 80).minY, -expectedRadius - 40);
const moved = { ...row, radius: '1000.125' };
near(layout(moved).grating.center.y, 1000.125);
near(layout(moved).footprint.center.y, 1000.125 - expectedRadius);
near(maskBounds([moved], 20, 2000, 80).maxY, 1040.125);
assert.equal(layout({ ...row, radius: '-1' }), null);
assert.equal(layout({ ...row, radius: '' }), null);
assert.equal(layout({ ...row, pitch: '19' }), null);

// The longest wavelength travels farthest beyond the nominal overlap.
const samples = wavelengthSamples(20, 5, 12);
const farthest = 2000 * Math.tan(Math.asin(samples.at(-1).wavelength / 64));
for (const manualRadius of [false, true]) {
  const source = { ...row, manualRadius, gratingAzimuth: -35, efficiency: .45 };
  const extent = maskBounds([source], 20, 2000, 80, samples);
  const radius = manualRadius ? 0 : expectedRadius;
  const c = Math.cos(35 * Math.PI / 180), s = Math.sin(35 * Math.PI / 180);
  const half = 40 * (c + s);
  near(extent.minX, (radius - farthest) * c - half);
  near(extent.maxY, (farthest - radius) * s + half);
  near(extent.maxX, radius * c + half);
  near(extent.minY, -radius * s - half);
}

const legacy = normalizeGratingState({ schemaVersion: 2, rows: [['64', '1', '45']], fields: ['2000', '80', '100'] });
assert.equal(legacy.fields[2], '2000');
const custom = normalizeGratingState({ schemaVersion: 2, rows: [], fields: ['2000', '80', '2000000'] });
assert.equal(custom.fields[2], '2000');
const current = { schemaVersion: 3, rows: [['120', '.5', '-450']], fields: ['1500', '60', '3000'] };
assert.deepEqual(normalizeGratingState(current), current);
const colored = { ...current, rows: [['120', '.5', '-450', '#23abff']], viewport: { zoom: 2, x: 100, y: -50 } };
assert.deepEqual(normalizeGratingState(colored), colored);
console.log('Passed: radial offset, nm/µm units, azimuth and rotation, side lengths, invalid diffraction orders, and view-unit migration.');

assert.equal(pathLengthUm(4, 3), 5);
assert.equal(pathLengthUm(2000, 0), 2000);
assert.ok(Number.isNaN(pathLengthUm(-1, 0)));
