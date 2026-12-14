import { numberValue, setNumber } from './numbers.js';
export const APP_VERSION = '1.5.3';
export const DEFAULT_RESOLUTION = 640;
export const DEFAULT_SAMPLES = 257;
export const DEFAULT_POSITIONS = 100;
export const validPositions = value => Number.isInteger(value) && value >= 1 && value <= 10001;
export const DEFAULT_PHASE_SEED = 35;
export const validPhaseSeed = value => Number.isInteger(value) && value >= 0 && value <= 0xffffffff;
export const validResolution = value => Number.isInteger(value) && value >= 1 && value <= 4096;
export const validSamples = value => Number.isInteger(value) && value >= 1 && value <= 10001;

export function setupPreferences({ getResolution, setResolution, getSamples, setSamples, getSeed, setSeed, getPositions, setPositions, resetProgram }) {
  const dialog = document.querySelector('#app-settings');
  const resolution = document.querySelector('#export-resolution');
  const samples = document.querySelector('#wavelength-samples');
  const positions = document.querySelector('#sweep-positions');
  const seed = document.querySelector('#phase-seed');
  function refresh() {
    setNumber(positions, getPositions());
    setNumber(seed, getSeed());
    setNumber(resolution, getResolution());
    setNumber(samples, getSamples());
  }
  document.querySelector('#app-version').textContent = `Version ${APP_VERSION}`;
  document.querySelector('#open-settings').addEventListener('click', () => {
    refresh(); dialog.showModal(); document.body.classList.add('settings-open');
  });
  document.querySelector('#close-settings').addEventListener('click', () => dialog.close());
  document.querySelector('#reset-program').addEventListener('click', () => { resetProgram(); dialog.close(); });
  resolution.addEventListener('input', () => {
    const value = numberValue(resolution);
    if (validResolution(value)) setResolution(value);
  });
  samples.addEventListener('change', () => {
    const value = numberValue(samples);
    if (validSamples(value)) setSamples(value);
    else setNumber(samples, getSamples());
  });
  positions.addEventListener('change', () => {
    const value = numberValue(positions);
    if (validPositions(value)) setPositions(value);
    else setNumber(positions, getPositions());
  });
  seed.addEventListener('change', () => {
    const value = numberValue(seed);
    if (validPhaseSeed(value)) setSeed(value);
    else setNumber(seed, getSeed());
  });
  dialog.addEventListener('close', () => {
    refresh(); document.body.classList.remove('settings-open');
  });
}
