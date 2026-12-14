import assert from 'node:assert/strict';
import { wavelengthSamples, sourcePhases, fillSnapshot, fillSpectralIntensity, fillExposure, spectrumFor } from '../dist/spectrum.js';

const tau = 2 * Math.PI, c = 299792458, rad = Math.PI / 180;
const bounds = { x: 3.2, y: -7.1, width: 74 }, width = 9, height = 5;
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
const base = { wavelength: 9, theta: 16, azimuth: 37, phase: 23, amplitude: .8 };
const waves = [base, { ...base, theta: -16, phase: -72 },
  { ...base, theta: 31, azimuth: 113, amplitude: .55 }, { ...base, theta: 0, phase: 463 }];
const buffer = () => new Float64Array(width * height);
const real = buffer(), imaginary = buffer();

// Independent reference: sum every wavelength and diffraction order at one point.
function check(samples, gap, time) {
  const phases = sourcePhases(samples, 42);
  assert.equal(phases.length, samples.length);
  assert.deepEqual(phases, sourcePhases(samples, 42));
  assert.ok(phases.every(p => p >= 0 && p < tau));
  if (samples.length === 1) assert.equal(phases[0], 0);
  else assert.notDeepEqual(phases, sourcePhases(samples, 43));
  fillSnapshot(real, imaginary, width, height, bounds, waves, gap, samples, phases, time);
  for (let i = 0; i < real.length; i++) {
    const x = bounds.x + bounds.width * ((i % width + .5) / width - .5);
    const y = bounds.y + bounds.width * (.5 - (Math.floor(i / width) + .5) / height);
    let re = 0, im = 0;
    samples.forEach(({ wavelength, weight }, j) => {
      const source = phases[j] - tau * c * time / (wavelength * 1e-9);
      for (const w of waves) {
        const k = tau * Math.sin(w.theta * rad) / w.wavelength;
        const kz = l => Math.sqrt((tau / l) ** 2 - k ** 2);
        const transverse = k * (x * Math.cos(w.azimuth * rad) + y * Math.sin(w.azimuth * rad));
        const angle = source + w.phase * rad + transverse + gap * 1000 * (kz(wavelength) - kz(w.wavelength));
        re += Math.sqrt(weight) * w.amplitude * Math.cos(angle);
        im += Math.sqrt(weight) * w.amplitude * Math.sin(angle);
      }
    });
    near(real[i], re);
    near(imaginary[i], im);
  }
}

for (const samples of [wavelengthSamples(9, 0, 11), wavelengthSamples(9, .5, 1),
  wavelengthSamples(9, .5, 8), wavelengthSamples(9, .5, 17)]) {
  for (const time of [0, 7e-18, 3.7e-16]) check(samples, 142, time);
  check(samples, 0, 2.1e-17);
}

// 8 and 10 nm complete five and four cycles respectively over 40 nm / c.
// Uniform samples over this interval cancel all beat and second-harmonic terms.
const pair = [{ wavelength: 8, weight: .35 }, { wavelength: 10, weight: .65 }];
const phases = sourcePhases(pair, 67), count = 32;
const power = buffer(), realSquared = buffer(), expected = buffer();
fillSpectralIntensity(expected, width, height, bounds, waves, 23, pair);
for (let j = 0; j < count; j++) {
  fillSnapshot(real, imaginary, width, height, bounds, waves, 23, pair, phases, j * 40e-9 / (c * count));
  for (let i = 0; i < real.length; i++) {
    power[i] += (real[i] ** 2 + imaginary[i] ** 2) / count;
    realSquared[i] += real[i] ** 2 / count;
  }
}
expected.forEach((value, i) => {
  near(power[i], value);
  near(2 * realSquared[i], value);
});
console.log('Passed: deterministic spectral phases, complex broadband snapshots and exact period averages.');

// Check both the general exposure and the shortcuts for equal pitch and zero gap.
for (const [rows, gap] of [[waves, 23], [waves.slice(0, 2), 23], [waves, 0]]) {
  const spectrum = spectrumFor(rows, base.wavelength, 3, 51, gap);
  const result = buffer();
  fillExposure(result, buffer(), width, height, bounds, rows, gap, spectrum);
  fillSpectralIntensity(expected, width, height, bounds, rows, gap, spectrum.samples);
  result.forEach((value, i) => near(value, expected[i]));
}
