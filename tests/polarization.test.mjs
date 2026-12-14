import assert from 'node:assert/strict';
import { waveFromRow } from '../dist/linked-rows.js';
import { spectrumFor, fillExposure, fillSnapshot, sourcePhases, fieldVector, fillRealSquared } from '../dist/spectrum.js';

const lambda = 10, tau = 2 * Math.PI, rad = Math.PI / 180, time = 6.1e-17;
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
const row = (theta, azimuth, phase, tm, te) => ({
  theta: String(theta), azimuth: String(azimuth), phase: String(phase),
  efficiency: String(tm), efficiencyTE: String(te)
});
const mixed = [row(27, 13, 7, .81, .4), row(-27, -43, -62, .1, .72),
  row(39, 137, 92, .32, 0), row(0, 68, 373, 0, .41)];
const width = 7, height = 4, bounds = { x: 3, y: -1.6, width: 69 };
const buffer = () => new Float64Array(width * height);

// Independent global Cartesian field for one grating and one wavelength.
function vector(r, incident, l) {
  const a = r.azimuth * rad, x = Math.cos(a), y = Math.sin(a);
  const sin = Math.sin(r.theta * rad) * l / lambda, cos = Math.sqrt(1 - sin ** 2);
  const s = Math.sqrt(r.efficiencyTE) * (incident === 'horizontal' ? -y : x);
  const p = Math.sqrt(r.efficiency) * (incident === 'horizontal' ? x : y);
  return [p * cos * x - s * y, p * cos * y + s * x, -p * sin];
}

function check(rows, incident, gap, spread) {
  const waves = rows.map(r => waveFromRow(r, lambda, incident));
  waves.forEach((w, i) => near(w.amplitude, Math.hypot(...vector(rows[i], incident, lambda))));
  const spectrum = spectrumFor(waves, lambda, spread, 63, gap);
  const phases = sourcePhases(spectrum.samples, 18), intensity = buffer(), expected = buffer();
  const total = buffer(), sumRealSquared = buffer();
  fillRealSquared(total, buffer(), buffer(), width, height, bounds, waves, gap, spectrum.samples, phases, time);
  fillExposure(intensity, buffer(), width, height, bounds, waves, gap, spectrum);
  for (const wave of waves) {
    for (const { wavelength: l } of spectrum.samples) {
      const [x, y, z] = fieldVector(wave, l);
      const sin = Math.sin(wave.theta * rad) * l / lambda, a = wave.azimuth * rad;
      near(sin * (x * Math.cos(a) + y * Math.sin(a)) + Math.sqrt(1 - sin ** 2) * z, 0);
    }
  }
  for (const [axis, component] of ['x', 'y', 'z'].entries()) {
    const real = buffer(), imaginary = buffer();
    fillSnapshot(real, imaginary, width, height, bounds, waves, gap, spectrum.samples, phases, time, component);
    for (let i = 0; i < real.length; i++) {
      const x = bounds.x + bounds.width * ((i % width + .5) / width - .5);
      const y = bounds.y + bounds.width * (.5 - (Math.floor(i / width) + .5) / height);
      let re = 0, im = 0;
      spectrum.samples.forEach(({ wavelength: l, weight }, j) => {
        let u = 0, v = 0;
        for (const r of rows) {
          const k = tau * Math.sin(r.theta * rad) / lambda;
          const kz = w => Math.sqrt((tau / w) ** 2 - k ** 2);
          const phi = r.phase * rad + k * (x * Math.cos(r.azimuth * rad) + y * Math.sin(r.azimuth * rad))
            + gap * 1000 * (kz(l) - kz(lambda)) + phases[j] - tau * 299792458 * time / (l * 1e-9);
          const amplitude = vector(r, incident, l)[axis];
          u += amplitude * Math.cos(phi);
          v += amplitude * Math.sin(phi);
        }
        expected[i] += weight * (u ** 2 + v ** 2);
        re += Math.sqrt(weight) * u;
        im += Math.sqrt(weight) * v;
      });
      sumRealSquared[i] += re ** 2;
      near(real[i], re);
      near(imaginary[i], im);
    }
  }
  total.forEach((value, i) => near(value, sumRealSquared[i]));
  intensity.forEach((value, i) => near(value, expected[i]));
}

for (const incident of ['vertical', 'horizontal']) {
  check(mixed, incident, 9, 0);
  check(mixed, incident, 9, 6);
  check(mixed, incident, 0, 6);
  check(mixed.slice(0, 2), incident, 9, 6);

  // The two pixel centers sample x=0 and one half fringe. TM swaps peaks
  // and troughs beyond 45°, so test the signed modulation as well.
  for (const theta of [23, 45, 59]) {
    const pair = [0, 180].map(a => waveFromRow(row(theta, a, 0, 1, 1), lambda, incident));
    const side = lambda / (2 * Math.sin(theta * rad)), out = new Float64Array(2);
    fillExposure(out, new Float64Array(2), 2, 1, { x: side / 4, y: 0, width: side }, pair, 2, spectrumFor(pair, lambda, 0, 1, 2));
    near(out[0] + out[1], 4);
    near((out[0] - out[1]) / 4, incident === 'vertical' ? 1 : Math.cos(2 * theta * rad));
  }
}
// At the origin a local TE wave and a rotated TM wave overlap along y.
const cross = [row(15, 0, 0, 0, 1), row(15, 90, 0, 1, 0)].map(r => waveFromRow(r, lambda, 'vertical'));
const out = new Float64Array(1);
fillExposure(out, new Float64Array(1), 1, 1, { x: 0, y: 0, width: 1 }, cross, 0, spectrumFor(cross, lambda, 0, 1, 0));
near(out[0], 2 + 2 * Math.cos(15 * rad));
console.log('Passed: vector snapshots, broadband exposure, signed TE/TM projections and fringe visibility.');
