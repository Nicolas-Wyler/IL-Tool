import assert from 'node:assert/strict';
import { wavelengthSamples, fillSpectralIntensity, spectrumFor, coherenceLengthNm } from '../dist/spectrum.js';

const near = (a, b, tol = 1e-10) => assert.ok(Math.abs(a - b) < tol, `${a} != ${b}`);
const lambda = 12, fwhm = .6, center = [{ wavelength: lambda, weight: 1 }];
assert.deepEqual(wavelengthSamples(lambda, 0, 57), center);
assert.deepEqual(wavelengthSamples(lambda, fwhm, 1), center);

// First zero of sinc² in units of the full width at half power.
const halfSpan = 1.128804569142956 * fwhm;
for (const n of [4, 15, 257]) {
  const grid = wavelengthSamples(lambda, fwhm, n);
  assert.equal(grid.length, n);
  near(grid.reduce((sum, s) => sum + s.weight, 0), 1);
  const expected = Array.from({ length: n }, (_, i) => {
    const x = Math.PI * ((2 * i + 1) / n - 1);
    return x === 0 ? 1 : (Math.sin(x) / x) ** 2;
  });
  const norm = expected.reduce((sum, v) => sum + v, 0);
  grid.forEach(({ wavelength, weight }, i) => {
    const u = (2 * i + 1) / n - 1;
    near(wavelength, lambda + halfSpan * u);
    assert.ok(weight > 0);
    near(weight, grid[n - 1 - i].weight);
    near(weight, expected[i] / norm);
  });
}

// Independent pointwise reference. A fixed grating preserves transverse k.
// Coherently sum each wavelength's waves, then average their intensities.
function direct(x, y, waves, gapUm, samples) {
  const rad = Math.PI / 180, tau = 2 * Math.PI;
  let intensity = 0;
  for (const { wavelength, weight } of samples) {
    let real = 0, imag = 0;
    for (const w of waves) {
      const k = tau * Math.sin(w.theta * rad) / w.wavelength;
      const kz = l => Math.sqrt((tau / l) ** 2 - k ** 2);
      const p = k * (x * Math.cos(w.azimuth * rad) + y * Math.sin(w.azimuth * rad))
        + w.phase * rad + gapUm * 1000 * (kz(wavelength) - kz(w.wavelength));
      real += w.amplitude * Math.cos(p);
      imag += w.amplitude * Math.sin(p);
    }
    intensity += weight * (real ** 2 + imag ** 2);
  }
  return intensity;
}

const bounds = { x: -13.2, y: 4.6, width: 120 }, width = 11, height = 6;
function check(waves, gap, samples) {
  const out = new Float64Array(width * height).fill(NaN);
  fillSpectralIntensity(out, width, height, bounds, waves, gap, samples);
  out.forEach((value, index) => {
    const x = bounds.x + ((index % width + .5) / width - .5) * bounds.width;
    const y = bounds.y + (.5 - (Math.floor(index / width) + .5) / height) * bounds.width;
    assert.ok(value >= 0);
    near(value, direct(x, y, waves, gap, samples), 1e-8);
  });
}

const a = { wavelength: lambda, amplitude: .8, azimuth: 13, theta: 22, phase: -42 };
const b = { ...a, theta: -22, phase: 47 };
const c = { ...a, azimuth: 103, theta: 11, amplitude: .4, phase: 133 };
const d = { ...c, azimuth: 283, phase: 315 };
const band = wavelengthSamples(lambda, fwhm, 127);
check([], 500, band);
check([a], 500, band);
check([a, { ...a, phase: a.phase + 180 }], 500, band);
check([a, b], 500, band);
const mixed = [a, b, c, d, { ...a, theta: 0, amplitude: .3 }];
check(mixed, 500, center);
check(mixed, 0, band);
check(mixed, 3.75, band);
check(mixed, 500, band);
check(mixed, 12, [{ wavelength: 11.6, weight: .3 }, { wavelength: 12.1, weight: .7 }]);
console.log('Passed: sinc² sampling, fixed-mask phase, weighted spectral intensity and cancellation.');

assert.equal(coherenceLengthNm(10, 4), 250);
assert.equal(coherenceLengthNm(10, 0), Infinity);
assert.ok(Number.isNaN(coherenceLengthNm(10, -1)));
assert.ok(Number.isNaN(coherenceLengthNm(0, 1)));
assert.ok(spectrumFor(mixed, lambda, 90, 51, 10).error);
assert.ok(spectrumFor([{ ...a, theta: 85 }], lambda, 4, 51, 10).error);
assert.equal(spectrumFor([a, b], lambda, 4, 257, 500).needsAverage, false);
assert.equal(spectrumFor(mixed, lambda, 0, 257, 500).needsAverage, false);
assert.equal(spectrumFor(mixed, lambda, 4, 1, 500).needsAverage, false);
const profile = spectrumFor(mixed, lambda, 5, 127, 500);
assert.equal(profile.needsAverage, true);
assert.ok(profile.minSamples > 127);
assert.deepEqual(profile.samples, band);
