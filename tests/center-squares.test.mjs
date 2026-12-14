import assert from 'node:assert/strict';
import { fillCenterSquares, footprintSquare } from '../dist/center-squares.js';
import { rowGeometry } from '../dist/grating-geometry.js';
import { gratingAzimuth } from '../dist/linked-rows.js';
import { wavelengthSamples } from '../dist/spectrum.js';

const size = 101;
function image(squares, bounds = { width: 100, x: 0, y: 0 }, normalize = false) {
  const data = new Uint8ClampedArray(size * size * 4);
  fillCenterSquares(data, size, size, bounds, squares, normalize);
  return (u, v) => {
    const x = Math.round(((u - bounds.x) / bounds.width + .5) * size - .5);
    const y = Math.round((.5 - (v - bounds.y) / bounds.width) * size - .5);
    return data[(y * size + x) * 4];
  };
}
const square = (azimuth, efficiency) => ({ width: 40, azimuth, efficiency });
const pair = [square(0, .25), square(45, .75)];
const sample = image(pair);
assert.equal(sample(0, 0), 128);
assert.equal(sample(18, 18), 32);
assert.equal(sample(25, 0), 96);
assert.equal(sample(40, 0), 0);
assert.equal(image([square(0, .5), square(45, 1.5), square(0, -.1)])(0, 0), 128);
assert.equal(image([square(0, .5), square(45, 0)])(0, 0), 64);
assert.equal(image([square(0, .1), square(45, .3)])(0, 0), 51);
assert.equal(image([])(0, 0), 0);
const panned = image([square(0, 1)], { width: 50, x: 30, y: 0 });
assert.equal(panned(10, 0), 255);
assert.equal(panned(40, 0), 0);
const displaced = image([pair[0], { ...square(90, .75), center: { x: 30, y: -15 } }]);
assert.equal(displaced(0, 0), 32);
assert.equal(displaced(15, -10), 128);
assert.equal(displaced(30, -30), 96);
assert.equal(displaced(30, 20), 0);

const normalized = image(pair, undefined, true);
assert.equal(normalized(0, 0), 255);
assert.equal(normalized(18, 18), 64);
assert.equal(normalized(25, 0), 191);
const crop = { width: 20, x: 0, y: 0 };
assert.equal(image([square(0, .1)], crop, true)(0, 0), 255);
assert.equal(image([square(0, 0)], crop, true)(0, 0), 0);
// In this crop the nonzero background is the minimum plotted intensity.
const partial = image([pair[0], { ...square(0, .25), center: { x: 20, y: 0 } }], crop, true);
assert.equal(partial(-5, 0), 0);
assert.equal(partial(5, 0), 255);

// Project each pixel back to the mask separately at each wavelength.
const lambda = 12, side = 11, cols = 71, lines = 53;
const bounds = { width: 73, x: 3.1, y: -4.7 };
const theta = pitch => String(Math.asin(lambda / pitch) * 180 / Math.PI);
const rows = [
  { pitch: '28', theta: theta(-28), azimuth: '-32', efficiency: .41 },
  { pitch: '21', theta: theta(21), azimuth: '63', efficiency: .73, manualRadius: true, radius: '83' },
  { pitch: '', theta: '0', azimuth: '140', efficiency: .19 }
];
function footprint(row, gap, samples) {
  const azimuth = gratingAzimuth(row);
  const layout = rowGeometry(row, lambda, gap, side, azimuth);
  return footprintSquare(layout, side, azimuth, row.efficiency, gap, samples);
}
for (const [fwhm, count, gap] of [[0, 17, 110], [3, 1, 110], [3, 8, 110], [3, 29, 110], [3, 12, 0]]) {
  const samples = wavelengthSamples(lambda, fwhm, count);
  const squares = rows.map(row => footprint(row, gap, samples));
  const data = new Uint8ClampedArray(cols * lines * 4);
  const { intensity } = fillCenterSquares(data, cols, lines, bounds, squares);
  assert.ok(intensity instanceof Float64Array);
  assert.equal(intensity.length, cols * lines);
  intensity.forEach((value, i) => {
    const x = bounds.x + bounds.width * ((i % cols + .5) / cols - .5);
    const y = bounds.y + bounds.width * (.5 - (Math.floor(i / cols) + .5) / lines);
    let expected = 0;
    for (const row of rows) {
      const angle = Number(row.azimuth) * Math.PI / 180, sign = row.theta > 0 ? -1 : 1;
      const u = sign * (x * Math.cos(angle) + y * Math.sin(angle));
      const v = y * Math.cos(angle) - x * Math.sin(angle);
      if (Math.abs(v) > side / 2) continue;
      const travel = l => gap * Math.tan(Math.asin(l / (row.pitch || Infinity)));
      const radius = row.manualRadius ? Number(row.radius) : travel(lambda);
      for (const { wavelength, weight } of samples) {
        if (Math.abs(u + travel(wavelength) - radius) <= side / 2) expected += row.efficiency * weight;
      }
    }
    assert.ok(Math.abs(value - expected) < 1e-12, `pixel ${i}, ${count} samples: ${value} != ${expected}`);
    assert.ok(Math.abs(data[i * 4] - 255 * expected / rows.length) <= .500000001);
  });
}

// One µm per pixel, integer side length and no clipping give an exact area integral.
const axis = { ...rows[0], azimuth: '0' };
const data = new Uint8ClampedArray(size * size * 4);
for (const count of [1, 12, 257]) {
  const square = footprint(axis, 110, wavelengthSamples(lambda, 3, count));
  const { intensity } = fillCenterSquares(data, size, size, { width: size, x: .15, y: -.17 }, [square], true);
  assert.ok(Math.abs(intensity.reduce((sum, v) => sum + v) - side ** 2 * axis.efficiency) < 1e-10);
}
console.log('Passed: fixed and normalized brightness, spectral footprint projection, signed rotations and integrated power.');
