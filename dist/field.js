export const LIGHT_SPEED = 299792458;
export const TAU = 2 * Math.PI;

// Unit Jones vectors. Each coordinate is [real, imaginary] for exp(−iωt).
const h = Math.SQRT1_2;
export const incidentFields = {
  vertical: { x: [0, 0], y: [1, 0] },
  horizontal: { x: [1, 0], y: [0, 0] },
  diagonal: { x: [h, 0], y: [h, 0] },
  'diagonal-minus': { x: [h, 0], y: [-h, 0] },
  circular: { x: [h, 0], y: [0, h] }
};
export const validIncident = value => typeof value === 'string' && (value === 'custom' || Object.hasOwn(incidentFields, value));

// Match the legacy axes and diagonals exactly, including dark projections.
const octants = [1, h, 0, -h, -1, -h, 0, h];
function direction(degrees) {
  const d = wrapDegrees(degrees);
  if (d % 45 === 0) return [octants[d / 45 % 8], octants[(d / 45 + 6) % 8]];
  const angle = d * Math.PI / 180;
  return [Math.cos(angle), Math.sin(angle)];
}

export function incidentJones(incident = 'vertical', angleDeg = 90, ellipticity = 0) {
  if (incident !== 'custom') return incidentFields[incident];
  // Rotate (1, iε) into the laboratory basis. At ε = ±1 a rotation
  // changes only the global phase, which matters for instantaneous fields.
  const [c, s] = direction(angleDeg);
  const major = Math.abs(ellipticity) === 1 ? h : 1 / Math.hypot(1, ellipticity);
  const minor = major * ellipticity;
  const pair = (u, v) => [major * u, minor && v ? minor * v : 0];
  return { x: pair(c, -s), y: pair(s, c) };
}

export function wrapDegrees(value) {
  const wrapped = value % 360;
  return wrapped < 0 ? wrapped + 360 : wrapped;
}

export function inPlaneWavevector({ wavelength, theta, azimuth }) {
  const magnitude = TAU * Math.sin(theta * Math.PI / 180) / wavelength;
  const alpha = wrapDegrees(azimuth) * Math.PI / 180;
  return { ku: magnitude * Math.cos(alpha), kv: magnitude * Math.sin(alpha) };
}

export function phaseAt(uNm, vNm, timeSeconds, parameters) {
  const { ku, kv } = inPlaneWavevector(parameters);
  return ku * uNm + kv * vNm
    - TAU * LIGHT_SPEED * timeSeconds / (parameters.wavelength * 1e-9)
    + wrapDegrees(parameters.phase) * Math.PI / 180;
}

export function fieldAt(uNm, vNm, timeSeconds, parameters) {
  const { amplitude } = parameters;
  const angle = phaseAt(uNm, vNm, timeSeconds, parameters);
  const re = amplitude * Math.cos(angle);
  const im = amplitude * Math.sin(angle);
  return { re, im, phase: Math.atan2(im, re), intensity: amplitude * amplitude, realSquared: re * re };
}

export function superpositionAt(uNm, vNm, timeSeconds, waves) {
  let re = 0, im = 0;
  for (const wave of waves) {
    const field = fieldAt(uNm, vNm, timeSeconds, wave);
    re += field.re;
    im += field.im;
  }
  return { re, im, phase: Math.atan2(im, re), intensity: re * re + im * im, realSquared: re * re };
}

// Sample the square with v pointing up. Trigonometric recurrence along each
// row avoids evaluating sin/cos separately for every pixel of every wave.
export function fillSuperposition(real, imaginary, width, height, sideNm, timeSeconds, waves, centerU = 0, centerV = 0) {
  real.fill(0);
  imaginary.fill(0);
  const du = sideNm / width;
  const dv = sideNm / height;
  for (const wave of waves) {
    if (wave.amplitude === 0) continue;
    const { ku, kv } = inPlaneWavevector(wave);
    const origin = phaseAt(centerU + (-sideNm + du) / 2, centerV + (sideNm - dv) / 2, timeSeconds, wave);
    addPlaneWave(real, imaginary, width, height, ku * du, kv * dv, origin, wave.amplitude);
  }
}

// A spectral intensity cross term needs just the real (cosine) component.
export function addPlaneWave(real, imaginary, width, height, stepU, stepV, origin, amplitude) {
  const cosStep = Math.cos(stepU);
  const sinStep = Math.sin(stepU);
  for (let y = 0; y < height; y++) {
    let re = amplitude * Math.cos(origin - stepV * y);
    let im = amplitude * Math.sin(origin - stepV * y);
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      real[index] += re;
      if (imaginary) imaginary[index] += im;
      const nextReal = re * cosStep - im * sinStep;
      im = im * cosStep + re * sinStep;
      re = nextReal;
    }
  }
}

export function phaseRGB(phase) {
  const hue = ((phase / TAU) % 1 + 1) % 1;
  const sector = hue * 6;
  const x = 1 - Math.abs(sector % 2 - 1);
  const colors = [[1,x,0], [x,1,0], [0,1,x], [0,x,1], [x,0,1], [1,0,x]];
  return colors[Math.floor(sector)].map(channel => Math.round(channel * 255));
}

const phasePalette = Array.from({ length: 4096 }, (_, i) => phaseRGB(TAU * i / 4096));

// Michelson contrast uses the raw long-exposure raster, before any
// display mapping. A dark image has no defined contrast.
export function exposureStats(intensities) {
  let min = Infinity, max = 0;
  for (let i = 0; i < intensities.length; i++) {
    min = Math.min(min, intensities[i]);
    max = Math.max(max, intensities[i]);
  }
  if (!intensities.length) min = 0;
  return { min, max, contrast: max > 0 ? (max - min) / (max + min) : null };
}

export function intensityLabel(mode, spectral, component, normalize = false) {
  const field = spectral ? 'Ẽ(t)' : 'Ẽ';
  const value = mode === 'realSquared' ? '[Re(' + field + ')]²' : '|' + field + '|²';
  const name = mode === 'intensity' ? (spectral ? '⟨|Ẽ|²⟩' : '|Ẽ|²')
    : value + ' · ' + (component === 'combined' ? 'Σ xyz' : component);
  return name + (normalize ? ' · normalized' : spectral && mode !== 'intensity' ? ' · mid 0.5' : ' (a.u.)');
}

export function intensityMax(mode, spectral, normalize = false) {
  return !normalize && spectral && (mode === 'complex' || mode === 'realSquared') ? '∞' : '1';
}

// Only the displayed brightness changes. Use the same scalar quantity for
// range detection and color mapping, including the full vector sums.
export function colorField(real, imaginary, mode, ceiling, data, averaged = null, spectral = false,
    { realTotal = null, normalize = false } = {}) {
  const phaseOnly = mode === 'phase';
  const totals = mode === 'intensity' ? averaged : mode === 'realSquared' ? realTotal : null;
  const valueAt = totals ? i => totals[i] : mode === 'realSquared' ? i => real[i] ** 2
    : i => real[i] ** 2 + imaginary[i] ** 2;
  const stretch = normalize && !phaseOnly;
  let min = 0, max = ceiling;
  if (stretch) {
    min = Infinity; max = 0;
    for (let i = 0; i < real.length; i++) {
      const value = valueAt(i);
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
    // Flat images have no contrast to stretch. Avoid amplifying roundoff
    // in a constant plane wave or at a field null.
    if (max <= ceiling * 1e-24) { min = 0; max = ceiling; }
    else if (max - min <= max * 1e-11) min = 0;
  }
  const compress = !stretch && spectral && mode !== 'intensity';
  for (let index = 0; index < real.length; index++) {
    const value = valueAt(index), offset = index * 4;
    const brightness = value <= ceiling * 1e-24 ? 0 : phaseOnly ? 1
      : compress ? value / (value + .5 * ceiling) : Math.min(1, (value - min) / (max - min));
    if (mode === 'complex' || phaseOnly) {
      const turn = ((Math.atan2(imaginary[index], real[index]) / TAU) % 1 + 1) % 1;
      const color = phasePalette[Math.floor(turn * phasePalette.length)];
      for (let channel = 0; channel < 3; channel++) data[offset + channel] = Math.round(color[channel] * brightness);
    } else {
      data[offset] = data[offset + 1] = data[offset + 2] = Math.round(255 * brightness);
    }
    data[offset + 3] = 255;
  }
  return data;
}
