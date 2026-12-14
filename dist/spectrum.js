import { TAU, LIGHT_SPEED, fillSuperposition, addPlaneWave, inPlaneWavevector, wrapDegrees } from './field.js';

// sin(x)/x squared falls to 1/2 at this argument. The first zeros are ±π.
const HALF_POWER = 1.39155737825151;
const halfSpan = fwhm => fwhm * (Math.PI / (2 * HALF_POWER));

// This conventional scale is independent of the numerical quadrature.
export function coherenceLengthNm(wavelength, spreadPercent) {
  if (!(wavelength > 0 && spreadPercent >= 0)) return NaN;
  return spreadPercent === 0 ? Infinity : 100 * wavelength / spreadPercent;
}

export function wavelengthSamples(wavelengthNm, fwhmNm, count) {
  if (fwhmNm === 0 || count === 1) return [{ wavelength: wavelengthNm, weight: 1 }];
  // Midpoint bins keep both endpoints (which carry zero power) out of the grid.
  const samples = [];
  let total = 0;
  for (let i = 0; i < count; i++) {
    const u = (2 * i + 1 - count) / count;
    const x = Math.PI * u;
    const weight = x === 0 ? 1 : (Math.sin(x) / x) ** 2;
    samples.push({ wavelength: wavelengthNm + u * halfSpan(fwhmNm), weight });
    total += weight;
  }
  for (const sample of samples) sample.weight /= total;
  return samples;
}

const frequency = wave => Math.abs(Math.sin(wave.theta * Math.PI / 180)) / wave.wavelength;
const cosine = (f, lambda) => Math.sqrt((1 - f * lambda) * (1 + f * lambda));

// Shared by the live plot and export. All grating properties refer to λ₀.
export function spectrumFor(waves, wavelength, spreadPercent, count, gapUm) {
  const fwhm = wavelength * spreadPercent / 100;
  const radius = halfSpan(fwhm), upper = wavelength + radius;
  if (!(radius >= 0 && radius < wavelength)) return { error: 'Reduce the spread to keep all wavelengths positive.' };
  let low = Infinity, high = 0;
  for (const wave of waves) {
    if (!wave.amplitude) continue;
    const f = frequency(wave);
    low = Math.min(low, f);
    high = Math.max(high, f);
  }
  if (radius > 0 && upper * high >= 1) {
    return { error: 'Reduce the spread. A wavelength in the band reaches the grating pitch.' };
  }
  // Bound the phase change per bin using the steepest relative phase slope,
  // at the long-wavelength edge. Warn before the sampling can alias fringes.
  const slope = high > low ? (1 / cosine(high, upper) - 1 / cosine(low, upper)) / upper ** 2 : 0;
  const minSamples = Math.ceil(4 * radius * gapUm * 1000 * slope);
  // Even at equal pitch or zero gap the TM direction varies with λ.
  const changingDirection = waves.some(w => (w.polarization?.tm || w.polarization?.tmImag) && w.theta !== 0);
  const needsAverage = count > 1 && radius > 0 && (changingDirection || high > low && gapUm > 0);
  return { fwhm, minSamples, needsAverage, samples: wavelengthSamples(wavelength, fwhm, count) };
}

const zeroVector = [0, 0, 0];
const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];

// +z points from mask to wafer. At each wavelength enforce E · k = 0:
// TE stays along the grooves, TM tilts in the diffraction plane. Signed
// projections preserve relative phases for waves traveling in opposite orders.
export function fieldVector(wave, lambda, imaginary = false) {
  const p = wave.polarization;
  if (imaginary && !p?.tmImag && !p?.teImag) return zeroVector;
  if (!p) return [wave.amplitude, 0, 0];
  const { ux, uy, signedFrequency } = p;
  const te = imaginary ? p.teImag : p.te, tm = imaginary ? p.tmImag : p.tm;
  const longitudinal = tm * signedFrequency * lambda;
  const transverse = tm * cosine(signedFrequency, lambda);
  return [transverse * ux - te * uy, transverse * uy + te * ux, -longitudinal];
}

// Fold the selected complex component into the scalar plane wave.
function projectWave(wave, axis) {
  const re = fieldVector(wave, wave.wavelength)[axis];
  const im = fieldVector(wave, wave.wavelength, true)[axis];
  if (!im) return { ...wave, amplitude: re };
  return { ...wave, amplitude: Math.hypot(re, im),
    phase: wrapDegrees(wave.phase) + Math.atan2(im, re) * 180 / Math.PI };
}

// Fixed gratings give k_parallel = ±2π/p at every wavelength. Rationalize
// k_z(a) - k_z(b) to avoid subtracting two large propagation phases.
function pairAverage(a, b, gapNm, samples) {
  const numerator = TAU * (b.f - a.f) * (b.f + a.f);
  const difference = lambda => numerator * lambda / (cosine(a.f, lambda) + cosine(b.f, lambda));
  const center = difference(a.wavelength);
  let re = 0, im = 0;
  for (const { wavelength, weight } of samples) {
    const phase = gapNm * (difference(wavelength) - center);
    // The TE and TM axes of different gratings need not be orthogonal.
    const u = fieldVector(a, wavelength), v = fieldVector(b, wavelength);
    const ui = fieldVector(a, wavelength, true), vi = fieldVector(b, wavelength, true);
    // Cross term E_a · conj(E_b), including the incident phase difference.
    const overlapRe = dot(u, v) + dot(ui, vi);
    const overlapIm = dot(ui, v) - dot(u, vi);
    const c = Math.cos(phase), s = Math.sin(phase);
    re += weight * (overlapRe * c - overlapIm * s);
    im += weight * (overlapRe * s + overlapIm * c);
  }
  return { re, im };
}

// Expand |Σ E|² before integrating. Each pair has a single spatial fringe,
// so its spectral average needs to be calculated only once for the whole image.
export function fillSpectralIntensity(output, width, height, bounds, waves, gapUm, samples) {
  const active = waves.filter(wave => wave.amplitude > 0).map(wave => ({
    ...wave, ...inPlaneWavevector(wave), f: frequency(wave),
    phase: wrapDegrees(wave.phase) * Math.PI / 180
  }));
  const du = bounds.width / width, dv = bounds.width / height;
  const x0 = bounds.x + (du - bounds.width) / 2, y0 = bounds.y + (bounds.width - dv) / 2;
  output.fill(active.reduce((sum, w) => sum + w.amplitude ** 2, 0));
  for (let i = 0; i < active.length; i++) {
    const a = active[i];
    for (let j = 0; j < i; j++) {
      const b = active[j];
      const { re, im } = pairAverage(a, b, gapUm * 1000, samples);
      const ku = a.ku - b.ku, kv = a.kv - b.kv;
      const origin = ku * x0 + kv * y0 + a.phase - b.phase + Math.atan2(im, re);
      const amplitude = 2 * Math.hypot(re, im);
      if (amplitude === 0) continue;
      addPlaneWave(output, null, width, height, ku * du, kv * dv, origin, amplitude);
    }
  }
  // Destructive interference can leave tiny negative roundoff.
  for (let i = 0; i < output.length; i++) if (output[i] < 0) output[i] = 0;
}

// One starting phase per wavelength, shared across all gratings. The seed
// reproduces a realization even after a project is reopened or exported.
export function sourcePhases(samples, seed) {
  if (samples.length === 1) return [0];
  return samples.map(() => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return TAU * seed / 4294967296;
  });
}

// At a fixed pitch all bins have the same transverse wavevector. Sum
// the selected component over wavelengths before rasterizing each grating.
export function fillSnapshot(real, imaginary, width, height, bounds, waves, gapUm, samples, phases, timeSeconds, component = 'x') {
  const axis = { x: 0, y: 1, z: 2 }[component];
  if (samples.length === 1) {
    const projected = waves.map(w => projectWave(w, axis));
    fillSuperposition(real, imaginary, width, height, bounds.width, timeSeconds, projected, bounds.x, bounds.y);
    return;
  }
  const coefficients = new Map();
  const effective = waves.map(wave => {
    if (!wave.amplitude) return wave;
    const f = frequency(wave);
    if (!coefficients.has(f)) {
      const kz0 = cosine(f, wave.wavelength) / wave.wavelength;
      const bins = new Float64Array(samples.length * 2);
      for (let j = 0; j < samples.length; j++) {
        const { wavelength, weight } = samples[j];
        const deltaKz = TAU * (cosine(f, wavelength) / wavelength - kz0);
        const phase = phases[j] + gapUm * 1000 * deltaKz - TAU * LIGHT_SPEED * timeSeconds / (wavelength * 1e-9);
        bins[2 * j] = Math.sqrt(weight) * Math.cos(phase);
        bins[2 * j + 1] = Math.sqrt(weight) * Math.sin(phase);
      }
      coefficients.set(f, bins);
    }
    const bins = coefficients.get(f);
    let re = 0, im = 0;
    for (let j = 0; j < samples.length; j++) {
      const ar = fieldVector(wave, samples[j].wavelength)[axis];
      const ai = fieldVector(wave, samples[j].wavelength, true)[axis];
      const br = bins[2 * j], bi = bins[2 * j + 1];
      re += ar * br - ai * bi;
      im += ar * bi + ai * br;
    }
    return { ...wave, amplitude: Math.hypot(re, im), phase: wrapDegrees(wave.phase) + Math.atan2(im, re) * 180 / Math.PI };
  });
  fillSuperposition(real, imaginary, width, height, bounds.width, 0, effective, bounds.x, bounds.y);
}

// Squared norm of the instantaneous real electric field. Each component shares the same
// source phases and physical time. There is no scalar phase of this sum.
export function fillRealSquared(output, real, imaginary, width, height, bounds, waves, gapUm, samples, phases, timeSeconds) {
  output.fill(0);
  for (const component of ['x', 'y', 'z']) {
    fillSnapshot(real, imaginary, width, height, bounds, waves, gapUm, samples, phases, timeSeconds, component);
    for (let i = 0; i < output.length; i++) output[i] += real[i] ** 2;
  }
}

// Intensity includes all three components regardless of the selected view.
// At one wavelength use three linear sums instead of enumerating all pairs.
export function fillExposure(output, scratch, width, height, bounds, waves, gapUm, spectrum, real = null) {
  if (spectrum.needsAverage) {
    fillSpectralIntensity(output, width, height, bounds, waves, gapUm, spectrum.samples);
    return;
  }
  real ??= new Float64Array(output.length);
  output.fill(0);
  for (let axis = 0; axis < 3; axis++) {
    const projected = waves.map(w => projectWave(w, axis));
    fillSuperposition(real, scratch, width, height, bounds.width, 0, projected, bounds.x, bounds.y);
    for (let i = 0; i < output.length; i++) output[i] += real[i] ** 2 + scratch[i] ** 2;
  }
}
