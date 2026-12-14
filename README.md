# IL Tool

Interference lithography visualizer with linked wave/grating parameters, spectrally averaged intensity, instantaneous field views, mask layout, playback, and project export/import.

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

All four field views use the same spectrum. The spectral power follows the central lobe of sinc² in wavelength, cut off at its first zeros. The solver samples equal-width bins at their midpoints and normalizes the weights to sum to one.

- **|Ẽ|²** shows the long-exposure intensity. The solver adds all grating fields at each wavelength, squares the magnitude, then averages intensities with the spectral power weights. It evaluates the equivalent pairwise interference terms once per image. The result is independent of seed and playback time.
- **Complex field**, **Phase** and **[Re(Ẽ)]²** show one instant of the same field. The solver multiplies each wavelength's field by `√weight × exp(iφ − iωt)` and sums over wavelengths. Hue gives the instantaneous phase. Phase is undefined at zero field, shown in black. Twice the long-time average of the real part squared gives the exposure intensity in this convention.
- **Settings → Spectral phase seed** chooses a reproducible set of starting phases. Each wavelength gets one random phase shared across the gratings. The power spectrum alone leaves these phases unknown, so the animation shows one possible waveform. Changing the sample count also changes that waveform. Use the exposure view for convergence checks.

The scalar model assumes full beam overlap, spatial coherence across gratings at each wavelength, fixed efficiencies and propagating orders throughout the band. It keeps the transverse wavevector fixed for each grating. At the wafer origin the row phase is `φ₀ + g[kz(λ) − kz(λ₀)]`. This lets the solver sum the spectral coefficients once per pitch for each frame. The mask footprint still shows the central wavelength.

Instantaneous peaks can exceed the usual monochromatic maximum. For broadband complex and real-squared images, the brightness curve is `x / (x + 0.5)`, where x is the squared magnitude or squared real part divided by the usual intensity scale. The midpoint corresponds to x = 0.5. The curve stays fixed during playback. The exposure and single-wavelength images keep their linear scale.

When spread is positive, `spectrum.csv` records each wavelength, power weight and starting phase in radians. The intensity files contain the spectral mean. All other field files use one common snapshot. CSV values are raw. The project saves the phase seed and time. Pause before exporting to reopen at the exact frame, since an exported running project resumes playback on load. `metadata.json` includes the phase convention, brightness mapping, spectral parameters, coherence length estimate and geometric path lengths.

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
