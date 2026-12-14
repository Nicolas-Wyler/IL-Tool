import { expressionValue, numberText, setNumber } from './numbers.js';

export const rowNames = ['theta', 'phase', 'pitch', 'efficiency', 'efficiencyTE', 'azimuth', 'radius'];
const masterNames = ['wavelength', 'spreadPercent', 'workingDistance', 'gratingWidth'];
export const partner = { theta: 'pitch', pitch: 'theta', phase: 'radius', radius: 'phase' };

// Independent inputs can share var. Check each grating separately, including
// the shared controls that drive that row's calculated phase and distance.
export function conflictPairs(mode) {
  const pairs = [['theta', 'pitch'], ['phase', 'radius']];
  for (const driver of ['theta', 'pitch', 'workingDistance', 'wavelength']) {
    pairs.push([driver, 'phase']);
    if (driver !== 'wavelength' || mode === 'pitch') pairs.push([driver, 'radius']);
  }
  return pairs;
}

function resolved(source, names, value) {
  return Object.fromEntries(names.map(name => [name, expressionValue(source[name], value).text]));
}
export function resolveRow(row, value) {
  return { ...row, ...resolved({ efficiencyTE: row.efficiency, ...row }, rowNames, value) };
}
export function resolveProject(project) {
  return { ...project, ...resolved({ spreadPercent: '0', ...project }, masterNames, project.varValue),
    ...(project.incidentPolarization === 'custom' && {
      polarizationAngle: expressionValue(project.polarizationAngle ?? '90', project.varValue).text,
      ellipticity: expressionValue(project.ellipticity ?? '0', project.varValue).text
    }),
    rows: project.rows.map(row => resolveRow(row, project.varValue)) };
}

export function inRange(name, value, wavelength) {
  if (!Number.isFinite(value)) return false;
  switch (name) {
    case 'wavelength': case 'gratingWidth': return value > 0;
    case 'spreadPercent': case 'workingDistance': case 'radius': return value >= 0;
    case 'pitch': return value > 0 && (!Number.isFinite(wavelength) || value > wavelength);
    case 'ellipticity': return Math.abs(value) <= 1;
    case 'theta': return Math.abs(value) < 90;
    case 'efficiency': case 'efficiencyTE': return value >= 0 && value <= 1;
    default: return true;
  }
}

const lastEdited = new WeakMap();
let revision = 0;
// Invalid drafts may be restored by local persistence or undo. Preserve
// which of the two conflicting expressions was edited last.
export function restoreInvalidFields(form, indices) {
  const marked = new Set(Array.isArray(indices) ? indices : []);
  form.querySelectorAll('[data-parameter]').forEach((field, i) => {
    if (marked.has(i)) lastEdited.set(field, ++revision);
    else lastEdited.delete(field);
  });
}

export function inspectParameters(form, mode, event, extraFields = []) {
  const fields = [...form.querySelectorAll('[data-parameter]'), ...extraFields];
  const invalid = new Set(), variables = new Set();
  const master = {}, groups = new Map();
  const wavelength = expressionValue(numberText(form.elements.wavelength)).value;
  const derived = mode === 'pitch' ? 'theta' : 'pitch';
  for (const field of fields) {
    const name = field.name, row = field.closest('tr');
    const raw = numberText(field), result = expressionValue(raw);
    if (event?.target === field || event?.detail?.edits?.get(row)?.has(name)) lastEdited.set(field, ++revision);
    if (row) {
      if (!groups.has(row)) groups.set(row, {});
      groups.get(row)[name] = field;
    } else master[name] = field;
    if (result.usesVar) variables.add(field);
    // Blank phase and radius cells return to their defaults on commit.
    if ((name === derived && !result.usesVar) || (!raw && ['phase','radius'].includes(name))) continue;
    if (!inRange(name, result.value, wavelength)) invalid.add(field);
  }
  const pairs = conflictPairs(mode);
  for (const row of groups.values()) {
    for (const [a, b] of pairs) {
      const left = row[a] ?? master[a], right = row[b] ?? master[b];
      if (variables.has(left) && variables.has(right)) {
        invalid.add((lastEdited.get(left) ?? 0) > (lastEdited.get(right) ?? 0) ? left : right);
      }
    }
  }
  for (const field of fields) {
    const wasInvalid = field.getAttribute('aria-invalid') === 'true';
    if (invalid.has(field)) field.setAttribute('aria-invalid', 'true');
    else if (wasInvalid) field.removeAttribute('aria-invalid');
    if (variables.has(field)) field.dataset.variable = 'true';
    else if (field.dataset.variable) delete field.dataset.variable;
    if (wasInvalid !== invalid.has(field) && field !== document.activeElement) setNumber(field, numberText(field));
  }
  const blockedRows = new Set();
  for (const [element, row] of groups) {
    if ([master.wavelength, master.workingDistance, row.pitch, row.theta, row.phase, row.radius]
      .some(field => invalid.has(field))) blockedRows.add(element);
  }
  return { valid: invalid.size === 0, variables, blockedRows };
}
