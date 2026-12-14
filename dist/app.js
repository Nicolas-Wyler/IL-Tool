import { inspectParameters, restoreInvalidFields, partner, resolveRow, rowNames } from './parameter-inputs.js';
import { setupPageControls } from './page-controls.js';
import { colorAt, makePalette, needsPaletteRepair, validColor } from './palette.js';
import { setupTableLayout } from './table-layout.js';
import { setupExport } from './exports.js';
import { setupPreferences, DEFAULT_RESOLUTION, validResolution, DEFAULT_SAMPLES, validSamples, DEFAULT_PHASE_SEED, validPhaseSeed, DEFAULT_POSITIONS, validPositions } from './preferences.js';
import { setupFileControls, polarizationSettings } from './settings.js';
import { numberText, numberValue, setNumber, formatNumbers, setupNumbers, setVariable, expressionValue } from './numbers.js';
import { createHistory, parameterSnapshot } from './history.js';
import { interferenceWidth } from './framing.js';
import { setupPersistence } from './persistence.js';
import { setupViewport } from './viewport.js';
import { setupTable } from './table.js';
import { pathLengthUm } from './grating-geometry.js';
import { setupGratings } from './gratings.js';
import { setupUpdates } from './updates.js';
import { spectrumFor, coherenceLengthNm, fillExposure, fillSnapshot, sourcePhases, fillRealSquared } from './spectrum.js';
import { LIGHT_SPEED, incidentJones, colorField, exposureStats, intensityLabel, intensityMax } from './field.js';

import { reconcileRow, waveFromRow, gratingAzimuth, defaultRows, normalizeLinkedState } from './linked-rows.js';

const DEFAULT_PRESET = '2026-10-22-contact-holes';
const form = document.querySelector('#parameters');
const waveList = document.querySelector('#waves');
const waveTemplate = waveList.firstElementChild.cloneNode(true);
const wavelengthInput = document.querySelector('#wavelength');
const spreadInput = document.querySelector('#delta-wavelength');
const coherenceOutput = document.querySelector('#coherence-length');
const spectrumStatus = document.querySelector('#spectrum-status');
const contrast = document.querySelector('#contrast');
function showContrast(stats) {
  contrast.value = stats?.contrast == null ? '—' : stats.contrast.toFixed(5);
  contrast.parentElement.title = 'Raw |Ẽ|² in this view · (max − min) / (max + min)'
    + (stats ? ` · min ${Number(stats.min.toPrecision(7))} · max ${Number(stats.max.toPrecision(7))}` : '');
}
const workingDistance = document.querySelector('#working-distance');
const gratingWidth = document.querySelector('#grating-width');
const projectName = document.querySelector('#project-name');
const modeSwitch = document.querySelector('#edit-mode');
const view = document.querySelector('#view');
const component = document.querySelector('#field-component');
const normalize = document.querySelector('#normalize');
const normalizeMask = document.querySelector('#normalize-mask');
const angle = document.querySelector('#polarization-angle');
const ellipticity = document.querySelector('#ellipticity');
const polarizationInputs = [angle, ellipticity];
const sketch = document.querySelector('#polarization-sketch');

function drawPolarization() {
  const degrees = numberValue(angle), ratio = numberValue(ellipticity);
  const valid = Number.isFinite(degrees) && Math.abs(ratio) <= 1;
  sketch.style.visibility = valid ? '' : 'hidden';
  if (!valid) return;
  // SVG y points down. At the top of the ellipse a positive ε moves left.
  const minor = 18 * Math.abs(ratio);
  const shape = minor ? `M18 0 A18 ${minor} 0 1 0 -18 0 A18 ${minor} 0 1 0 18 0 Z` : 'M-18 0 H17';
  sketch.querySelector('g').setAttribute('transform', `rotate(${-degrees % 360})`);
  sketch.querySelector('.trace').setAttribute('d', shape);
  sketch.querySelector('.tip').setAttribute('transform', minor
    ? `translate(0 ${-minor}) scale(${-Math.sign(ratio)} 1)` : 'translate(14 0)');
}
function incidentAxis() {
  const { x, y } = incidentJones('custom', numberValue(angle), numberValue(ellipticity));
  return Math.hypot(...y) > Math.hypot(...x) + 1e-14 ? 'y' : 'x';
}
function currentWaves(rows, wavelength) {
  const degrees = numberValue(angle), ratio = numberValue(ellipticity);
  return rows.map(row => waveFromRow(row, wavelength, 'custom', degrees, ratio));
}
const combinedOption = component.querySelector('[value="combined"]');
let fieldComponent = 'y', combineReal = false;
function refreshComponent() {
  const exposure = view.value === 'intensity';
  const realView = view.value === 'realSquared';
  combinedOption.hidden = !realView && !exposure;
  combinedOption.disabled = !realView;
  component.disabled = exposure;
  normalize.disabled = view.value === 'phase';
  component.value = exposure || realView && combineReal ? 'combined' : fieldComponent;
  component.title = exposure ? 'Intensity combines x, y and z' : 'Electric field component';
}
const play = document.querySelector('#play');
const slower = document.querySelector('#slower');
const faster = document.querySelector('#faster');
const canvas = document.querySelector('#field');
const context = canvas.getContext('2d', { alpha: false });
const pixels = context.createImageData(canvas.width, canvas.height);
const real = new Float64Array(canvas.width * canvas.height);
const imaginary = new Float64Array(canvas.width * canvas.height);
const exposure = new Float64Array(canvas.width * canvas.height);
const combined = new Float64Array(canvas.width * canvas.height);
let fieldViewport, parameters, gratings, table, history;
setupNumbers();
let timeSeconds = 0, running = false, lastFrame = null, frameId = null, playbackSpeed = 1;
let nextWaveId = 1, editMode = 'wave';
let sweepPositions = DEFAULT_POSITIONS;
let exportResolution = DEFAULT_RESOLUTION, sampleCount = DEFAULT_SAMPLES, phaseSeed = DEFAULT_PHASE_SEED;
const slider = document.querySelector('#var-slider');
const varControl = document.querySelector('#var-control');
const varLabel = document.querySelector('#var-value');
const plots = document.querySelector('.plots');
let validInputs = true;
function setSlider(value) {
  slider.value = String(value);
  setVariable(slider.valueAsNumber);
  slider.style.setProperty('--progress', `${slider.valueAsNumber * 100}%`);
  varLabel.value = slider.valueAsNumber.toFixed(4);
}
slider.addEventListener('input', event => { setSlider(slider.valueAsNumber); update(event); });
const randomColor = () => colorAt(Math.random() * 6);
function setRowColor(input, color) {
  input.value = validColor(color) ? color : randomColor();
  input.defaultValue = input.value;
}
function recolorRows(preserveManual = false) {
  const all = [...waveList.querySelectorAll('.row-color')];
  const inputs = preserveManual ? all.filter(input => input.closest('tr').dataset.manualColor !== 'true') : all;
  const reserved = preserveManual ? all.filter(input => input.closest('tr').dataset.manualColor === 'true').map(input => input.value) : [];
  if (!inputs.length) return;
  let offset = Math.random() * 6, colors;
  for (let attempt = 0; attempt < 12; attempt++) {
    colors = makePalette(inputs.length, offset, reserved);
    if (colors.every((color, index) => color !== inputs[index].value)) break;
    offset += .037;
  }
  inputs.forEach((input, index) => { setRowColor(input, colors[index]); input.closest('tr').dataset.manualColor = 'false'; });
}
const rowLinks = new WeakMap(), initialRows = new WeakMap();
function evaluatedRows() {
  return [...waveList.children].map(row => ({
    ...(rowLinks.get(row)?.row ?? resolveRow(captureRow(row))), color: row.querySelector('.row-color').value
  }));
}
function captureRow(row) {
  const linked = rowLinks.get(row)?.row ?? initialRows.get(row);
  return { ...Object.fromEntries(rowNames.map(name => [name, numberText(row.querySelector(`[name="${name}"]`))])),
    ...(linked?.manualPhase && { manualPhase: true }),
    ...(linked?.manualRadius && { manualRadius: true }),
    angleSign: Number(row.dataset.angleSign) || 1 };
}
function captureRows() {
  return [...waveList.children].map(row => {
    const { angleSign, ...values } = captureRow(row);
    return { ...values, color: row.querySelector('.row-color').value, manualColor: row.dataset.manualColor === 'true',
      selected: row.dataset.selected === 'true', angleSign };
  });
}
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const updateAnimation = input => input.getAnimations().find(animation => animation.id === 'linked-change');
waveList.addEventListener('focusin', event => updateAnimation(event.target)?.cancel());
function highlightUpdate(input) {
  if (reducedMotion.matches) return;
  const active = updateAnimation(input);
  if (active) { active.currentTime = 0; return; }
  const tint = { backgroundColor: '#38588a', color: '#fff' };
  input.animate([tint, { ...tint, offset: .2 }, {}],
    { id: 'linked-change', duration: 600, easing: 'ease-out' });
}
function setRowAccess(row) {
  for (const input of row.querySelectorAll('[data-parameter]')) {
    const name = input.name;
    const derived = editMode === 'pitch' ? name === 'theta' : name === 'pitch';
    input.dataset.derived = String(derived);
    input.required = !derived;
    input.readOnly = derived || Boolean(table?.isSelecting());
    input.disabled = input.readOnly;
    input.tabIndex = input.disabled ? -1 : 0;
    input.closest('td').classList.toggle('derived', derived);
    input.setAttribute('aria-readonly', String(derived));
  }
}
// Recalculate each keystroke from the start of the edit. A prefix like "50"
// must not silently delete a conflicting formula before "+var" is typed.
let preview;
function endPreview() { preview = undefined; }
form.addEventListener('focusout', endPreview);
form.addEventListener('tablecommit', endPreview);
form.addEventListener('change', endPreview);
function startPreview(input) {
  if (!input?.matches('[data-parameter]')) return endPreview();
  let correcting = input.hasAttribute('aria-invalid');
  if (preview?.input === input) {
    correcting = preview.correcting;
    for (const [field, raw] of preview.values) setNumber(field, raw);
    for (const [row, previous] of preview.links) rowLinks.set(row, previous);
  }
  preview = { input, correcting, values: new Map(), links: new Map() };
}
function syncRow(row, event, variables) {
  const current = resolveRow(captureRow(row));
  const previous = rowLinks.get(row);
  const direct = new Set(event?.detail?.edits?.get(row));
  const target = event?.target;
  if (target?.matches('[data-parameter]') && row.contains(target)) direct.add(target.name);
  const fields = [...row.querySelectorAll('[data-parameter]')];
  const rowVariables = new Set(fields.filter(field => variables.has(field)).map(field => field.name));
  // Deleting a rejected second formula cancels the conflict. The original
  // formula still controls the pair until a valid replacement is supplied.
  if (preview?.correcting && current[target.name] === '' && rowVariables.has(partner[target.name])) {
    direct.delete(target.name);
  }
  let mode = editMode;
  if (rowVariables.has('pitch') && !direct.has('theta')) mode = 'pitch';
  if (rowVariables.has('theta') && !direct.has('pitch')) mode = 'wave';
  let phaseAnchor;
  if (direct.has('phase')) {
    const original = table.editStart(target);
    if (original) phaseAnchor = expressionValue(original.radius).text;
  } else if (rowVariables.has('phase')) {
    // Preserve the chosen period when restoring a project. During a sweep
    // follow the unwrapped change in phase, even if a frame skips a full turn.
    phaseAnchor = previous?.row.radius ?? current.radius;
    if (target === slider && previous && Number(current.pitch) > 0) {
      const shift = (Number(current.phase) - Number(previous.row.phase)) * Number(current.pitch) / 360000;
      phaseAnchor = String(Math.max(0, Number(previous.row.radius) + shift));
    }
  }
  const { state: next, reset } = reconcileRow(current, numberValue(wavelengthInput), numberValue(workingDistance),
    mode, previous, { edits: direct, variables: rowVariables, phaseAnchor });
  if (preview) preview.links.set(row, previous);
  rowLinks.set(row, next);
  const linked = next.row;
  row.dataset.angleSign = linked.angleSign;
  for (const input of fields) {
    const name = input.name;
    // Leave the native input buffer alone while typing a sign or decimal.
    if (input !== target && (linked[name] !== current[name] || reset.has(name) && numberText(input) !== linked[name])) {
      if (preview) preview.values.set(input, numberText(input));
      setNumber(input, linked[name]);
      if (variables.delete(input)) delete input.dataset.variable;
    }
    if (event && input !== target && !direct.has(name) && current[name] !== linked[name]
        && (current[name] === '' || linked[name] === '' || Number(linked[name]) !== Number(current[name]))) {
      highlightUpdate(input);
    }
    input.placeholder = (name === 'pitch' && linked.theta !== '' && Number(linked.theta) === 0)
      || (name === 'radius' && Math.abs(Number(linked.theta)) === 90) ? '∞' : '';
  }
}
function syncRows(event) {
  const input = event?.target;
  startPreview(input);
  const { valid, variables, blockedRows } = inspectParameters(form, editMode, event, polarizationInputs);
  drawPolarization();
  validInputs = valid;
  modeSwitch.setAttribute('aria-checked', String(editMode === 'pitch'));
  if (input === slider) {
    for (const field of variables) {
      const before = field.value;
      setNumber(field, numberText(field));
      if (field.value !== before && !field.hasAttribute('aria-invalid')) highlightUpdate(field);
    }
  }
  // Invalid data blanks both plots, but independent edit chains must still
  // advance in order, including during undo or restoration of an invalid draft.
  for (const row of waveList.children) {
    if (!blockedRows.has(row)) {
      syncRow(row, event, variables);
      const { workingDistance, row: linked } = rowLinks.get(row);
      const length = pathLengthUm(workingDistance, linked.radius === '' ? NaN : Number(linked.radius));
      setNumber(row.querySelector('[data-path]'), Number.isFinite(length) ? length : '');
    } else {
      setNumber(row.querySelector('[data-path]'), '');
      if (rowLinks.has(row)) continue;
      // A restored draft has no last valid calculation. Keep its inputs as
      // the baseline so correcting a bad pitch, angle, gap or wavelength
      // also expires the old overrides.
      rowLinks.set(row, { row: resolveRow(captureRow(row)), mode: editMode,
        wavelength: numberValue(wavelengthInput), workingDistance: numberValue(workingDistance) });
    }
  }
  varControl.hidden = variables.size === 0;
}
function showSpectrum(spectrum) {
  let message = '', style = '';
  if (spectrum?.error) {
    message = spectrum.error;
    style = 'error';
  } else if (spectrum?.fwhm > 0) {
    const count = spectrum.samples.length;
    if (count === 1 || count < spectrum.minSamples) {
      style = 'warning';
      message = count === 1 ? 'One sample uses only λ.' : 'The spectrum may be undersampled.';
      if (spectrum.minSamples > count) {
        message += validSamples(spectrum.minSamples)
          ? ` Try at least ${spectrum.minSamples} samples in Settings.`
          : ' The required sample count exceeds 10,001.';
      }
    }
  }
  spectrumStatus.hidden = !message;
  spectrumStatus.className = style;
  spectrumStatus.textContent = message;
}

function readParameters() {
  const rows = evaluatedRows();
  const wavelength = numberValue(wavelengthInput), gap = numberValue(workingDistance);
  const waves = currentWaves(rows, wavelength);
  const resolved = validInputs && rows.every(row => rowNames.every(name => name === 'pitch' && row.theta !== '' && Number(row.theta) === 0
    || row[name] !== '' && Number.isFinite(Number(row[name]))));
  const spread = numberValue(spreadInput);
  const spectrum = resolved && spectrumFor(waves, wavelength, spread, sampleCount, gap);
  const length = coherenceLengthNm(wavelength, spread);
  coherenceOutput.value = Number.isNaN(length) || spectrum?.error ? '—'
    : length === Infinity ? '∞' : `${Number(length.toPrecision(7))} nm`;
  if (spectrum?.error) spreadInput.setAttribute('aria-invalid', 'true');
  showSpectrum(ellipticity.hasAttribute('aria-invalid') ? { error: 'Enter a signed ellipticity from −1 to +1 in Settings.' }
    : angle.hasAttribute('aria-invalid') ? { error: 'Check the major-axis angle in Settings.' } : spectrum);
  const valid = resolved && !spectrum.error;
  refreshComponent();
  play.disabled = !valid || rows.length === 0 || view.value === 'intensity';
  if (play.disabled) stop();
  plots.classList.toggle('invalid-parameters', !valid);
  if (!valid) {
    parameters = null;
    showContrast(null);
    context.clearRect(0, 0, canvas.width, canvas.height);
    canvas.setAttribute('aria-label', 'Empty field');
    return false;
  }
  const amplitude = waves.reduce((sum, wave) => sum + wave.amplitude, 0);
  const ceiling = Math.max(1, amplitude ** 2);
  parameters = { waves, spectrum, gap, phases: sourcePhases(spectrum.samples, phaseSeed), ceiling };
  return true;
}
function render() {
  if (!parameters) return;
  const mode = view.value;
  const { waves, spectrum, gap, phases, ceiling } = parameters;
  fieldViewport.refresh();
  const bounds = fieldViewport.bounds();
  const spectral = spectrum.samples.length > 1;
  const total = component.value === 'combined';
  // The exposure changes with the optics and viewport, never with animation time.
  const cached = parameters.exposureBounds;
  if (!cached || cached.x !== bounds.x || cached.y !== bounds.y || cached.width !== bounds.width) {
    fillExposure(exposure, imaginary, canvas.width, canvas.height, bounds, waves, gap, spectrum, real);
    parameters.exposureBounds = bounds;
    showContrast(exposureStats(exposure));
  }
  if (mode === 'realSquared' && total) {
    fillRealSquared(combined, real, imaginary, canvas.width, canvas.height, bounds, waves, gap, spectrum.samples, phases, timeSeconds);
  } else if (mode !== 'intensity') {
    fillSnapshot(real, imaginary, canvas.width, canvas.height, bounds, waves, gap, spectrum.samples, phases, timeSeconds, fieldComponent);
  }
  colorField(real, imaginary, mode, ceiling, pixels.data, exposure, spectral, {
    normalize: normalize.checked, realTotal: mode === 'realSquared' && total ? combined : null
  });
  context.putImageData(pixels, 0, 0);
  document.querySelector('#intensity-max').textContent = intensityMax(mode, spectral, normalize.checked);
  canvas.parentElement.dataset.view = mode;
  document.querySelector('#intensity-label').textContent = intensityLabel(mode, spectral, component.value, normalize.checked);
  document.querySelector('#brightness-legend').hidden = mode === 'phase';
  document.querySelector('#phase-label').textContent = 'Phase · ' + component.value;
  document.querySelector('#phase-legend').hidden = mode === 'intensity' || mode === 'realSquared';
  canvas.setAttribute('aria-label', `${view.selectedOptions[0].textContent} ${component.value} heatmap, ${bounds.width} nm square, ${parameters.waves.length} waves`);
}

function tick(now) {
  if (!running) return;
  if (lastFrame !== null) {
    // Use one shared physical time: at base speed the first wave takes two
    // wall-clock seconds per period using the shared wavelength.
    timeSeconds += (now - lastFrame) / 1000 * (parameters.waves[0].wavelength * 1e-9 / LIGHT_SPEED) / 2 * playbackSpeed;
  }
  lastFrame = now;
  render();
  frameId = requestAnimationFrame(tick);
}

function stop() {
  running = false;
  cancelAnimationFrame(frameId);
  frameId = null;
  lastFrame = null;
  play.textContent = 'Run';
  play.setAttribute('aria-pressed', 'false');
}

play.addEventListener('click', () => {
  if (running) { stop(); return; }
  if (!readParameters() || parameters.waves.length === 0) return;
  running = true;
  lastFrame = null;
  play.textContent = 'Stop';
  play.setAttribute('aria-pressed', 'true');
  frameId = requestAnimationFrame(tick);
});

function changeSpeed(factor) {
  playbackSpeed = Math.max(1 / 64, Math.min(64, playbackSpeed * factor));
  slower.disabled = playbackSpeed === 1 / 64;
  faster.disabled = playbackSpeed === 64;
  slower.title = `Slower (${playbackSpeed / 2}×)`;
  faster.title = `Faster (${playbackSpeed * 2}×)`;
}
slower.addEventListener('click', () => changeSpeed(0.5));
faster.addEventListener('click', () => changeSpeed(2));

function update(event) {
  syncRows(event);
  if (readParameters()) render();
  gratings?.render();
}
function addWave(saved) {
  if (!saved) {
    saved = waveList.lastElementChild ? captureRow(waveList.lastElementChild) : {};
    delete saved.manualPhase;
    delete saved.manualRadius;
  }
  const row = waveTemplate.cloneNode(true), id = nextWaveId++;
  row.setAttribute('aria-label', `Row ${id}`);
  row.dataset.angleSign = saved.angleSign ?? (Number(saved.theta ?? 30) < 0 ? -1 : 1);
  for (const input of row.querySelectorAll('[data-parameter]')) {
    const label = row.querySelector(`label[for="${input.id}"]`);
    input.id = `${input.name}-${id}`;
    label.htmlFor = input.id;
    const value = input.name === 'efficiencyTE' ? saved.efficiencyTE ?? saved.efficiency : saved[input.name];
    if (value !== undefined) setNumber(input, value);
  }
  const color = row.querySelector('.row-color');
  color.id = color.name = `color-${id}`;
  setRowColor(color, saved.color);
  row.dataset.manualColor = String(Boolean(saved.manualColor));
  row.dataset.selected = String(Boolean(saved.selected));
  row.querySelector('[data-remove-row]').setAttribute('aria-label', `Remove row ${id}`);
  waveList.append(row);
  initialRows.set(row, saved);
  setRowAccess(row);
  formatNumbers(row); syncSelection();
  return row;
}
waveList.replaceChildren();
document.querySelector('#add').addEventListener('click', () => { addWave(); recolorRows(); update(); history?.checkpoint(); });
waveList.addEventListener('click', event => {
  const remove = event.target.closest('[data-remove-row]');
  if (!remove) return;
  remove.closest('tr').remove();
  recolorRows();
  syncSelection(); update(); history?.checkpoint();
});
modeSwitch.addEventListener('click', () => {
  editMode = editMode === 'wave' ? 'pitch' : 'wave';
  for (const row of waveList.children) setRowAccess(row);
  update();
  table.refresh(); history?.checkpoint();
});
form.addEventListener('submit', event => event.preventDefault());
// Settings owns program reset; a native form reset discards the linked values.
form.addEventListener('reset', event => event.preventDefault());
form.addEventListener('input', event => {
  if (event.target.matches('.row-color')) {
    event.target.defaultValue = event.target.value; event.target.closest('tr').dataset.manualColor = 'true';
  }
  update(event);
});
function restoreClearedValue(event) {
  if (event.target.matches('[name="phase"], [name="radius"]') && numberText(event.target) === '') update();
}
form.addEventListener('tablecommit', restoreClearedValue);
form.addEventListener('change', restoreClearedValue);
form.addEventListener('change', event => {
  if (event.target.matches('.row-color')) {
    event.target.defaultValue = event.target.value; event.target.closest('tr').dataset.manualColor = 'true'; update();
  }
});
normalize.addEventListener('change', render);
view.addEventListener('change', () => { if (readParameters()) render(); });
component.addEventListener('change', () => {
  if (view.value === 'realSquared') combineReal = component.value === 'combined';
  if (component.value !== 'combined') fieldComponent = component.value;
  if (readParameters()) render();
});
for (const field of polarizationInputs) {
  field.addEventListener('input', () => update());
  field.addEventListener('change', () => {
    if (!polarizationInputs.some(input => input.hasAttribute('aria-invalid'))) fieldComponent = incidentAxis();
    update();
  });
  field.addEventListener('keydown', event => { if (event.key === 'Enter') field.blur(); });
}
document.addEventListener('visibilitychange', () => { lastFrame = null; });
function syncSelection() {
  for (const row of waveList.children) {
    const selected = row.dataset.selected === 'true';
    row.classList.toggle('row-selected', selected); row.setAttribute('aria-selected', String(selected));
  }
}
fieldViewport = setupViewport(document.querySelector('.field-surface'), {
  getWidth: () => interferenceWidth(currentWaves(evaluatedRows(), numberValue(wavelengthInput)), numberValue(wavelengthInput)), elasticZoom: true, unit: 'nm', render
});
table = setupTable(document.querySelector('#wave-table'), {
  rowValues: captureRow,
  addRow: () => { addWave(); recolorRows(); },
  removeRows: rows => { rows.forEach(row => row.remove()); recolorRows(); syncSelection(); },
  duplicateRows: rows => {
    const copies = rows.map(captureRow);
    for (const row of waveList.children) row.dataset.selected = 'false';
    copies.forEach(values => addWave({ ...values, selected: true }));
    recolorRows(); syncSelection();
  },
  insertRows: (values, index) => {
    const before = waveList.children[index] ?? null;
    for (const row of waveList.children) row.dataset.selected = 'false';
    values.forEach(value => waveList.insertBefore(addWave({ ...value, selected: true }), before));
    recolorRows(); syncSelection();
  }
});
gratings = setupGratings({
  isValid: () => Boolean(parameters),
  getSamples: () => parameters?.spectrum.samples,
  getRows: () => evaluatedRows().map((row, i) => ({
    ...row, gratingAzimuth: gratingAzimuth(row), efficiency: parameters?.waves[i]?.efficiency ?? 0
  }))
});
const state = {
  capture: () => ({
    schemaVersion: 3, autoFramingVersion: 1, paletteVersion: 1, presetVersion: DEFAULT_PRESET, rows: captureRows(), editMode,
    ...(!varControl.hidden && { varValue: slider.valueAsNumber }),
    ...(!validInputs && { invalidFields: [...form.querySelectorAll('[data-parameter]')]
      .flatMap((field, i) => field.hasAttribute('aria-invalid') ? [i] : []) }),
    wavelength: numberText(wavelengthInput), spreadPercent: numberText(spreadInput), wavelengthSamples: sampleCount, phaseSeed,
    workingDistance: numberText(workingDistance), gratingWidth: numberText(gratingWidth),
    incidentPolarization: 'custom', polarizationAngle: numberText(angle), ellipticity: numberText(ellipticity),
    fieldComponent, combineReal, normalizeBrightness: normalize.checked, normalizeMask: normalizeMask.checked,
    view: view.value, fieldViewport: fieldViewport.capture(),
    layoutViewport: gratings.capture().viewport,
    timeSeconds, playbackSpeed, running, exportResolution, sweepPositions, projectName: projectName.value,
    projectSavedFingerprint: projectName.dataset.savedFingerprint ?? null, selectionMode: table?.isSelecting() ?? false
  }),
  restore: saved => {
    saved = normalizeLinkedState(saved);
    if (!saved) return;
    stop();
    const polarization = polarizationSettings(saved);
    setSlider(saved.varValue ?? .5);
    setNumber(angle, polarization.polarizationAngle);
    setNumber(ellipticity, polarization.ellipticity);
    combineReal = saved.combineReal === true;
    normalize.checked = saved.normalizeBrightness === true;
    normalizeMask.checked = saved.normalizeMask === true;
    fieldComponent = ['x', 'y', 'z'].includes(saved.fieldComponent) ? saved.fieldComponent : incidentAxis();
    setNumber(wavelengthInput, saved.wavelength ?? '3.1');
    setNumber(spreadInput, saved.spreadPercent ?? '0');
    sampleCount = validSamples(saved.wavelengthSamples) ? saved.wavelengthSamples : DEFAULT_SAMPLES;
    setNumber(document.querySelector('#wavelength-samples'), sampleCount);
    phaseSeed = validPhaseSeed(saved.phaseSeed) ? saved.phaseSeed : DEFAULT_PHASE_SEED;
    setNumber(document.querySelector('#phase-seed'), phaseSeed);
    setNumber(workingDistance, saved.workingDistance ?? '2000');
    setNumber(gratingWidth, saved.gratingWidth ?? '80');
    editMode = saved.editMode;
    waveList.replaceChildren(); nextWaveId = 1;
    saved.rows.forEach(addWave);
    // Preserve invalid older drafts across insertion of spread and the TE cells.
    const indices = (Array.isArray(saved.invalidFields) ? saved.invalidFields : []).map(index => {
      const i = saved.spreadPercent === undefined && index > 0 ? index + 1 : index;
      if (saved.rows[0]?.efficiencyTE !== undefined || i < 4) return i;
      return i + Math.floor((i - 4 + 2) / 6);
    });
    restoreInvalidFields(form, indices);
    syncRows();
    if (saved.paletteVersion !== 1 || needsPaletteRepair(saved.rows)) recolorRows(true);
    view.value = saved.view ?? 'complex';
    // Clamp saved views against the restored spectrum and polarizations.
    readParameters();
    fieldViewport.restore(saved.autoFramingVersion === 1 ? saved.fieldViewport : null);
    gratings.restore({ viewport: saved.autoFramingVersion === 1 ? saved.layoutViewport : null });
    timeSeconds = saved.timeSeconds ?? 0;
    playbackSpeed = saved.playbackSpeed ?? 1;
    changeSpeed(1);
    projectName.value = saved.projectName ?? 'Untitled';
    exportResolution = validResolution(saved.exportResolution) ? saved.exportResolution : DEFAULT_RESOLUTION;
    setNumber(document.querySelector('#export-resolution'), exportResolution);
    sweepPositions = validPositions(saved.sweepPositions) ? saved.sweepPositions : DEFAULT_POSITIONS;
    setNumber(document.querySelector('#sweep-positions'), sweepPositions);
    projectName.dataset.savedFingerprint = saved.projectSavedFingerprint ?? '';
    table.setSelectionMode(saved.selectionMode ?? false, false);
    render(); gratings.render(); table.refresh(); syncSelection(); formatNumbers();
    document.dispatchEvent(new Event('projectrestore'));
    if (saved.running && !play.disabled) play.click();
  }
};
state.restore({ schemaVersion: 3, rows: defaultRows(), wavelength: '3.1', editMode: 'pitch' });
const initialProgram = state.capture();
setupPersistence(state);
setupUpdates(state);

history = createHistory({
  capture: () => parameterSnapshot(state.capture()),
  restore: snapshot => state.restore({ ...state.capture(), ...snapshot }),
  onChange: ({ canUndo, canRedo }) => {
    document.querySelector('#undo').disabled = !canUndo;
    document.querySelector('#redo').disabled = !canRedo;
  }
});
document.querySelector('#undo').addEventListener('click', () => history.undo());
document.querySelector('#redo').addEventListener('click', () => history.redo());
document.querySelector('#refresh').addEventListener('click', () => {
  table.refresh(); update(); formatNumbers();
  document.dispatchEvent(new Event('checkupdates'));
});
document.addEventListener('tablecommit', () => history.checkpoint());
document.addEventListener('change', () => history.checkpoint());
document.addEventListener('keydown', event => {
  if (document.querySelector('dialog[open]')) return;
  if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'z') return;
  event.preventDefault(); event.stopPropagation();
  if (event.shiftKey) history.redo(); else history.undo();
}, true);

const projectControls = setupFileControls({ capture: state.capture, restore: saved => state.restore({ ...saved, presetVersion: DEFAULT_PRESET }), checkpoint: () => history.checkpoint() });
setupExport({ capture: state.capture, fieldBounds: () => fieldViewport.bounds(), maskBounds: gratings.exportBounds, valid: readParameters,
  prepare: projectControls.ensureProjectName, onExport: projectControls.markSaved });
setupPreferences({
  getPositions: () => sweepPositions, setPositions: value => { sweepPositions = value; },
  getResolution: () => exportResolution, setResolution: value => { exportResolution = value; },
  getSamples: () => sampleCount, setSamples: value => {
    sampleCount = value;
    if (readParameters()) render();
    gratings.render();
  },
  getSeed: () => phaseSeed, setSeed: value => {
    phaseSeed = value;
    if (readParameters()) render();
  },
  resetProgram: () => {
    history.checkpoint();
    const current = state.capture();
    state.restore({ ...initialProgram, projectName: current.projectName, projectSavedFingerprint: current.projectSavedFingerprint,
      exportResolution: current.exportResolution, sweepPositions: current.sweepPositions, wavelengthSamples: current.wavelengthSamples, phaseSeed: current.phaseSeed });
    history.checkpoint(); document.dispatchEvent(new Event('viewchange'));
  }
});
setupTableLayout(document.querySelector('#wave-table'));

setupPageControls();
