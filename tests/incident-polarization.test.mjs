import assert from 'node:assert/strict';
import { waveFromRow } from '../dist/linked-rows.js';
import { spectrumFor, fillSnapshot, fillExposure, fillRealSquared, sourcePhases } from '../dist/spectrum.js';

const lambda = 11, rad = Math.PI / 180, c = 299792458, time = 8.2e-17;
const width = 5, height = 3, bounds = { x: -5.4, y: 7, width: 59 };
const buffer = () => new Float64Array(width * height);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
const row = (theta, azimuth, phase, tm, te) => ({
  theta: String(theta), azimuth: String(azimuth), phase: String(phase),
  efficiency: String(tm), efficiencyTE: String(te)
});
const mixed = [row(24, 45, 12, .8, .3), row(-37, -45, 41, .4, .91),
  row(0, 17, -60, .6, 0), row(31, 112, 83, .28, .5)];

// Reference each frequency to a pair of independent linear-polarization
// calculations. Keep the grating pitch fixed and propagate at its new angle.
function linear(rows, l, gap, axis, incident) {
  const waves = rows.map(r => {
    const theta = Math.asin(Math.sin(r.theta * rad) * l / lambda);
    const turns = gap * 1000 * (Math.cos(theta) / l - Math.cos(r.theta * rad) / lambda);
    return waveFromRow({ ...r, theta: String(theta / rad), phase: String(+r.phase + 360 * turns) }, l, incident);
  });
  const re = buffer(), im = buffer();
  fillSnapshot(re, im, width, height, bounds, waves, 0, [{ wavelength: l, weight: 1 }], [0], 0, axis);
  return { re, im };
}

function check(rows, incident, spread, gap) {
  const circular = incident === 'circular', sign = incident === 'diagonal-minus' ? -1 : 1;
  const waves = rows.map(r => waveFromRow(r, lambda, incident));
  rows.forEach((r, i) => {
    const tmFraction = circular ? .5 : Math.cos((r.azimuth - 45 * sign) * rad) ** 2;
    const power = tmFraction * r.efficiency + (1 - tmFraction) * r.efficiencyTE;
    near(waves[i].efficiency, power);
    near(waves[i].amplitude, Math.sqrt(power));
  });
  const spectrum = spectrumFor(waves, lambda, spread, 23, gap), { samples } = spectrum;
  const phases = sourcePhases(samples, 67), intensity = buffer(), realSquared = buffer();
  const exposure = buffer(), instant = buffer();
  fillExposure(exposure, buffer(), width, height, bounds, waves, gap, spectrum);
  fillRealSquared(instant, buffer(), buffer(), width, height, bounds, waves, gap, samples, phases, time);
  for (const axis of ['x', 'y', 'z']) {
    const re = buffer(), im = buffer(), actualRe = buffer(), actualIm = buffer();
    fillSnapshot(actualRe, actualIm, width, height, bounds, waves, gap, samples, phases, time, axis);
    samples.forEach(({ wavelength: l, weight }, j) => {
      const h = linear(rows, l, gap, axis, 'horizontal'), v = linear(rows, l, gap, axis, 'vertical');
      const p = phases[j] - 2 * Math.PI * c * time / (l * 1e-9);
      for (let i = 0; i < re.length; i++) {
        // D = (H ± V)/√2, C = (H + iV)/√2 under exp(−iωt).
        const x = (h.re[i] + (circular ? -v.im[i] : sign * v.re[i])) * Math.sqrt(weight / 2);
        const y = (h.im[i] + (circular ? v.re[i] : sign * v.im[i])) * Math.sqrt(weight / 2);
        intensity[i] += x * x + y * y;
        re[i] += x * Math.cos(p) - y * Math.sin(p);
        im[i] += x * Math.sin(p) + y * Math.cos(p);
      }
    });
    for (let i = 0; i < re.length; i++) {
      near(actualRe[i], re[i]);
      near(actualIm[i], im[i]);
      realSquared[i] += re[i] ** 2;
    }
  }
  exposure.forEach((value, i) => near(value, intensity[i]));
  instant.forEach((value, i) => near(value, realSquared[i]));
}

for (const incident of ['diagonal', 'diagonal-minus', 'circular']) {
  check(mixed, incident, 0, 7);
  check(mixed, incident, 4, 7);
  // For circular input the TM field here comes entirely from the imaginary part.
  check([row(32, 90, 0, 1, 0), row(-32, 90, 38, 1, 0)], incident, 8, 0);
}
console.log('Passed: diagonal and circular efficiencies, monochromatic and broadband complex fields, exposure and real field power.');

// Incoherent, equal-power mixtures give the same exposure in either basis.
// The intensities of the individual diagonal states can be very different.
function intensityMap(rows, incident, spread) {
  const waves = rows.map(r => waveFromRow(r, lambda, incident));
  const values = buffer(), gap = 7;
  fillExposure(values, buffer(), width, height, bounds, waves, gap, spectrumFor(waves, lambda, spread, 23, gap));
  return values;
}
const polarizer = [row(22, 45, 0, 1, 0)];
for (const spread of [0, 4]) {
  for (const [mode, power] of [['diagonal', 1], ['diagonal-minus', 0], ['circular', .5]]) {
    intensityMap(polarizer, mode, spread).forEach(value => near(value, power));
  }
  const [h, v, plus, minus, circular] = ['horizontal', 'vertical', 'diagonal', 'diagonal-minus', 'circular']
    .map(mode => intensityMap(mixed, mode, spread));
  h.forEach((value, i) => near((value + v[i]) / 2, (plus[i] + minus[i]) / 2));
  assert.ok(circular.some((value, i) => Math.abs(value - (h[i] + v[i]) / 2) > 1e-4));
}
