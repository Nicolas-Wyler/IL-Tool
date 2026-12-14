import { wrapDegrees } from './field.js';

// Wavelength and pitch share nm units; all returned coordinates are in µm.
export function pathLengthUm(gapUm, radiusUm) {
  return gapUm >= 0 && radiusUm >= 0 ? Math.hypot(gapUm, radiusUm) : NaN;
}

// Lateral distance traveled by the inward first order across the gap.
function travelUm(wavelengthNm, pitchNm, gapUm) {
  const ratio = wavelengthNm / pitchNm;
  return gapUm * (ratio / Math.sqrt((1 - ratio) * (1 + ratio)));
}

// Keep the mask at its actual position for every spectral sample. Negative
// radius means this wavelength passed the wafer center before reaching z = g.
export function footprintRadius(layout, wavelengthNm, gapUm) {
  return layout.grating.r - travelUm(wavelengthNm, layout.pitchNm, gapUm);
}

export function gratingSquare({ wavelengthNm, pitchNm, workingDistanceUm, widthUm, azimuthDeg }) {
  if (![wavelengthNm, workingDistanceUm, widthUm, azimuthDeg].every(Number.isFinite)
      || !(Number.isFinite(pitchNm) || pitchNm === Infinity)
      || wavelengthNm <= 0 || pitchNm <= wavelengthNm || workingDistanceUm < 0 || widthUm <= 0) return null;
  return squareAt(travelUm(wavelengthNm, pitchNm, workingDistanceUm), widthUm, azimuthDeg);
}

export function squareAt(r, widthUm, azimuthDeg) {
  const angle = wrapDegrees(azimuthDeg) * Math.PI / 180;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const center = { x: r * cos, y: r * sin };
  const half = widthUm / 2;
  const corners = [[-half, -half], [half, -half], [half, half], [-half, half]].map(([x, y]) => ({
    x: center.x + x * cos - y * sin,
    y: center.y + x * sin + y * cos
  }));
  if (!Number.isFinite(r) || !corners.every(point => Number.isFinite(point.x) && Number.isFinite(point.y))) return null;
  return { r, center, corners };
}

// Moving a grating translates its footprint by the same distance. The pitch
// still sets the diffraction angle, so its travel across the gap is unchanged.
export function rowGeometry(row, wavelengthNm, workingDistanceUm, widthUm, azimuthDeg) {
  const pitchNm = row.pitch === '' && row.theta !== '' && Number(row.theta) === 0 ? Infinity : Number(row.pitch);
  const nominal = gratingSquare({ wavelengthNm, pitchNm, workingDistanceUm, widthUm, azimuthDeg });
  if (!nominal) return null;
  const radius = row.manualRadius ? Number(row.radius) : nominal.r;
  if (!Number.isFinite(radius) || radius < 0 || row.radius === '') return null;
  const grating = row.manualRadius ? squareAt(radius, widthUm, azimuthDeg) : nominal;
  const footprint = squareAt(radius - nominal.r, widthUm, azimuthDeg);
  return grating && footprint ? { grating, footprint, pitchNm } : null;
}
