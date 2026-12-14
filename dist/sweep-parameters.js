import { expressionValue } from './numbers.js';
import { conflictPairs, inRange, resolveProject, rowNames } from './parameter-inputs.js';
import { reconcileRow } from './linked-rows.js';

const masters = ['wavelength', 'workingDistance', 'gratingWidth', 'spreadPercent'];
const labels = { polarizationAngle: 'polarization angle', workingDistance: 'gap', gratingWidth: 'grating width', spreadPercent: 'spread',
  efficiency: 'TM efficiency', efficiencyTE: 'TE efficiency', theta: 'angle' };

function rowMode(raw, fallback, value) {
  if (expressionValue(raw.pitch, value).usesVar) return 'pitch';
  if (expressionValue(raw.theta, value).usesVar) return 'wave';
  return fallback;
}

// Each step starts at the captured slider position. Evaluating frames out of
// order must not change the selected period of a phase-driven grating.
export function createSweepResolver(snapshot) {
  const start = snapshot.varValue ?? .5;
  const initial = resolveProject({ ...snapshot, varValue: start });
  const usesVar = raw => expressionValue(raw, start).usesVar;
  const masterVars = new Set(masters.filter(name => usesVar(snapshot[name])));
  const conflicts = conflictPairs(snapshot.editMode);
  const links = snapshot.rows.map((raw, i) => {
    const variables = new Set(rowNames.filter(name => usesVar(raw[name])));
    const varying = name => variables.has(name) || masterVars.has(name);
    const conflict = conflicts.find(([a, b]) => varying(a) && varying(b));
    const mode = rowMode(raw, snapshot.editMode, start);
    const row = initial.rows[i];
    const previous = reconcileRow(row, Number(initial.wavelength), Number(initial.workingDistance),
      mode, undefined, { variables, phaseAnchor: row.radius }).state;
    return { mode, variables, previous, conflict };
  });

  return varValue => {
    if (!Number.isFinite(varValue) || varValue < 0 || varValue > 1) throw new Error('var must be between 0 and 1.');
    const project = resolveProject({ ...snapshot, varValue });
    const wavelength = Number(project.wavelength), gap = Number(project.workingDistance);
    function validate(fields, name, prefix = '') {
      if (fields[name] === '' || !inRange(name, Number(fields[name]), wavelength)) {
        throw new Error(`${prefix}Invalid ${labels[name] ?? name}.`);
      }
    }
    for (const name of masters) validate(project, name);
    if (project.incidentPolarization === 'custom') {
      validate(project, 'polarizationAngle');
      validate(project, 'ellipticity');
    }
    project.rows = project.rows.map((row, i) => {
      const { mode, variables, previous, conflict } = links[i];
      const prefix = `Row ${i + 1}: `;
      if (conflict) throw new Error(`${prefix}Conflicting var expressions in ${conflict.join(' and ')}.`);
      for (const name of rowNames) {
        if (name === (mode === 'pitch' ? 'theta' : 'pitch')) continue;
        if ((name === 'phase' || name === 'radius') && !snapshot.rows[i][name]) continue;
        validate(row, name, prefix);
      }
      let phaseAnchor = previous.row.radius;
      if (variables.has('phase') && Number(previous.row.pitch) > 0) {
        const shift = (Number(row.phase) - Number(previous.row.phase)) * Number(previous.row.pitch) / 360000;
        phaseAnchor = String(Math.max(0, Number(previous.row.radius) + shift));
      }
      const linked = reconcileRow(row, wavelength, gap, mode, previous, { variables, phaseAnchor }).state.row;
      for (const name of ['theta', 'phase', 'radius', 'pitch']) {
        if (name === 'pitch' && Number(linked.theta) === 0) continue;
        validate(linked, name, prefix);
      }
      return linked;
    });
    return project;
  };
}

// Reopening a frame must recover its linked cells and selected grating period.
// As in syncRow, retain a formula only while it supplies that cell. A changed
// dependency can reset a manual formula even if its value happens to match.
export function positionProject(snapshot, evaluated) {
  const start = snapshot.varValue ?? .5;
  const initial = resolveProject({ ...snapshot, varValue: start });
  const rows = evaluated.rows.map((row, i) => {
    const raw = snapshot.rows[i], copy = { ...row };
    const previous = { row: initial.rows[i], wavelength: Number(initial.wavelength),
      workingDistance: Number(initial.workingDistance) };
    const { reset } = reconcileRow(row, Number(evaluated.wavelength), Number(evaluated.workingDistance),
      rowMode(raw, snapshot.editMode, start), previous);
    for (const name of rowNames) {
      if (raw[name] && !reset.has(name) && expressionValue(raw[name], evaluated.varValue).text === row[name]) {
        copy[name] = raw[name];
      }
    }
    return copy;
  });
  return { ...snapshot, rows, varValue: evaluated.varValue, running: false };
}
