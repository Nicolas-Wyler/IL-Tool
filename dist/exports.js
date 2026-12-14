import { spectrumFor, coherenceLengthNm, fillExposure, fillSnapshot, sourcePhases, fillRealSquared } from './spectrum.js';
import { createSweepResolver, positionProject } from './sweep-parameters.js';
import { interferenceWidth, maskBounds, maskWidth, maskViewCenter } from './framing.js';
import { resolveProject, rowNames } from './parameter-inputs.js';
import { incidentJones, colorField, exposureStats, intensityLabel, intensityMax } from './field.js';
import { waveFromRow, gratingAzimuth } from './linked-rows.js';
import { fillCenterSquares, footprintSquare, maskBrightness } from './center-squares.js';
import { pathLengthUm, rowGeometry } from './grating-geometry.js';
import { scaleLength, scaleLabel } from './viewport.js';
import { projectFilename, serializeSettings } from './settings.js';
import { createZipWriter, matrixCSVChunks, additiveRegions, intersectPolygon } from './export-data.js';

const SIZE = 640;
const xml = value => String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[ch]);
const pointText = polygon => polygon.map(p => `${p.x},${p.y}`).join(' ');
const text = (x, y, label, size, anchor = 'start') => `<text x="${x}" y="${y}" font-family="Helvetica,Arial,sans-serif" font-size="${size}" text-anchor="${anchor}" fill="white">${xml(label)}</text>`;
const gradients = '<defs><linearGradient id="brightness"><stop stop-color="black"/><stop offset="1" stop-color="white"/></linearGradient><linearGradient id="phase">'
  + ['#0ff','#00f','#f0f','#f00','#ff0','#0f0','#0ff'].map((color, i) => `<stop offset="${i / 6}" stop-color="${color}"/>`).join('') + '</linearGradient></defs>';
const svg = (contents, resolution = SIZE) => `<svg xmlns="http://www.w3.org/2000/svg" width="${resolution}" height="${resolution}" viewBox="0 0 ${SIZE} ${SIZE}">${contents}</svg>`;

function scaleSVG(bounds, unit, displaySize) {
  const s = SIZE / displaySize, length = scaleLength(bounds.width), width = length / bounds.width * SIZE;
  const right = SIZE - 12 * s, bottom = SIZE - 12 * s;
  return `<g style="filter:drop-shadow(0 1px 1px black)">${text(right - width / 2, bottom - 10 * s, scaleLabel(length, unit), 10 * s, 'middle')}`
    + `<path d="M${right - width},${bottom - 5 * s}v${5 * s}h${width}v${-5 * s}" fill="none" stroke="white" stroke-width="${s}"/></g>`;
}

function legendSVG(mode, displaySize, spectral, component, normalize) {
  const s = SIZE / displaySize, width = Math.min(SIZE / 2, 212 * s), x = 12 * s;
  const complex = mode === 'complex', brightness = mode !== 'phase', phase = mode === 'phase' || complex;
  const height = (14 + (complex ? 2 : 1) * 26) * s, y = SIZE - 12 * s - height;
  const left = x + 9 * s, right = x + width - 9 * s, rampWidth = right - left;
  const labels = (baseline, a, b, c) => text(left, baseline, a, 8 * s) + text((left + right) / 2, baseline, b, 8 * s, 'middle') + text(right, baseline, c, 8 * s, 'end');
  const ramp = (top, id) => `<rect x="${left}" y="${top}" width="${rampWidth}" height="${12 * s}" fill="url(#${id})" stroke="#383b44" stroke-width="${s}"/>`;
  let result = gradients + `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${5 * s}" fill="#101114" fill-opacity=".7" stroke="#ffffff" stroke-opacity=".15" stroke-width="${s}"/>`;
  let top = y + 7 * s;
  if (brightness) {
    const label = intensityLabel(mode, spectral, component, normalize), max = intensityMax(mode, spectral, normalize);
    if (complex) { result += labels(top + 8 * s, '0', label, max); top += 14 * s; }
    result += ramp(top, 'brightness'); top += 12 * s;
    if (!complex) { result += labels(top + 11 * s, '0', label, max); top += 14 * s; }
  }
  if (phase) result += ramp(top, 'phase') + labels(top + 23 * s, '−π', 'Phase · ' + component, 'π');
  return result;
}

function originSVG(bounds, displaySize) {
  const x = (.5 - bounds.x / bounds.width) * SIZE, y = (.5 + bounds.y / bounds.width) * SIZE;
  const s = SIZE / displaySize;
  return `<path d="M${x - 4.5 * s},${y}h${9 * s}M${x},${y - 4.5 * s}v${9 * s}" stroke="#e6e8ed" stroke-width="${s}"/>`;
}

function maskExport(snapshot, bounds, buffers, waves, samples) {
  const { resolution, canvas, context, pixels, maskSize: displaySize, averaged } = buffers;
  const width = Number(snapshot.gratingWidth), lambda = Number(snapshot.wavelength), distance = Number(snapshot.workingDistance);
  const toPixel = polygon => polygon.map(p => ({ x: ((p.x - bounds.x) / bounds.width + .5) * SIZE, y: (.5 - (p.y - bounds.y) / bounds.width) * SIZE }));
  const boundary = [{ x: bounds.x - bounds.width / 2, y: bounds.y - bounds.width / 2 }, { x: bounds.x + bounds.width / 2, y: bounds.y - bounds.width / 2 },
    { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.width / 2 }, { x: bounds.x - bounds.width / 2, y: bounds.y + bounds.width / 2 }];
  const squares = [], centered = [], gratings = [], rows = ['type,source_row,vertex,x_um,y_um,normalized_intensity,color'];
  snapshot.rows.forEach((row, index) => {
    const azimuth = gratingAzimuth(row), efficiency = waves[index].efficiency;
    const layout = rowGeometry(row, lambda, distance, width, azimuth);
    if (!layout) return;
    squares.push(footprintSquare(layout, width, azimuth, efficiency, distance, samples));
    if (efficiency > 0) centered.push({ polygon: layout.footprint.corners, weight: efficiency });
    gratings.push({ polygon: layout.grating.corners, color: row.color, row: index + 1 });
  });
  const { range } = fillCenterSquares(pixels.data, resolution, resolution, bounds, squares, snapshot.normalizeMask, averaged);
  const smeared = squares.some(square => square.profile);
  let contents = '<rect width="640" height="640" fill="black"/><defs><clipPath id="viewport"><rect width="640" height="640"/></clipPath></defs><g clip-path="url(#viewport)">';
  if (smeared) {
    // Keep mask outlines vector. A spectral layer can have thousands of
    // overlapping polygons per grating, so embed the actual sampled map.
    context.putImageData(pixels, 0, 0);
    contents += `<image href="${canvas.toDataURL('image/png')}" width="640" height="640"/>`;
  } else {
    for (const region of additiveRegions(centered)) {
      const clipped = intersectPolygon(region.polygon, boundary);
      if (!clipped.length) continue;
      const brightness = maskBrightness(region.weight, range);
      contents += `<polygon points="${pointText(toPixel(clipped))}" fill="rgb(${brightness * 100}%,${brightness * 100}%,${brightness * 100}%)"/>`;
      clipped.forEach((p, i) => rows.push(`center,,${i},${p.x},${p.y},${brightness},`));
    }
  }
  const s = SIZE / displaySize;
  for (const grating of gratings) {
    contents += `<polygon points="${pointText(toPixel(grating.polygon))}" fill="${grating.color}" fill-opacity=".2" stroke="${grating.color}" stroke-width="${1.5 * s}"/>`;
    intersectPolygon(grating.polygon, boundary).forEach((p, i) => rows.push(`grating,${grating.row},${i},${p.x},${p.y},,${grating.color}`));
  }
  contents += originSVG(bounds, displaySize) + '</g>';
  return { drawing: svg(contents + scaleSVG(bounds, 'µm', displaySize), resolution), data: rows.join('\n') + '\n', range, smeared };
}

async function pngWithOverlays(canvas, overlays, resolution) {
  const drawing = svg(`<image href="${canvas.toDataURL('image/png')}" width="640" height="640"/>${overlays}`, resolution);
  const url = URL.createObjectURL(new Blob([drawing], { type: 'image/svg+xml' }));
  try {
    const image = new Image(); image.src = url; await image.decode();
    const result = document.createElement('canvas'); result.width = result.height = resolution;
    result.getContext('2d').drawImage(image, 0, 0);
    return await new Promise((resolve, reject) => result.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not create image.')), 'image/png'));
  } finally { URL.revokeObjectURL(url); }
}

function makeFrame(snapshot, evaluated, field, mask) {
  const lambda = Number(evaluated.wavelength), gap = Number(evaluated.workingDistance);
  const waves = evaluated.rows.map(row => waveFromRow(row, lambda, snapshot.incidentPolarization,
    Number(evaluated.polarizationAngle), Number(evaluated.ellipticity)));
  const spectrum = spectrumFor(waves, lambda, Number(evaluated.spreadPercent), snapshot.wavelengthSamples, gap);
  if (spectrum.error) throw new Error(spectrum.error);
  if (!field) {
    const { zoom, x, y } = snapshot.fieldViewport;
    field = { x, y, width: interferenceWidth(waves, lambda) / zoom };
    const rows = evaluated.rows.map((row, i) => ({ ...row, gratingAzimuth: gratingAzimuth(row), efficiency: waves[i].efficiency }));
    const extent = maskBounds(rows, lambda, gap, Number(evaluated.gratingWidth), spectrum.samples);
    const layout = snapshot.layoutViewport;
    mask = { x: layout.x, y: layout.y, width: maskWidth(extent) / layout.zoom };
    Object.assign(mask, maskViewCenter(extent, mask));
  }
  snapshot.layoutViewport = { ...snapshot.layoutViewport, x: mask.x, y: mask.y };
  return { snapshot, evaluated, field, mask, waves, spectrum };
}

function createBuffers(resolution, combineReal) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = resolution;
  const context = canvas.getContext('2d');
  const matrix = () => new Float64Array(resolution * resolution);
  return { resolution, canvas, context, pixels: context.createImageData(resolution, resolution),
    real: matrix(), imaginary: matrix(), averaged: matrix(), realTotal: combineReal ? matrix() : null };
}

// Flush each dataset before reusing the buffers for the next slider position.
async function writeFrame(writer, folder, frame, buffers, signal) {
  const { snapshot, evaluated, field, mask, waves, spectrum } = frame;
  const { resolution, real, imaginary, averaged, realTotal, canvas, context, pixels, fieldSize } = buffers;
  const ceiling = Math.max(1, waves.reduce((sum, wave) => sum + wave.amplitude, 0) ** 2);
  const gap = Number(evaluated.workingDistance);
  const spectral = spectrum.samples.length > 1;
  const phases = sourcePhases(spectrum.samples, snapshot.phaseSeed);
  const component = snapshot.fieldComponent;
  const normalize = snapshot.normalizeBrightness;
  // Flush the raw layout before reusing its grid for the right-hand exposure.
  const left = maskExport(evaluated, mask, buffers, waves, spectrum.samples);
  await writer.add(folder + 'mask-intensity.csv', matrixCSVChunks(resolution, resolution, i => averaged[i]));
  signal.throwIfAborted();
  fillExposure(averaged, imaginary, resolution, resolution, field, waves, gap, spectrum, real);
  if (realTotal) fillRealSquared(realTotal, real, imaginary, resolution, resolution, field, waves, gap, spectrum.samples, phases, snapshot.timeSeconds);
  fillSnapshot(real, imaginary, resolution, resolution, field, waves, gap, spectrum.samples, phases, snapshot.timeSeconds, component);
  const exposure = exposureStats(averaged);
  const files = [{ name: 'mask.svg', data: left.drawing }, { name: 'mask-polygons.csv', data: left.data },
    { name: projectFilename(snapshot.projectName), data: serializeSettings(snapshot) }];
  files.push({ name: 'polarization.csv', data: 'row,azimuth_deg,eta_TM,eta_TE,TM_power,TE_power,total_power\n'
    + waves.map((w, i) => [i + 1, w.azimuth, evaluated.rows[i].efficiency, evaluated.rows[i].efficiencyTE,
      w.polarization.tmPower, w.polarization.tePower, w.efficiency].join(',')).join('\n') + '\n' });
  if (spectrum.fwhm > 0) files.push({ name: 'spectrum.csv', data: 'wavelength_nm,weight,source_phase_rad\n'
    + spectrum.samples.map((s, j) => `${s.wavelength},${s.weight},${phases[j]}`).join('\n') + '\n' });
  const modes = [['complex','complex-field'], ['intensity','intensity'], ['phase','phase'], ['realSquared','real-squared']];
  for (const [mode, name] of modes) {
    signal.throwIfAborted();
    const combined = mode === 'realSquared' && snapshot.combineReal;
    colorField(real, imaginary, mode, ceiling, pixels.data, averaged, spectral, { realTotal, normalize });
    context.putImageData(pixels, 0, 0);
    const overlays = originSVG(field, fieldSize) + legendSVG(mode, fieldSize, spectral, combined ? 'combined' : component, normalize)
      + scaleSVG(field, 'nm', fieldSize);
    files.push({ name: `${name}.png`, data: await pngWithOverlays(canvas, overlays, resolution) });
  }
  const values = {
    'complex-real': i => real[i], 'complex-imaginary': i => imaginary[i],
    intensity: i => averaged[i],
    'phase-radians': i => Math.atan2(imaginary[i], real[i]), 'real-squared': i => realTotal ? realTotal[i] : real[i] ** 2
  };
  for (const [name, value] of Object.entries(values)) files.push({ name: `${name}.csv`, data: matrixCSVChunks(resolution, resolution, value) });
  files.push({ name: 'coordinates.csv', data: 'pixel,x_nm,y_nm\n' + Array.from({ length: resolution }, (_, i) =>
    `${i},${field.x + ((i + .5) / resolution - .5) * field.width},${field.y + (.5 - (i + .5) / resolution) * field.width}`).join('\n') + '\n' });
  const { projectSavedFingerprint, ...settings } = snapshot;
  const polarizationAngleDeg = Number(evaluated.polarizationAngle), ellipticity = Number(evaluated.ellipticity);
  files.push({ name: 'metadata.json', data: JSON.stringify({ settings, fieldBoundsNm: field, maskBoundsUm: mask,
    evaluated: { polarizationAngleDeg, ellipticity, wavelengthNm: Number(evaluated.wavelength), gapUm: gap, gratingWidthUm: Number(evaluated.gratingWidth),
      spreadPercent: Number(evaluated.spreadPercent), rows: evaluated.rows.map(row => Object.fromEntries(
        rowNames.map(key => [key, row[key] === '' ? null : Number(row[key])]))) },
    mask: {
      source: 'mask-intensity.csv', bounds: 'maskBoundsUm', displayRange: left.range,
      quantity: 'sum of wavelength-weighted TM and TE diffracted powers per unit incident intensity on each grating, without interference',
      brightness: snapshot.normalizeMask ? 'visible min to max, uniform nonzero white' : 'divided by the number of gratings including dark orders',
      drawing: left.smeared ? 'raster footprints with vector grating polygons' : 'vector footprints and gratings'
    },
    exposure: { ...exposure, source: 'raw intensity.csv', contrastDefinition: '(max − min) / (max + min)' },
    polarization: {
      incident: snapshot.incidentPolarization, component, axes: 'x right, y up, z from mask to wafer',
      efficiency: 'efficiency = TM, efficiencyTE = TE, fractions of the corresponding input power, fixed across the band',
      polarizationAngleDeg, ellipticity,
      incidentJones: incidentJones(snapshot.incidentPolarization, polarizationAngleDeg, ellipticity),
      convention: 'each coordinate is [real, imaginary] with exp(−iωt), unit input power. Major-axis angle from +x toward +y. Ellipticity is the signed minor/major amplitude ratio. Facing the source, +1 turns counterclockwise (L) and −1 clockwise (R).',
      phase: 'common row phase added to the incident projections, no extra retardance or polarization conversion',
      intensity: 'sum of |Ex|² + |Ey|² + |Ez|² weighted over wavelengths',
      fieldFiles: 'complex and phase use the selected component. The other axes have suffixed real and imaginary CSVs.',
      realSquared: snapshot.combineReal ? 'sum of squared real components x, y, z' : component
    },
    pathLengthsUm: evaluated.rows.map(row => pathLengthUm(gap, Number(row.radius))),
    spectrum: {
      centerNm: Number(evaluated.wavelength), spreadPercent: Number(evaluated.spreadPercent), fwhmNm: spectrum.fwhm,
      profile: spectrum.fwhm > 0 ? 'sinc² in wavelength, first zero to first zero, normalized midpoint weights' : 'monochromatic',
      samplesUsed: spectrum.samples.length, estimatedMinimumSamples: spectrum.minSamples,
      estimatedCoherenceLengthNm: spectrum.fwhm === 0 ? 'Infinity' : coherenceLengthNm(Number(evaluated.wavelength), Number(evaluated.spreadPercent)),
      intensity: spectral ? 'weighted mean of intensities at fixed mask geometry' : 'central wavelength',
      otherViews: spectral ? 'instantaneous complex field, phase and real part squared at settings.timeSeconds' : 'central wavelength',
      sourcePhases: spectral ? 'one seeded phase per wavelength shared by all gratings, sqrt(weight) amplitudes, exp(-iωt)' : 'zero',
      rowPhase: 'φ₀ + g[kz(λ) − kz(λ₀)] at wafer origin with fixed transverse wavevector',
      maskFootprints: spectral ? 'fixed gratings, weighted square footprints at each wavelength' : 'central wavelength'
    },
    matrixShape: [resolution, resolution], samples: 'pixel centers; columns increase x; rows decrease y',
    units: { real: 'a.u.', imaginary: 'a.u.', intensity: 'a.u.', phase: 'radians', realSquared: 'a.u.' },
    displayIntensityDivisor: normalize ? null : ceiling,
    brightness: normalize ? 'linear min to max per image, uniform nonzero fields white, zero black, phase unchanged'
      : 'intensity divided by displayIntensityDivisor',
    snapshotBrightness: normalize ? 'linear per-image normalization' : spectral ? 'x / (x + 0.5) with x = raw intensity / displayIntensityDivisor' : 'linear',
    csvValues: 'raw, unnormalized; phase at exact zero is undefined' }, null, 2) });
  for (const file of files) {
    signal.throwIfAborted();
    await writer.add(folder + file.name, file.data);
  }
  for (const axis of ['x', 'y', 'z']) {
    if (axis === component) continue;
    signal.throwIfAborted();
    fillSnapshot(real, imaginary, resolution, resolution, field, waves, gap, spectrum.samples, phases, snapshot.timeSeconds, axis);
    await writer.add(folder + 'complex-real-' + axis + '.csv', matrixCSVChunks(resolution, resolution, i => real[i]));
    await writer.add(folder + 'complex-imaginary-' + axis + '.csv', matrixCSVChunks(resolution, resolution, i => imaginary[i]));
  }
  return exposure;
}

function sweepProgress(controller) {
  const progress = document.createElement('div'), status = document.createElement('span');
  progress.className = 'update-toast sweep-progress';
  status.role = 'status';
  const cancel = document.createElement('button');
  cancel.type = 'button'; cancel.textContent = 'Cancel';
  cancel.addEventListener('click', () => { controller.abort(); cancel.disabled = true; });
  progress.append(status, cancel);
  document.body.append(progress);
  return { remove: () => progress.remove(), update: text => { status.textContent = text; } };
}

async function writeSweep(writer, snapshot, buffers, progress, signal) {
  const resolve = createSweepResolver(snapshot);
  const count = snapshot.sweepPositions;
  const perRow = ['theta_deg', 'phase_deg', 'pitch_nm', 'eta_TM', 'eta_TE', 'azimuth_deg', 'radius_um', 'path_um'];
  const headers = ['step', 'var', 'folder', 'status', 'intensity_min', 'intensity_max', 'contrast',
    'wavelength_nm', 'spread_percent', 'gap_um', 'grating_width_um', 'field_width_nm',
    ...snapshot.rows.flatMap((_, i) => perRow.map(name => 'row' + (i + 1) + '_' + name)),
    'incident_polarization', 'polarization_angle_deg', 'ellipticity'];
  const records = [headers.join(',')];
  let invalid = 0;
  for (let i = 0; i < count; i++) {
    signal.throwIfAborted();
    const position = Math.round(10000 * i / (count - 1)) / 10000;
    const folder = 'sweep/' + String(i + 1).padStart(5, '0') + '/';
    progress.update('Exporting ' + (i + 1) + ' / ' + count);
    // Allow the browser to handle cancellation even on a run of invalid steps.
    await new Promise(resolve => setTimeout(resolve, 0));
    let frame;
    try {
      const evaluated = resolve(position);
      frame = makeFrame(positionProject(snapshot, evaluated), evaluated);
    } catch (error) {
      // An invalid optical input at one position must not lose the other steps.
      invalid++;
      const inputs = serializeSettings({ ...snapshot, varValue: position, running: false });
      await writer.add(folder + 'error.txt', 'var = ' + position + '\n' + error.message
        + '\n\nAttempted inputs (linked values could not be computed):\n' + inputs + '\n');
      records.push([i + 1, position, folder, 'invalid', ...Array(headers.length - 4).fill('')].join(','));
      continue;
    }
    const stats = await writeFrame(writer, folder, frame, buffers, signal);
    const p = frame.evaluated;
    records.push([i + 1, position, folder, 'ok', stats.min, stats.max, stats.contrast,
      p.wavelength, p.spreadPercent, p.workingDistance, p.gratingWidth, frame.field.width,
      ...p.rows.flatMap(row => [...rowNames.map(key => row[key]), pathLengthUm(Number(p.workingDistance), Number(row.radius))]),
      p.incidentPolarization, p.polarizationAngle, p.ellipticity].join(','));
  }
  await writer.add('sweep.csv', records.join('\n') + '\n');
  return invalid;
}

function message(text) {
  const toast = document.createElement('div'); toast.className = 'update-toast'; toast.role = 'status';
  toast.textContent = text; document.body.append(toast); setTimeout(() => toast.remove(), 5000);
}

export function setupExport({ capture, fieldBounds, maskBounds: getMaskBounds, valid, prepare, onExport }) {
  const button = document.querySelector('#export');
  button.addEventListener('click', async () => {
    if (!valid() || !await prepare()) return;
    button.disabled = true; button.setAttribute('aria-busy', 'true');
    const controller = new AbortController(), { signal } = controller;
    let output, progress;
    try {
      // One time, seed, geometry and set of input expressions for the entire ZIP.
      const snapshot = capture();
      const frame = makeFrame(snapshot, resolveProject(snapshot), fieldBounds(), getMaskBounds());
      const resolution = snapshot.exportResolution ?? SIZE;
      const fieldSize = document.querySelector('.field-surface').getBoundingClientRect().width;
      const maskSize = document.querySelector('.placeholder-square').getBoundingClientRect().width;
      const count = snapshot.varValue !== undefined && snapshot.sweepPositions > 1 ? snapshot.sweepPositions : 0;
      const name = projectFilename(snapshot.projectName).replace(/\.iltool$/, '.zip');
      // Send potentially very large sweeps directly to a file when supported.
      if (count && (count + 1) * resolution ** 2 * 190 > 512 * 1024 ** 2 && window.top === window && window.showSaveFilePicker) {
        const handle = await window.showSaveFilePicker({ suggestedName: name,
          types: [{ description: 'ZIP archive', accept: { 'application/zip': ['.zip'] } }] });
        output = await handle.createWritable();
      }
      if (count) {
        progress = sweepProgress(controller);
        progress.update('Exporting current view');
      }
      const writer = createZipWriter({ compress: count > 0, write: output ? bytes => output.write(bytes) : undefined });
      const buffers = { ...createBuffers(resolution, snapshot.combineReal), fieldSize, maskSize };
      await writeFrame(writer, '', frame, buffers, signal);
      const invalid = count ? await writeSweep(writer, snapshot, buffers, progress, signal) : 0;
      signal.throwIfAborted();
      progress?.update('Finishing export');
      const zip = await writer.close();
      signal.throwIfAborted();
      if (output) {
        await output.close(); output = null;
      } else {
        const url = URL.createObjectURL(zip), link = document.createElement('a');
        link.href = url; link.download = name; link.click();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      }
      onExport(snapshot);
      if (invalid) message(invalid + ' invalid sweep position(s). See sweep.csv and the error files.');
    } catch (error) {
      if (output) await output.abort().catch(() => {});
      if (error.name !== 'AbortError') message(error.message || 'Could not export plots.');
    } finally {
      progress?.remove();
      button.disabled = false; button.removeAttribute('aria-busy');
    }
  });
}
