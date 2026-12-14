import assert from 'node:assert/strict';
import { incidentJones, validIncident } from '../dist/field.js';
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

function check(rows, spread, gap, angle, epsilon) {
  const cos = Math.cos(angle * rad), sin = Math.sin(angle * rad);
  const waves = rows.map(r => waveFromRow(r, lambda, 'custom', angle, epsilon));
  rows.forEach((r, i) => {
    const relative = (r.azimuth - angle) * rad;
    const tmFraction = (Math.cos(relative) ** 2 + (epsilon * Math.sin(relative)) ** 2) / (1 + epsilon ** 2);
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
        // Construct the primary and secondary fields from two linear solves,
        // then add the secondary with complex amplitude ratio iε.
        const ur = cos * h.re[i] + sin * v.re[i], ui = cos * h.im[i] + sin * v.im[i];
        const vr = cos * v.re[i] - sin * h.re[i], vi = cos * v.im[i] - sin * h.im[i];
        const scale = Math.sqrt(weight / (1 + epsilon ** 2));
        const x = (ur - epsilon * vi) * scale, y = (ui + epsilon * vr) * scale;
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

assert.deepEqual(incidentJones(), incidentJones('vertical'));
assert.ok(validIncident('custom') && !validIncident('linear') && !validIncident('toString'));
for (const [mode, angle, epsilon] of [['vertical', 90, 0], ['horizontal', 0, 0], ['diagonal', 45, 0],
  ['diagonal-minus', -45, 0], ['circular', 0, 1]]) {
  assert.ok(validIncident(mode));
  assert.deepEqual(incidentJones('custom', angle, epsilon), incidentJones(mode));
  for (const r of mixed) assert.deepEqual(waveFromRow(r, lambda, 'custom', angle, epsilon), waveFromRow(r, lambda, mode));
}
assert.deepEqual(incidentJones('custom', 180), { x: [-1, 0], y: [0, 0] });
assert.deepEqual(incidentJones('custom', -450), { x: [0, 0], y: [-1, 0] });
assert.deepEqual(incidentJones('custom', 0, -1), { x: [Math.SQRT1_2, 0], y: [0, -Math.SQRT1_2] });
// Rotating circular input adds the global phase −εα, including its sign.
for (const epsilon of [-1, 1]) {
  for (const angle of [-172, 13.8, 90, 180, 291]) {
    const { x, y } = incidentJones('custom', angle, epsilon);
    const phase = -epsilon * angle * rad;
    near(x[0], Math.cos(phase) / Math.SQRT2);
    near(x[1], Math.sin(phase) / Math.SQRT2);
    near(y[0], -epsilon * x[1]);
    near(y[1], epsilon * x[0]);
  }
}
for (const args of [[45, 0], [-45, 0], [28.73, .37], [-157.25, -.86],
  [180, 0], [0, 1], [0, -1], [47, 1], [-400, -.63]]) {
  const { x, y } = incidentJones('custom', ...args);
  near(Math.hypot(...x, ...y), 1);
  check(mixed, 0, 7, ...args);
  check(mixed, 4, 7, ...args);
  check([row(32, 90, 0, 1, 0), row(-32, 90, 38, 1, 0)], 8, 0, ...args);
}

// Equal incoherent mixtures of orthogonal incident states agree in every basis.
function intensityMap(rows, incident, spread, ...args) {
  const waves = rows.map(r => waveFromRow(r, lambda, incident, ...args));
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
  const right = intensityMap(mixed, 'custom', spread, 0, -1);
  intensityMap(mixed, 'custom', spread, 51.5, 1).forEach((value, i) => near(value, circular[i]));
  intensityMap(mixed, 'custom', spread, 51.5, -1).forEach((value, i) => near(value, right[i]));
  const u = intensityMap(mixed, 'custom', spread, 27.3, .67);
  const w = intensityMap(mixed, 'custom', spread, 117.3, -.67);
  for (const args of [[-45, 0], [135, 0], [315, 0]]) {
    intensityMap(polarizer, 'custom', spread, ...args).forEach(value => assert.equal(value, 0));
  }
  h.forEach((value, i) => {
    const mean = (value + v[i]) / 2;
    near(mean, (plus[i] + minus[i]) / 2);
    near(mean, (u[i] + w[i]) / 2);
    near(mean, (circular[i] + right[i]) / 2);
  });
  assert.ok(circular.some((value, i) => Math.abs(value - right[i]) > 1e-4));
}
console.log('Passed: custom Jones vectors, exact preset migration, broadband fields, dark states and incoherent basis invariance.');
