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
  // Equal |θ| or zero gap gives the same intensity for every wavelength.
  const needsAverage = count > 1 && radius > 0 && high > low && gapUm > 0;
  return { fwhm, minSamples, needsAverage, samples: wavelengthSamples(wavelength, fwhm, count) };
}

// Fixed gratings give k_parallel = ±2π/p at every wavelength. Only the
// longitudinal phase changes. Rationalizing k_z(a) - k_z(b) avoids subtracting
// two large propagation phases when the two pitches are nearly equal.
function pairAverage(a, b, lambda0, gapNm, samples) {
  if (a === b || gapNm === 0) return { re: 1, im: 0 };
  const numerator = TAU * (b - a) * (b + a);
  const difference = lambda => numerator * lambda / (cosine(a, lambda) + cosine(b, lambda));
  const center = difference(lambda0);
  let re = 0, im = 0;
  for (const { wavelength, weight } of samples) {
    const phase = gapNm * (difference(wavelength) - center);
    re += weight * Math.cos(phase);
    im += weight * Math.sin(phase);
  }
  return { re, im };
}

// Expand |Σ E|² before integrating. Each pair has a single spatial fringe,
// so its spectral average needs to be calculated only once for the whole image.
export function fillSpectralIntensity(output, width, height, bounds, waves, gapUm, samples) {
  const active = waves.filter(wave => wave.amplitude > 0).map(wave => ({
    ...inPlaneWavevector(wave), f: frequency(wave), wavelength: wave.wavelength,
    phase: wrapDegrees(wave.phase) * Math.PI / 180, amplitude: wave.amplitude
  }));
  const du = bounds.width / width, dv = bounds.width / height;
  const x0 = bounds.x + (du - bounds.width) / 2, y0 = bounds.y + (bounds.width - dv) / 2;
  output.fill(active.reduce((sum, w) => sum + w.amplitude ** 2, 0));
  for (let i = 0; i < active.length; i++) {
    const a = active[i];
    for (let j = 0; j < i; j++) {
      const b = active[j];
      const { re, im } = pairAverage(a.f, b.f, a.wavelength, gapUm * 1000, samples);
      const ku = a.ku - b.ku, kv = a.kv - b.kv;
      const origin = ku * x0 + kv * y0 + a.phase - b.phase + Math.atan2(im, re);
      const amplitude = 2 * a.amplitude * b.amplitude * Math.hypot(re, im);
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

// For a fixed grating, every wavelength has the same transverse wavevector.
// Sum the complex temporal coefficients once per pitch, then rasterize the
// resulting plane waves. The input phase already includes propagation at λ₀.
export function fillSnapshot(real, imaginary, width, height, bounds, waves, gapUm, samples, phases, timeSeconds) {
  if (samples.length === 1) {
    fillSuperposition(real, imaginary, width, height, bounds.width, timeSeconds, waves, bounds.x, bounds.y);
    return;
  }
  const coefficients = new Map();
  const effective = waves.map(wave => {
    if (!wave.amplitude) return wave;
    const f = frequency(wave);
    if (!coefficients.has(f)) {
      const center = wave.wavelength;
      const kz0 = cosine(f, center) / center;
      let re = 0, im = 0;
      for (let j = 0; j < samples.length; j++) {
        const { wavelength, weight } = samples[j];
        const deltaKz = TAU * (cosine(f, wavelength) / wavelength - kz0);
        const phase = phases[j] + gapUm * 1000 * deltaKz - TAU * LIGHT_SPEED * timeSeconds / (wavelength * 1e-9);
        const amplitude = Math.sqrt(weight);
        re += amplitude * Math.cos(phase);
        im += amplitude * Math.sin(phase);
      }
      coefficients.set(f, { amplitude: Math.hypot(re, im), phase: Math.atan2(im, re) * 180 / Math.PI });
    }
    const coefficient = coefficients.get(f);
    return { ...wave, amplitude: wave.amplitude * coefficient.amplitude, phase: wrapDegrees(wave.phase) + coefficient.phase };
  });
  fillSuperposition(real, imaginary, width, height, bounds.width, 0, effective, bounds.x, bounds.y);
}

// Equal pitches or zero gap give identical single-wavelength intensities.
// Their instantaneous sum can still beat, so keep the exposure separate.
export function fillExposure(output, scratch, width, height, bounds, waves, gapUm, spectrum) {
  if (spectrum.needsAverage) {
    fillSpectralIntensity(output, width, height, bounds, waves, gapUm, spectrum.samples);
  } else {
    fillSuperposition(output, scratch, width, height, bounds.width, 0, waves, bounds.x, bounds.y);
    for (let i = 0; i < output.length; i++) output[i] = output[i] ** 2 + scratch[i] ** 2;
  }
}
