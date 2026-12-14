# IL Tool

Interference lithography visualizer with linked wave/grating parameters, coherent field views, mask layout, playback, and project export/import.

[Open IL Tool](https://nicolas-wyler.github.io/IL-Tool/)

**Initial phase** and **Distance from center** start at their calculated values. Edit either cell to update the other. Automatically changed cells light up briefly. Clearing either cell and pressing Enter restores both defaults for the current geometry.

Changing distance moves the entire grating and its projected footprint. It also recalculates the initial phase at the wafer center while keeping the diffraction angle fixed. Moving one grating outward by a quarter of its pitch adds 90° to its inward first order. A full pitch adds 360° and leaves the interference pattern unchanged.

Changing the phase picks the nearest nonnegative distance to the position at the start of the edit. At zero diffraction angle, translating the grating cannot shift the phase, so the two fields remain independent. Projects and pastes that supply both values explicitly keep them until you edit one.

Changing a row’s pitch or diffraction angle recalculates both values for that row. Changing the mask-wafer gap recalculates both for every row. Wavelength changes recalculate phase in both modes and distance only in pitch mode. Recalculation replaces any previous override in the affected cells, including formulas. Unrelated edits leave overrides in place.

### Sweeping a parameter

Enter `360*var` in one initial phase cell to sweep a full cycle. The shared slider runs from 0 to 1. Optical inputs accept numbers, `var`, the operators `+`, `-`, `*`, `/`, and nested parentheses. For example, `360*(var-0.5)` sweeps phase from −180° to 180°. Use `*` for multiplication. Blue values use the slider. Select a cell to see or edit its expression.

Different gratings and independent inputs can use the same slider. A grating cannot use `var` in both phase and distance, or in a quantity and a parameter that determines it. Invalid entries turn red and both plots stay blank until every input is valid. Fields that do not depend on the invalid entry continue to update. Projects preserve expressions and the slider position. Plots and CSV exports use the evaluated values.

The intensity view |Ẽ|² disables playback because the waves share a frequency. Changing parameters still updates the plot.

### Installation and use

Install from Chrome, or use Safari → Share → Add to Home Screen on iPhone. Open once online to cache the app; it then runs offline. Load opens an exported ZIP and restores the project inside; standalone project files also work. Export downloads a named ZIP with the project, vector mask, four PNG views, raw CSV matrices, and coordinates.

Run locally: `python3 serve_local.py` → <http://127.0.0.1:8769/>. Saved edits refresh the local app automatically. Pushes to `main` deploy to GitHub Pages.

Shortcuts: Cmd/Ctrl+S exports; Cmd/Ctrl+O loads. Cmd/Ctrl+C/V/X/D copies/pastes/cuts/duplicates selected rows. Available updates appear beside the title.

Check: `for test in tests/*.test.mjs; do node "$test" || exit; done`.

## Installing alongside other GitHub Pages apps

This app has a unique, stable manifest ID (`/IL-Tool/`) so Chrome can install it separately from other apps on `nicolas-wyler.github.io`. If an older installation opens the wrong app, open this project’s hosted URL and install it again after the update. Keep existing browser data and export important projects before removing any old shortcut; do not clear site storage, which is shared by apps on this origin.
