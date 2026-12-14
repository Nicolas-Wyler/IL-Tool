# IL Tool

Interference lithography visualizer with linked wave/grating parameters, spectrally averaged intensity, coherent field views, mask layout, playback, and project export/import.

[Open IL Tool](https://nicolas-wyler.github.io/IL-Tool/)

**Initial phase** and **Distance from center** start at their calculated values. Edit either cell to update the other. Automatically changed cells light up briefly. Clearing either cell and pressing Enter restores both defaults for the current geometry.

Changing distance moves the entire grating and its projected footprint. It also recalculates the initial phase at the wafer center while keeping the diffraction angle fixed. Moving one grating outward by a quarter of its pitch adds 90° to its inward first order. A full pitch adds 360° and leaves the interference pattern unchanged.

Changing the phase picks the nearest nonnegative distance to the position at the start of the edit. At zero diffraction angle, translating the grating cannot shift the phase, so the two fields remain independent. Projects and pastes that supply both values explicitly keep them until you edit one.

Changing a row’s pitch or diffraction angle recalculates both values for that row. Changing the mask-wafer gap recalculates both for every row. Wavelength changes recalculate phase in both modes and distance only in pitch mode. Recalculation replaces any previous override in the affected cells, including formulas. Unrelated edits leave overrides in place.

### Wavelength spread

**Spread Δλ/λ (%)** sets the full width at half maximum (FWHM) of the wavelength spectrum. Enter `4` for 4%. A 10 nm center wavelength then has a 0.4 nm FWHM. Zero spread keeps the single-wavelength calculation and is the default for new and older projects.

- **Coherence length** shows the estimate λ²/Δλ in nm, or ∞ at zero spread. It gives a scale for comparing optical paths. The solver integrates the spectrum directly without a hard cutoff.
- **Path length** shows the geometric distance √(g² + r²) in µm from each grating center to the wafer center. Changing the center distance moves that grating. Its pitch still sets the diffraction angle.
- **Settings → Wavelength samples** accepts 1 to 10,001 samples and defaults to 257. A single sample uses the central wavelength. An undersampling warning estimates the count needed to keep the fastest relative phase change below half a cycle per bin. Increase the count and check for convergence if the result is sensitive.

Select **|Ẽ|²** for the weighted mean of intensities. The spectrum is symmetric in wavelength and follows the central lobe of sinc² between its first zeros. Sample points sit at the centers of equal-width bins. Their weights sum to one. Complex field, phase, real-part squared and the mask footprint use the central wavelength.

The scalar plane-wave model holds the mask geometry, grating efficiencies and phase offsets fixed across the spectrum. Each wave keeps its transverse wavevector. Its phase at the wafer gains g times the change in longitudinal wavevector from the central wavelength. The solver averages each interference term once across the sampled wavelengths, then draws its spatial fringes. This gives the same intensity as summing the fields at each wavelength, squaring their magnitudes and averaging the resulting images. The model assumes full beam overlap and requires propagating orders across the band.

When spread is positive, `spectrum.csv` records the wavelengths and weights. Both `intensity.csv` and `intensity.png` use the spectral mean. The other field files use the center wavelength. `metadata.json` includes the spectral parameters, coherence length estimate and geometric path lengths.

### Sweeping a parameter

Enter `360*var` in one initial phase cell to sweep a full cycle. The shared slider runs from 0 to 1. Optical inputs accept numbers, `var`, the operators `+`, `-`, `*`, `/`, and nested parentheses. For example, `360*(var-0.5)` sweeps phase from −180° to 180°. Use `*` for multiplication. Blue values use the slider. Select a cell to see or edit its expression.

Different gratings and independent inputs can use the same slider. A grating cannot use `var` in both phase and distance, or in a quantity and a parameter that determines it. Invalid entries turn red and both plots stay blank until every input is valid. Fields that do not depend on the invalid entry continue to update. Projects preserve expressions and the slider position. Plots and CSV exports use the evaluated values.

The intensity view |Ẽ|² disables playback because its result is time-independent. Changing parameters still updates the plot.

### Installation and use

Install from Chrome, or use Safari → Share → Add to Home Screen on iPhone. Open once online to cache the app; it then runs offline. Load opens an exported ZIP and restores the project inside; standalone project files also work. Export downloads a named ZIP with the project, vector mask, four PNG views, raw CSV matrices, and coordinates.

Run locally: `python3 serve_local.py` → <http://127.0.0.1:8769/>. Saved edits refresh the local app automatically. Pushes to `main` deploy to GitHub Pages.

Shortcuts: Cmd/Ctrl+S exports; Cmd/Ctrl+O loads. Cmd/Ctrl+C/V/X/D copies/pastes/cuts/duplicates selected rows. Available updates appear beside the title.

Check: `for test in tests/*.test.mjs; do node "$test" || exit; done`.

## Installing alongside other GitHub Pages apps

This app has a unique, stable manifest ID (`/IL-Tool/`) so Chrome can install it separately from other apps on `nicolas-wyler.github.io`. If an older installation opens the wrong app, open this project’s hosted URL and install it again after the update. Keep existing browser data and export important projects before removing any old shortcut; do not clear site storage, which is shared by apps on this origin.
