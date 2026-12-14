import { footprintRadius } from './grating-geometry.js';

// Each row contributes its diffracted power, already weighted by the incident
// polarization. All wavelengths shift the same square along its radial axis.
export function footprintSquare(layout, width, azimuth, efficiency, gap, samples) {
  const square = { width, azimuth, efficiency, center: layout.footprint.center };
  if (!efficiency || !gap || layout.pitchNm === Infinity || !(samples?.length > 1)) return square;

  // Samples arrive in increasing wavelength, hence decreasing signed radius.
  // Store a cumulative distribution so a pixel needs just two range lookups.
  const offsets = new Float64Array(samples.length);
  const weights = new Float64Array(samples.length + 1);
  for (let i = 0; i < samples.length; i++) {
    const sample = samples[samples.length - 1 - i];
    offsets[i] = footprintRadius(layout, sample.wavelength, gap) - layout.footprint.r;
    weights[i + 1] = weights[i] + sample.weight;
  }
  square.profile = { offsets, weights };
  return square;
}

function lowerBound(values, target, strict) {
  let lo = 0, hi = values.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (values[mid] < target || (strict && values[mid] === target)) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// Sum only the wavelength bins whose projected square covers this pixel.
function coverage(profile, low, high) {
  const { offsets, weights } = profile;
  if (high < offsets[0] || low > offsets[offsets.length - 1]) return 0;
  if (low <= offsets[0] && high >= offsets[offsets.length - 1]) return 1;
  return weights[lowerBound(offsets, high, true)] - weights[lowerBound(offsets, low, false)];
}

export function maskBrightness(value, range) {
  return Math.max(0, Math.min(1, (value - range.min) / (range.max - range.min)));
}

export function fillCenterSquares(data, width, height, bounds, squares, normalize = false,
    intensity = new Float64Array(width * height)) {
  intensity.fill(0);
  const valid = squares.filter(square => [square.width, square.azimuth, square.efficiency].every(Number.isFinite)
    && square.width > 0 && square.efficiency >= 0 && square.efficiency <= 1);
  if (Number.isFinite(bounds.width) && bounds.width > 0) {
    for (const square of valid) {
      if (!square.efficiency) continue;
      const { profile } = square;
      const alpha = (square.azimuth % 360) * Math.PI / 180;
      const cos = Math.cos(alpha), sin = Math.sin(alpha), half = square.width / 2;
      const radius = half * (Math.abs(cos) + Math.abs(sin));
      const dx = bounds.x - (square.center?.x ?? 0), dy = bounds.y - (square.center?.y ?? 0);
      const start = profile?.offsets[0] ?? 0, end = profile?.offsets.at(-1) ?? 0;
      const x0 = Math.min(start * cos, end * cos) - radius, x1 = Math.max(start * cos, end * cos) + radius;
      const y0 = Math.min(start * sin, end * sin) - radius, y1 = Math.max(start * sin, end * sin) + radius;
      const left = Math.max(0, Math.floor(((x0 - dx) / bounds.width + .5) * width));
      const right = Math.min(width - 1, Math.ceil(((x1 - dx) / bounds.width + .5) * width));
      const top = Math.max(0, Math.floor((.5 - (y1 - dy) / bounds.width) * height));
      const bottom = Math.min(height - 1, Math.ceil((.5 - (y0 - dy) / bounds.width) * height));
      for (let y = top; y <= bottom; y++) {
        const v = dy + (.5 - (y + .5) / height) * bounds.width;
        for (let x = left; x <= right; x++) {
          const u = dx + ((x + .5) / width - .5) * bounds.width;
          if (Math.abs(-u * sin + v * cos) > half) continue;
          const radial = u * cos + v * sin;
          const fraction = profile ? coverage(profile, radial - half, radial + half) : Number(Math.abs(radial) <= half);
          intensity[y * width + x] += square.efficiency * fraction;
        }
      }
    }
  }

  // A dark order still receives incident light. Keep the same white reference
  // when a polarization or efficiency edit reduces the total diffracted power.
  let min = 0, max = valid.length || 1;
  if (normalize) {
    min = Infinity; max = 0;
    for (const value of intensity) {
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
    if (max - min <= max * 1e-11) min = 0;
    if (max === 0) max = 1;
  }
  const range = { min, max };
  for (let index = 0; index < intensity.length; index++) {
    const gray = Math.round(255 * maskBrightness(intensity[index], range));
    data[index * 4] = data[index * 4 + 1] = data[index * 4 + 2] = gray;
    data[index * 4 + 3] = 255;
  }
  return { intensity, range };
}
