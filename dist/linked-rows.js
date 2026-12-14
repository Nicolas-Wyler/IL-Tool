import { incidentJones, wrapDegrees } from './field.js';
import { normalizeWaveState } from './persistence.js';
import { normalizeGratingState } from './gratings.js';

const numeric = value => value !== '' && Number.isFinite(Number(value));
const display = value => Number.isFinite(value) ? String(Number(value.toPrecision(12))) : '';

export function pitchFromTheta(wavelength, theta) {
  return wavelength / Math.abs(Math.sin(theta * Math.PI / 180));
}

export function phaseFromPath(wavelengthNm, workingDistanceUm, theta) {
  if (!(wavelengthNm > 0) || !(workingDistanceUm >= 0) || Math.abs(theta) >= 90) return NaN;
  const pathNm = workingDistanceUm * 1000 / Math.cos(theta * Math.PI / 180);
  return wrapDegrees(360 * ((pathNm % wavelengthNm) / wavelengthNm));
}

export function linkRow(row, wavelength, workingDistance, mode) {
  const linked = { ...row };
  if (mode === 'pitch') {
    const sign = row.angleSign === -1 ? -1 : row.angleSign === 1 ? 1 : Number(row.theta) < 0 ? -1 : 1;
    const valid = numeric(row.pitch) && wavelength > 0 && Number(row.pitch) > wavelength;
    const theta = valid ? sign * Math.asin(wavelength / Number(row.pitch)) * 180 / Math.PI : NaN;
    linked.theta = display(theta);
    linked.angleSign = sign;
  } else {
    const theta = Number(row.theta);
    linked.pitch = numeric(row.theta) && wavelength > 0 && Math.abs(theta) <= 90
      ? display(pitchFromTheta(wavelength, theta)) : '';
    linked.angleSign = numeric(row.theta) ? (theta < 0 ? -1 : 1) : row.angleSign ?? 1;
  }
  linked.phase = numeric(linked.theta) ? display(phaseFromPath(wavelength, workingDistance, Number(linked.theta))) : '';
  linked.radius = numeric(linked.theta) && Math.abs(Number(linked.theta)) < 90 && workingDistance >= 0
    ? display(workingDistance * Math.tan(Math.abs(Number(linked.theta)) * Math.PI / 180)) : '';
  return linked;
}

// At the wafer origin, -k_parallel · deltaR is positive for an outward
// displacement because the selected order travels inward for either sign of θ.
function phaseAtRadius(nominal, radius) {
  if (!numeric(nominal.pitch) || !numeric(nominal.phase) || !numeric(nominal.radius)) return nominal.phase;
  const turns = (Number(radius) - Number(nominal.radius)) * 1000 / Number(nominal.pitch);
  if (Math.abs(turns - Math.round(turns)) < 1e-12) return nominal.phase;
  return display(wrapDegrees(Number(nominal.phase) + 360 * (turns % 1)));
}

// A phase repeats every pitch. Choose the closest nonnegative radius to the
// start of the edit, so typing intermediate digits cannot walk across pitches.
function radiusAtPhase(nominal, phase, anchor) {
  if (!numeric(nominal.pitch) || !numeric(nominal.phase) || !numeric(nominal.radius)) return anchor;
  const pitchUm = Number(nominal.pitch) / 1000;
  const angle = wrapDegrees(wrapDegrees(Number(phase)) - Number(phaseAtRadius(nominal, anchor)));
  const shift = angle > 180 ? angle - 360 : angle;
  if (Math.abs(shift) < 1e-9) return anchor;
  const r = Number(anchor) + pitchUm * shift / 360;
  if (Math.abs(r) < pitchUm * 1e-11) return '0';
  return String(r < 0 ? r + pitchUm : r);
}

// Callers with just two numeric snapshots can infer edits from their differences.
export function updateRow(row, wavelength, workingDistance, mode, previous, edits, phaseAnchor) {
  const changed = new Set(edits);
  if (previous) {
    for (const name of ['phase', 'radius']) {
      if (row[name] !== previous.row[name]) changed.add(name);
    }
  }
  return reconcileRow(row, wavelength, workingDistance, mode, previous, { edits: changed, phaseAnchor }).state;
}

// Keep the calculated state separate from the inputs that lost their overrides.
// A formula can have the same value as a default at one slider position.
export function reconcileRow(row, wavelength, workingDistance, mode, previous,
    { edits = new Set(), variables = new Set(), phaseAnchor } = {}) {
  const nominal = linkRow(row, wavelength, workingDistance, mode);
  const linked = { ...nominal };
  delete linked.manualPhase;
  delete linked.manualRadius;
  const driver = mode === 'pitch' ? 'pitch' : 'theta';
  const wavelengthChanged = previous && !Object.is(wavelength, previous.wavelength);
  const driverChanged = previous && (
    numeric(row[driver]) !== numeric(previous.row[driver])
    || Number(row[driver]) !== Number(previous.row[driver])
  );
  const geometryChanged = previous && (
    !Object.is(workingDistance, previous.workingDistance)
    || driverChanged || (mode === 'pitch' && wavelengthChanged)
  );
  // Only an explicit edit (including a multi-cell paste) can override a
  // changed dependency. Re-evaluating an existing expression isn't an edit.
  const coupled = numeric(nominal.pitch) && numeric(nominal.phase) && numeric(nominal.radius);
  const reset = new Set();
  if (edits.has(driver)) reset.add(mode === 'pitch' ? 'theta' : 'pitch');
  if (geometryChanged || wavelengthChanged || (edits.has('radius') && (coupled || row.radius === ''))) reset.add('phase');
  if (geometryChanged || (edits.has('phase') && (coupled || row.phase === ''))) reset.add('radius');
  for (const name of ['phase', 'radius']) {
    if (edits.has(name) && numeric(row[name])) reset.delete(name);
  }
  const phaseEdit = edits.has('phase') || (variables.has('phase') && !reset.has('phase'));
  const radiusEdit = edits.has('radius') || (variables.has('radius') && !reset.has('radius'));
  const usePhase = numeric(row.phase) && !reset.has('phase') &&
    (phaseEdit || (row.manualPhase && !(coupled && radiusEdit)));
  const useRadius = numeric(row.radius) && !reset.has('radius') &&
    (radiusEdit || (row.manualRadius && !(coupled && phaseEdit)));

  // Respect both values when supplied together (paste, restore or undo).
  // An edit to either one alone recalculates its counterpart.
  if (usePhase) linked.phase = row.phase;
  if (useRadius) linked.radius = row.radius;
  if (usePhase && !useRadius) {
    const reference = geometryChanged ? nominal.radius : phaseAnchor ?? previous?.row.radius;
    const anchor = numeric(reference) && Number(reference) >= 0 ? reference : nominal.radius;
    linked.radius = radiusAtPhase(nominal, row.phase, anchor);
  }
  if (useRadius && !usePhase) linked.phase = phaseAtRadius(nominal, row.radius);
  if (linked.radius !== nominal.radius) linked.manualRadius = true;
  if (usePhase && linked.phase !== phaseAtRadius(nominal, linked.radius)) linked.manualPhase = true;
  return { state: { row: linked, wavelength, workingDistance, mode }, reset };
}

// The table retains the signed wave-angle convention. Place each grating
// opposite its wave's transverse wavevector so the chosen order travels inward.
export function gratingAzimuth(row) {
  return wrapDegrees(Number(row.azimuth) + (Number(row.theta) > 0 ? 180 : 0));
}

// The azimuth is the grating normal in the mask plane, perpendicular to
// its grooves. For normal incidence the signed TM projection is along this
// normal and the TE projection is along the grooves. Keep both signs.
export function waveFromRow(row, wavelength, incident = 'vertical', angleDeg = 90, ellipticity = 0) {
  const azimuth = Number(row.azimuth), theta = Number(row.theta);
  const alpha = wrapDegrees(azimuth) * Math.PI / 180;
  // Eliminate spurious components and arbitrary phases on the principal axes.
  const clean = x => Math.abs(x) < 1e-15 ? 0 : x;
  const ux = clean(Math.cos(alpha)), uy = clean(Math.sin(alpha));
  // Rotate both parts of the Jones vector into the grating's local axes.
  const { x, y } = incidentJones(incident, angleDeg, ellipticity);
  const tmScale = Math.sqrt(Number(row.efficiency)), teScale = Math.sqrt(Number(row.efficiencyTE ?? row.efficiency));
  const tm = tmScale * clean(ux * x[0] + uy * y[0]);
  const tmImag = tmScale * clean(ux * x[1] + uy * y[1]);
  const te = teScale * clean(ux * y[0] - uy * x[0]);
  const teImag = teScale * clean(ux * y[1] - uy * x[1]);
  const tmPower = tm ** 2 + tmImag ** 2, tePower = te ** 2 + teImag ** 2;
  const efficiency = Math.min(1, tePower + tmPower);
  const amplitude = Math.sqrt(efficiency);
  return { wavelength, theta, phase: Number(row.phase), azimuth, amplitude, efficiency,
    polarization: { ux, uy, te, tm, teImag, tmImag, tePower, tmPower, signedFrequency: Math.sin(theta * Math.PI / 180) / wavelength } };
}

export function defaultRows() {
  return [0, 60, 120, 180, 240, 300].map(azimuth => ({
    theta: '', phase: '', pitch: '40', efficiency: '1', efficiencyTE: '1', azimuth: String(azimuth), angleSign: 1
  }));
}

export function normalizeLinkedState(saved) {
  if (!saved) return null;
  if (saved.schemaVersion === 3 && Array.isArray(saved.rows)) {
    return { ...saved, editMode: saved.editMode === 'pitch' ? 'pitch' : 'wave',
      rows: saved.rows.filter(row => row && typeof row === 'object').map(row => ({
        ...row, theta: String(row.theta ?? '30'), phase: String(row.phase ?? '0'), pitch: String(row.pitch ?? ''),
        efficiency: String(row.efficiency ?? '1'), azimuth: String(row.azimuth ?? '0')
      })) };
  }
  const legacy = normalizeWaveState(saved);
  if (!legacy) return null;
  const gratings = normalizeGratingState(saved.gratings);
  const wavelength = Number(legacy.wavelength);
  const count = Math.max(legacy.waves.length, gratings?.rows.length ?? 0);
  const rows = Array.from({ length: count }, (_, index) => {
    const wave = legacy.waves[index], grating = gratings?.rows[index];
    if (wave) return {
      theta: wave[1], phase: wave[2], azimuth: wave[3], pitch: '',
      efficiency: grating?.[1] ?? display(Math.min(1, Math.max(0, Number(wave[0]) ** 2))),
      color: grating?.[3], angleSign: Number(wave[1]) < 0 ? -1 : 1
    };
    return { theta: display(-Math.asin(wavelength / Number(grating[0])) * 180 / Math.PI),
      phase: '0', pitch: grating[0], efficiency: grating[1], azimuth: grating[2], color: grating[3], angleSign: -1 };
  });
  return { ...legacy, schemaVersion: 3, rows, editMode: 'wave',
    workingDistance: gratings?.fields[0] ?? '2000', gratingWidth: gratings?.fields[1] ?? '80',
    layoutWidth: gratings?.fields[2] ?? '2000', layoutViewport: gratings?.viewport };
}
