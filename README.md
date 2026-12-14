# IL Tool

Interference lithography visualizer with linked wave/grating parameters, polarization, spectrally averaged intensity, instantaneous vector field views, mask layout, playback, and project export/import.

[Open IL Tool](https://nicolas-wyler.github.io/IL-Tool/)

**Initial phase** and **Distance from center** start at their calculated values. Edit either cell to update the other. Automatically changed cells light up briefly. Clearing either cell and pressing Enter restores both defaults for the current geometry.

Changing distance moves the entire grating and its projected footprint. It also recalculates the initial phase at the wafer center while keeping the diffraction angle fixed. Moving one grating outward by a quarter of its pitch adds 90° to its inward first order. A full pitch adds 360° and leaves the interference pattern unchanged.

Changing the phase picks the nearest nonnegative distance to the position at the start of the edit. At zero diffraction angle, translating the grating cannot shift the phase, so the two fields remain independent. Projects and pastes that supply both values explicitly keep them until you edit one.

Changing a row’s pitch or diffraction angle recalculates both values for that row. Changing the mask-wafer gap recalculates both for every row. Wavelength changes recalculate phase in both modes and distance only in pitch mode. Recalculation replaces any previous override in the affected cells, including formulas. Unrelated edits leave overrides in place.

### Polarization

In **Settings**, enter the **Major-axis angle (°)** from +x (right) toward +y (up) and the **Signed ellipticity** ε, the signed ratio of minor to major field amplitude. The sketch shows the path of the electric field tip as seen looking toward the source. Its arrow indicates the direction of rotation. For linear light, the field oscillates along the arrow in both directions.

| Incident polarization | Major-axis angle (°) | Signed ellipticity |
| --- | --- | --- |
| Vertical (default) | 90 | 0 |
| Horizontal | 0 | 0 |
| Diagonal | +45 or −45 | 0 |
| Elliptical example | 27 | 0.56 |
| Left circular (counterclockwise) | 0 | +1 |
| Right circular (clockwise) | 0 | −1 |

Both fields accept expressions such as `90*var` and `2*var-1`. Keep ε between −1 and +1. The ZIP stores the expressions in the project and the evaluated numbers in `metadata.json` and each valid row of `sweep.csv`. Older presets load automatically, with Circular mapped to 0° and +1.

For angle ψ, the unit Jones vector is `(u + i ε v) / √(1 + ε²)`, with `u = (cos ψ, sin ψ)`, `v = (−sin ψ, cos ψ)` and time dependence `exp(−iωt)`. All inputs have the same incident power. For circular light there is no preferred axis. Changing ψ shifts the common phase of the instantaneous field and leaves the exposure unchanged.

These settings describe fully polarized light. For an unpolarized exposure, average the **raw intensities** of two equal-power orthogonal states on the same physical grid, then calculate contrast from the mean image. Horizontal and vertical work, as do the two opposite circular states. The individual circular exposures can differ.

Each row has two inputs under **Efficiency**, labeled **TM** and **TE**. Both accept fractions from 0 to 1, including formulas. Older projects copy their original efficiency into both cells. Their patterns may change because the calculation now accounts for field direction.

At normal incidence each grating defines its own TM and TE directions. TE is parallel to the grooves. The incident TM component points across them. For vertical illumination, the input power fractions for an azimuth α are sin²α for TM and cos²α for TE. Horizontal illumination swaps these fractions. For either of these inputs a 45° grating receives half of each before diffraction losses. The layout weights each footprint by the sum of these fractions multiplied by their respective efficiencies.

The solver keeps the complex phases of the incident projections. It multiplies each by the square root of its efficiency, following the original relative field convention. The row's initial phase adds equally to both projections. The model assumes no conversion between TE and TM and no extra phase shift between them. At each wavelength the outgoing TE direction stays along the grooves and the TM direction tilts so that the electric field is perpendicular to the propagation direction. The solver adds the fields in common x, y and z coordinates. TE from one grating can interfere with TM from another when their electric fields overlap.

For example, a vertically polarized wave traveling along +z has no z component of its electric field. If the grating sends it toward +y at angle θ, the outgoing direction is `(0, sin θ, cos θ)`. Its TM field points along `(0, cos θ, −sin θ)`, perpendicular to that direction. For diffraction toward −y the z component reverses. If the beam diffracts toward ±x, vertical polarization is TE and stays along y.

| View | Component selector | Display |
| --- | --- | --- |
| Complex field | x, y, z | Phase and squared magnitude of one component |
| Phase | x, y, z | Phase of one component |
| [Re(Ẽ)]² | x, y, z, Combined | Squared real component or the sum of the three squared real components at one instant |
| &#124;Ẽ&#124;² | Disabled | Time average of the sum of the three squared magnitudes |

The complex field and phase views return to the last selected axis. The vector has no single scalar phase. The exposure view represents relative electric-field intensity. It does not model absorption in the resist.

**Contrast** above the table is the Michelson contrast `(max − min) / (max + min)` of the raw exposure intensity over the visible field. Hover over the number for the extrema. A dark field shows a dash. Panning or zooming can change the sampled extrema. Playback, component selection and brightness normalization leave the contrast unchanged. The export records the same statistic on the exported grid, which may differ slightly at a different resolution.

**Normalize** appears inside the field plot with the Home button. It linearly maps each frame’s dimmest and brightest pixels to 0 and 1 for the complex field, real part squared and exposure views. A constant positive image uses full brightness and a dark image remains black. Phase is unchanged. The checkbox also affects PNG exports. Leave it off to compare brightness across time or components. Turn it on to see weak components such as z.

### Grating layout and beam overlap

Both plots mark the physical origin with a small cross that follows panning and zooming. The left plot shows the fixed mask gratings in color and their projected illumination on the wafer in grayscale. For each wavelength λ, a square of the grating's width and orientation lands at signed distance `r − g tan(asin(λ/p))` along the grating's outward radial axis. The actual grating distance r, pitch p and gap g stay fixed across the spectrum. A negative distance means the beam passed the center.

Where a square covers a pixel, it contributes `weight × (η_TM |E_TM|² + η_TE |E_TE|²)` for a unit incident field projected onto that grating's axes. TM and TE share the same footprint. The plot adds these contributions over all wavelengths and gratings. A broader spectrum, larger gap or larger wavelength-to-pitch ratio increases the blur along the diffraction direction. Zero spread or a single sample gives a sharp square.

With **Normalize** off on the left, white corresponds to all gratings overlapping with unit efficiency. A dark grating still counts toward this reference. The left checkbox stretches the visible minimum and maximum independently of the right plot. A uniformly lit view becomes white and a dark one stays black. This geometric map omits interference fringes and diffraction at the square edges. The right plot and its contrast calculation continue to assume full overlap.

Every dataset includes `mask-intensity.csv`, the raw sum before display scaling, sampled at pixel centers from top to bottom and left to right over `maskBoundsUm` in `metadata.json`. The grating outlines in `mask.svg` remain vector graphics. For a spread of projected positions, the SVG embeds the footprint map at the export resolution. `mask-polygons.csv` lists the visible grating polygons and, for sharp footprints, the overlap regions. Crosses appear in the drawings and PNGs only.

### Wavelength spread

**Spread Δλ/λ (%)** sets the full width at half maximum (FWHM) of the wavelength spectrum. Enter `4` for 4%. A 10 nm center wavelength then has a 0.4 nm FWHM. Zero spread keeps the single-wavelength calculation and is the default for new and older projects.

- **Coherence length** shows the estimate λ²/Δλ in nm, or ∞ at zero spread. It gives a scale for comparing optical paths. The solver integrates the spectrum directly without a hard cutoff.
- **Path length** shows the geometric distance √(g² + r²) in µm from each grating center to the wafer center. Changing the center distance moves that grating. Its pitch still sets the diffraction angle.
- **Settings → Wavelength samples** accepts 1 to 10,001 samples and defaults to 257. A single sample uses the central wavelength. An undersampling warning estimates the count needed to keep the fastest relative phase change below half a cycle per bin. Increase the count and check for convergence if the result is sensitive.

All four field views use the same spectrum. The spectral power follows the central lobe of sinc² in wavelength, cut off at its first zeros. The solver samples equal-width bins at their midpoints and normalizes the weights to sum to one.

- **|Ẽ|²** shows the long-exposure intensity. The solver adds all grating fields at each wavelength, squares the magnitude, then averages intensities with the spectral power weights. It evaluates the equivalent pairwise interference terms once per image. The result is independent of seed and playback time.
- **Complex field**, **Phase** and **[Re(Ẽ)]²** show one instant of the same field. The solver multiplies each wavelength's field by `√weight × exp(iφ − iωt)` and sums over wavelengths. Hue gives the instantaneous phase. Phase is undefined at zero field, shown in black. Twice the long-time average of **[Re(Ẽ)]² → Combined** gives the total exposure intensity in this convention.
- **Settings → Spectral phase seed** chooses a reproducible set of starting phases. Each wavelength gets one random phase shared across the gratings. The power spectrum alone leaves these phases unknown, so the animation shows one possible waveform. Changing the sample count also changes that waveform. Use the exposure view for convergence checks.

The vector model assumes full beam overlap, spatial coherence across gratings at each wavelength, fixed efficiencies and propagating orders throughout the band. It keeps the transverse wavevector fixed for each grating. At the wafer origin the row phase is `φ₀ + g[kz(λ) − kz(λ₀)]`. The solver evaluates the propagation factors once per pitch and projects each grating at each wavelength.

With Normalize off on the right, the reference intensity is the square of the sum of the individual field amplitudes, with a minimum reference of one. The exposure and single-wavelength views use a linear scale. Instantaneous broadband peaks can exceed the reference, so the complex and real-squared views use `x / (x + 0.5)`, where x is the displayed quantity divided by that reference.

When spread is positive, `spectrum.csv` records each wavelength, power weight and starting phase in radians. `polarization.csv` lists each grating’s TM and TE efficiencies and relative power contributions before interference. The intensity files contain the spectral mean. The complex and phase files use the last selected axis. The real-squared files respect the Combined selection. All other field files use one common snapshot. CSV values are raw. The project saves the phase seed and time. Pause before exporting to reopen at the exact frame, since an exported running project resumes playback on load. `metadata.json` includes the phase convention, brightness mapping, spectral parameters, coherence length estimate and geometric path lengths.

### Sweeping a parameter

Enter `360*var` in one initial phase cell to sweep a full cycle. The shared slider runs from 0 to 1. Optical inputs accept decimal or scientific notation (for example `1.5e-3`), `var`, the operators `+`, `-`, `*`, `/`, and nested parentheses. For example, `360*(var-0.5)` sweeps phase from −180° to 180°. Use `*` for multiplication. Blue values use the slider. Select a cell to see or edit its expression.

Different gratings and independent inputs can use the same slider. A grating cannot use `var` in both phase and distance, or in a quantity and a parameter that determines it. Invalid entries turn red and both plots stay blank until every input is valid. Fields that do not depend on the invalid entry continue to update. Projects preserve expressions and the slider position. Plots and CSV exports use the evaluated values.

The intensity view |Ẽ|² disables playback because its result is time-independent. Changing parameters still updates the plot.

### Exporting a sweep

**Settings → Sweep positions (var)** defaults to 100. Without a formula using `var`, Export saves a single dataset. Set the count to 1 to save just the current position even when a formula uses `var`.

For a sweep, choose 2 to 10,001 positions. The exporter includes both endpoints and rounds each evenly spaced value to the nearest slider stop. All steps use the captured time, phase seed, viewport zoom and export resolution. The original project and current view remain at the top level of the ZIP. Loading the ZIP restores that project and slider position.

- `sweep.csv` lists every position, its folder, evaluated optical parameters for every grating, intensity extrema and contrast.
- Each valid `sweep/00001/`-style folder includes its own project, the mask, all four PNGs, the raw grid data, coordinates and polarization data. The project retains the expressions. `metadata.json` records the evaluated values, plot bounds and settings. A nonzero spread adds `spectrum.csv`.
- In every dataset, `complex-real.csv` and `complex-imaginary.csv` hold the axis named in `metadata.json` under `polarization.component`. The other two components have axis suffixes, for example `complex-real-z.csv`.
- An invalid position gets an entry in `sweep.csv` and an `error.txt` with the attempted inputs. The rest of the sweep continues.

Large sweeps can take several minutes and use multiple gigabytes. Browsers with a file picker can stream large sweeps directly to disk. Other browsers build a download and may run out of space. Reduce **Export resolution** or **Sweep positions** for smaller files. Use **Cancel** in the progress indicator to stop an export.

### Installation and use

Install from Chrome, or use Safari → Share → Add to Home Screen on iPhone. Open once online to cache the app; it then runs offline. Load opens an exported ZIP and restores the project inside; standalone project files also work. Export downloads a named ZIP with the project, vector mask, four PNG views, raw CSV matrices, and coordinates.

Run locally: `python3 serve_local.py` → <http://127.0.0.1:8769/>. Saved edits refresh the local app automatically. Pushes to `main` deploy to GitHub Pages.

Shortcuts: Cmd/Ctrl+S exports; Cmd/Ctrl+O loads. Cmd/Ctrl+C/V/X/D copies/pastes/cuts/duplicates selected rows. Available updates appear beside the title.

Check: `for test in tests/*.test.mjs; do node "$test" || exit; done`.

## Installing alongside other GitHub Pages apps

This app has a unique, stable manifest ID (`/IL-Tool/`) so Chrome can install it separately from other apps on `nicolas-wyler.github.io`. If an older installation opens the wrong app, open this project’s hosted URL and install it again after the update. Keep existing browser data and export important projects before removing any old shortcut; do not clear site storage, which is shared by apps on this origin.
