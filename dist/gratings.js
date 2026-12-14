import { numberValue } from './numbers.js';
import { maskBounds, maskWidth, maskViewCenter, centerIfFits } from './framing.js';
import { setupViewport } from './viewport.js';
import { rowGeometry } from './grating-geometry.js';
import { fillCenterSquares, footprintSquare } from './center-squares.js';

export function normalizeGratingState(saved) {
  if (!saved || !Array.isArray(saved.rows)) return null;
  const schema = Number(saved.schemaVersion) || 1;
  const fields = Array.isArray(saved.fields) ? [...saved.fields] : [];
  if (schema < 3) {
    const oldWidthNm = Number(fields[2]);
    // Replace the old dummy default; preserve the physical size of custom views.
    fields[2] = Number.isFinite(oldWidthNm) && oldWidthNm > 0 && oldWidthNm !== 100
      ? String(oldWidthNm / 1000) : '2000';
  }
  return {
    schemaVersion: 3,
    ...(saved.viewport ? { viewport: saved.viewport } : {}),
    rows: saved.rows.filter(Array.isArray).map(values => [
      schema < 2 ? '64' : String(values[0] ?? '64'),
      String(values[1] ?? '1'), String(values[2] ?? '0'),
      ...(typeof values[3] === 'string' && /^#[0-9a-f]{6}$/i.test(values[3]) ? [values[3]] : [])
    ]),
    fields
  };
}

export function setupGratings({ getRows, getSamples, isValid }) {
  const wavelength = document.querySelector('#wavelength');
  const workingDistance = document.querySelector('#working-distance');
  const gratingWidth = document.querySelector('#grating-width');
  const plot = document.querySelector('.placeholder-square');
  const normalize = document.querySelector('#normalize-mask');
  normalize.addEventListener('change', render);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.classList.add('grating-drawing');
  svg.setAttribute('aria-hidden', 'true');
  plot.prepend(svg);
  const centerCanvas = document.createElement('canvas');
  centerCanvas.width = centerCanvas.height = 640;
  centerCanvas.className = 'center-squares';
  centerCanvas.setAttribute('aria-hidden', 'true');
  svg.before(centerCanvas);
  const context = centerCanvas.getContext('2d', { alpha: false });
  const pixels = context.createImageData(640, 640);
  const intensity = new Float64Array(640 * 640);
  const geometry = () => maskBounds(getRows(), numberValue(wavelength), numberValue(workingDistance), numberValue(gratingWidth), getSamples());
  const viewport = setupViewport(plot, { getWidth: () => maskWidth(geometry()), recenter: bounds => maskViewCenter(geometry(), bounds), minZoom: .5, elasticZoom: true, unit: 'µm', render });
  function clear() {
    svg.replaceChildren();
    context.fillStyle = 'black';
    context.fillRect(0, 0, 640, 640);
    plot.setAttribute('aria-label', 'Empty grating layout');
  }
  function render() {
    clear();
    if (!isValid()) return;
    viewport.refresh();
    const lambda = numberValue(wavelength), distance = numberValue(workingDistance);
    const width = numberValue(gratingWidth), bounds = viewport.bounds(), side = bounds.width;
    if (![lambda, distance, width, side].every(Number.isFinite)
        || lambda <= 0 || distance < 0 || width <= 0 || side <= 0) return;
    svg.setAttribute('viewBox', `${bounds.x - side / 2} ${-bounds.y - side / 2} ${side} ${side}`);
    const centers = [];
    let count = 0;
    for (const row of getRows()) {
      const azimuth = row.gratingAzimuth;
      const layout = rowGeometry(row, lambda, distance, width, azimuth);
      if (!layout) continue;
      centers.push(footprintSquare(layout, width, azimuth, row.efficiency, distance, getSamples()));
      const polygon = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
      polygon.setAttribute('points', layout.grating.corners.map(point => `${point.x},${-point.y}`).join(' '));
      polygon.classList.add('grating-outline');
      polygon.style.stroke = polygon.style.fill = row.color;
      polygon.style.fillOpacity = '0.2';
      svg.append(polygon);
      count++;
    }
    fillCenterSquares(pixels.data, 640, 640, bounds, centers, normalize.checked, intensity);
    context.putImageData(pixels, 0, 0);
    plot.setAttribute('aria-label', `Grating layout and diffracted power, ${count} squares, ${side} µm square view`);
  }
  // Export can run before the recenter animation finishes after a radius edit.
  // Use the final center when the whole layout fits, preserving zoomed crops.
  function exportBounds() {
    const view = viewport.bounds();
    return { ...view, ...centerIfFits(geometry(), view.width) };
  }
  return { render, exportBounds,
    capture: () => ({ viewport: viewport.capture() }),
    restore: saved => {
      viewport.restore(saved?.viewport);
    }
  };
}
