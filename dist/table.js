import { validExpression } from './expressions.js';
import { numberText, setNumber } from './numbers.js';
import { rowNames } from './parameter-inputs.js';
export function cellRange(anchor, end) {
  return { top: Math.min(anchor.row, end.row), bottom: Math.max(anchor.row, end.row),
    left: Math.min(anchor.col, end.col), right: Math.max(anchor.col, end.col) };
}

export function parseCells(text) {
  return text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').map(line => line.split('\t'));
}

// Older complete TSV rows have one efficiency. Mark current cell copies so a
// six-column rectangle inside this table still pastes as a rectangle.
const cellFormat = 'application/x-il-tool-cells';
function pastedCells(clipboard, left = 0) {
  const values = parseCells(clipboard.getData('text/plain'));
  if (left === 0 && !clipboard.getData(cellFormat)) {
    for (const row of values) if (row.length === 6) row.splice(4, 0, row[3]);
  }
  return values;
}

export function rowPasteAssignments(targets, sourceCount) {
  return targets.map((target, index) => ({ target, source: index % sourceCount }));
}

// Selection mode acts on rows; cell selection acts on a rectangular range.
export function setupTable(table, { addRow, removeRows, duplicateRows, insertRows, rowValues }) {
  const body = table.tBodies[0];
  let anchor = null, end = null, editing = null, original = null, rowInsertion = null, rowClipboard = null;
  let selecting = false, rowAnchor = null;
  const checkedRows = () => [...body.rows].filter(row => row.dataset.selected === 'true');
  const selectButton = document.querySelector('#select-rows');
  const actionButtons = Object.fromEntries(['copy', 'paste', 'duplicate', 'delete'].map(name => [name, document.querySelector(`#${name}-rows`)]));
  function controls() {
    selectButton.setAttribute('aria-pressed', String(selecting));
    document.querySelector('#add').disabled = selecting;
    document.querySelector('#add').hidden = selecting;
    table.classList.toggle('selecting-rows', selecting);
    actionButtons.copy.disabled = actionButtons.duplicate.disabled = actionButtons.delete.disabled = checkedRows().length === 0;
    actionButtons.paste.disabled = !rowClipboard?.values.length;
    for (const button of Object.values(actionButtons)) button.hidden = !selecting || button.disabled;
  }
  function paintRows() {
    for (const row of body.rows) {
      const selected = row.dataset.selected === 'true';
      row.classList.toggle('row-selected', selected); row.setAttribute('aria-selected', String(selected));
    }
    controls();
  }
  function clearRows() {
    for (const row of body.rows) row.dataset.selected = 'false';
    rowAnchor = null; paintRows();
  }
  function setSelectionMode(value, clear = true) {
    stopEditing(); selecting = Boolean(value); anchor = end = null;
    if (clear || !selecting) clearRows(); paint(); paintRows();
  }
  selectButton.addEventListener('click', () => setSelectionMode(!selecting));
  document.addEventListener('pointerdown', event => {
    if (table.contains(event.target) || event.target.closest?.('.table-actions')) return;
    if (selecting) setSelectionMode(false);
    else { stopEditing(); anchor = end = null; clearRows(); paint(); }
  });
  // Include read-only path lengths in grid navigation and cell copies only.
  const cells = 'input[data-parameter], input[data-path]';
  const rows = () => [...body.rows].map(row => [...row.querySelectorAll(cells)]);
  const writable = input => input.dataset.derived !== 'true';
  const locate = target => {
    const input = target.closest('td')?.querySelector(cells);
    if (!input) return null;
    const grid = rows();
    const row = grid.findIndex(cells => cells.includes(input));
    return row < 0 ? null : { row, col: grid[row].indexOf(input) };
  };
  function prepare() {
    for (const input of body.querySelectorAll(cells)) {
      input.disabled = selecting || !writable(input);
      input.readOnly = input.disabled;
      input.tabIndex = input.disabled ? -1 : 0;
      input.closest('td').tabIndex = -1;
      input.closest('td').setAttribute('role', 'gridcell');
    }
    for (const element of body.querySelectorAll('.row-color, [data-remove-row], tr')) element.tabIndex = -1;
  }
  function paint() {
    prepare();
    const range = anchor && end ? cellRange(anchor, end) : null;
    rows().forEach((cells, row) => cells.forEach((input, col) => {
      const selected = Boolean(range && row >= range.top && row <= range.bottom && col >= range.left && col <= range.right);
      const cell = input.closest('td');
      cell.classList.toggle('selected', selected);
      cell.setAttribute('aria-selected', String(selected));
      cell.tabIndex = -1;
    }));
  }
  function select(point, extend = false) {
    rowInsertion = null;
    if (!extend || !anchor) anchor = point;
    end = point;
    paint();
    rows()[point.row]?.[point.col]?.closest('td').focus();
  }
  // Keep the columns supplied by a paste or fill, even when a pasted number
  // equals the old value and another column changes its calculated default.
  const edits = new Map();
  function writeCell(input, value) {
    setNumber(input, value);
    const row = input.closest('tr');
    if (!edits.has(row)) edits.set(row, new Set());
    edits.get(row).add(input.name);
  }
  function notify(commit = true) {
    body.dispatchEvent(new CustomEvent('input', { bubbles: true, detail: { edits } }));
    edits.clear();
    if (commit) body.dispatchEvent(new Event('tablecommit', { bubbles: true }));
  }
  function stopEditing(commit = true) {
    if (!editing) return;
    const input = editing, changed = numberText(input) !== original[input.name];
    input.readOnly = true;
    editing = null;
    setNumber(input, numberText(input));
    if (commit && changed) input.dispatchEvent(new Event('tablecommit', { bubbles: true }));
  }
  function edit(point, value) {
    select(point);
    if (!writable(rows()[point.row][point.col])) return;
    editing = rows()[point.row][point.col];
    original = rowValues(editing.closest('tr'));
    editing.readOnly = false;
    editing.focus();
    if (value === undefined) editing.select();
    else { setNumber(editing, value); editing.dispatchEvent(new Event('input', { bubbles: true })); }
  }
  function move(dr, dc, extend = false) {
    const grid = rows();
    if (!grid.length) return;
    select({ row: Math.max(0, Math.min(grid.length - 1, end.row + dr)),
      col: Math.max(0, Math.min(grid[0].length - 1, end.col + dc)) }, extend);
  }
  function tabMove(backward = false) {
    const grid = rows(), width = grid[0]?.length ?? 0;
    const points = grid.flatMap((cells, row) => cells.flatMap((input, col) => writable(input) ? [{ row, col }] : []));
    if (!points.length || !end) return;
    const current = end.row * width + end.col;
    const next = backward ? points.findLast(point => point.row * width + point.col < current)
      : points.find(point => point.row * width + point.col > current);
    stopEditing(); edit(next ?? (backward ? points.at(-1) : points[0]));
  }
  function clear() {
    const range = cellRange(anchor, end);
    rows().forEach((cells, row) => cells.forEach((input, col) => {
      if (writable(input) && row >= range.top && row <= range.bottom && col >= range.left && col <= range.right) writeCell(input, '');
    }));
    notify();
  }
  table.addEventListener('pointerdown', event => {
    if (selecting) {
      const row = event.target.closest('tbody tr');
      if (!row || event.target.closest('[data-remove-row]')) return;
      event.preventDefault(); stopEditing(); anchor = end = null;
      const index = [...body.rows].indexOf(row);
      if (event.shiftKey && rowAnchor !== null) {
        const top = Math.min(rowAnchor, index), bottom = Math.max(rowAnchor, index);
        [...body.rows].forEach((item, i) => { item.dataset.selected = String(i >= top && i <= bottom); });
      } else { row.dataset.selected = String(row.dataset.selected !== 'true'); rowAnchor = index; }
      row.tabIndex = 0; row.focus(); paint(); paintRows();
      return;
    }
    const point = locate(event.target);
    if (!point || (editing === event.target && !event.shiftKey)) return;
    event.preventDefault();
    stopEditing();
    if (event.shiftKey) select(point, true);
    else edit(point);
  });
  table.addEventListener('dblclick', event => {
    if (selecting) return;
    const point = locate(event.target);
    if (point && rows()[point.row][point.col] !== editing) edit(point);
  });
  table.addEventListener('focusin', event => {
    const input = event.target;
    if (selecting || !input.matches('input[data-parameter]') || !writable(input) || input === editing) return;
    const point = locate(input);
    if (!point) return;
    stopEditing(); anchor = end = point; editing = input; original = rowValues(input.closest('tr')); paint();
  });
  table.addEventListener('focusout', event => {
    if (event.target === editing) stopEditing();
    if (!table.contains(event.relatedTarget)) {
      anchor = end = null;
      paint();
    }
  });
  table.addEventListener('keydown', event => {
    if (selecting) return;
    if (event.target.matches('input[type="color"], button')) return;
    if (event.target.matches('input[type="checkbox"]')) return;
    if (!end) {
      const point = locate(event.target);
      if (!point) return;
      anchor = end = point;
    }
    const key = event.key.toLowerCase();
    const command = event.metaKey || event.ctrlKey;
    if (editing && command && ['a', 'd'].includes(key)) { stopEditing(); select(end); }
    if (editing) {
      if (!command && !event.altKey && !event.shiftKey && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
        event.preventDefault(); tabMove(event.key === 'ArrowUp');
      } else if (event.key === 'Escape') {
        event.preventDefault();
        const input = editing, saved = original;
        setNumber(input, saved[input.name]);
        stopEditing(false);
        select(end);
        // Restore the entire linked row after the browser finishes the edit.
        requestAnimationFrame(() => {
          for (const cell of input.closest('tr').querySelectorAll('input[data-parameter]')) {
            if (writable(cell)) writeCell(cell, saved[cell.name]);
          }
          notify(false);
        });
      } else if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        if (event.key === 'Tab') { tabMove(event.shiftKey); return; }
        stopEditing();
        move(event.shiftKey ? -1 : 1, 0);
      }
      return;
    }
    if (command && key === 'a') {
      event.preventDefault();
      const grid = rows();
      anchor = { row: 0, col: 0 };
      end = { row: grid.length - 1, col: grid[0].length - 1 };
      paint();
    } else if (command && key === 'd') {
      event.preventDefault();
      const range = cellRange(anchor, end), grid = rows();
      const source = range.top === range.bottom ? range.top - 1 : range.top;
      if (source >= 0) {
        for (let row = source + 1; row <= range.bottom; row++) {
          for (let col = range.left; col <= range.right; col++) {
            if (writable(grid[row][col])) writeCell(grid[row][col], numberText(grid[source][col]));
          }
        }
        notify();
      }
    } else if (event.key === 'Backspace' || event.key === 'Delete') {
      event.preventDefault();
      clear();
    } else if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) {
      event.preventDefault();
      move(event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0,
        event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0, event.shiftKey);
    } else if (event.key === 'Tab' || event.key === 'Enter') {
      event.preventDefault();
      if (event.key === 'Enter') edit(end);
      else tabMove(event.shiftKey);
    } else if (event.key === 'F2') {
      event.preventDefault(); edit(end);
    } else if (!command && !event.altKey && event.key.length === 1 && /[0-9a-zA-Z.()+*\/-]/.test(event.key)) {
      edit(end, '');
    }
  });
  const rowContext = event => table.contains(event.target)
    || !event.target.closest?.('input, textarea, select, [contenteditable=true]');
  function removeSelected() {
    const selected = checkedRows();
    if (!selected.length) return;
    rowInsertion = [...body.rows].indexOf(selected[0]);
    removeRows(selected); anchor = end = null; paint(); notify();
  }
  document.addEventListener('keydown', event => {
    if (!(selecting || checkedRows().length) || !rowContext(event) || event.altKey || event.isComposing) return;
    const command = event.metaKey || event.ctrlKey, key = event.key.toLowerCase();
    if (command && key === 'a') {
      event.preventDefault(); event.stopPropagation(); stopEditing();
      for (const row of body.rows) row.dataset.selected = 'true';
      paintRows();
    } else if (command && key === 'd') {
      event.preventDefault(); event.stopPropagation(); stopEditing();
      if (!event.repeat && checkedRows().length) { duplicateRows(checkedRows()); anchor = end = null; paint(); paintRows(); notify(); }
    } else if (!editing && !command && (key === 'backspace' || key === 'delete')) {
      event.preventDefault(); event.stopPropagation(); removeSelected();
    }
  }, true);
  function copyRows() {
    if (!checkedRows().length) return;
    const values = checkedRows().map(rowValues);
    const text = values.map(row => rowNames.map(name => row[name]).join('\t')).join('\n');
    rowClipboard = { text, values }; rowInsertion = null; controls();
    navigator.clipboard?.writeText(text).catch(() => {});
  }
  actionButtons.copy.addEventListener('click', copyRows);
  actionButtons.paste.addEventListener('click', () => {
    if (!rowClipboard?.values.length) return;
    const values = rowClipboard.values.map(row => ({ ...row }));
    insertRows(values, body.rows.length); anchor = end = null; paint(); paintRows(); notify();
  });
  actionButtons.duplicate.addEventListener('click', () => {
    if (!checkedRows().length) return;
    duplicateRows(checkedRows()); anchor = end = null; paint(); paintRows(); notify();
  });
  actionButtons.delete.addEventListener('click', removeSelected);
  for (const type of ['copy', 'cut']) document.addEventListener(type, event => {
    if (!checkedRows().length || !rowContext(event) || !event.clipboardData) return;
    event.preventDefault(); event.stopPropagation(); stopEditing();
    const values = checkedRows().map(rowValues);
    const text = values.map(row => rowNames.map(name => row[name]).join('\t')).join('\n');
    rowClipboard = { text, values }; controls();
    if (type === 'copy') rowInsertion = null;
    event.clipboardData.setData('text/plain', text);
    event.clipboardData.setData('application/x-il-tool-rows', JSON.stringify(values));
    if (type === 'cut') removeSelected();
  }, true);
  document.addEventListener('paste', event => {
    if (!rowContext(event) || !event.clipboardData) return;
    const text = event.clipboardData.getData('text/plain');
    let copied = null;
    try {
      const data = JSON.parse(event.clipboardData.getData('application/x-il-tool-rows'));
      if (Array.isArray(data) && data.length) {
        const values = data.map(row => ({ efficiencyTE: row.efficiency, ...row }));
        if (values.every(row => rowNames.every(name => typeof row[name] === 'string'
            && (row[name].trim() === '' || validExpression(row[name]))))) copied = values;
      }
    } catch {}
    if (!copied && rowClipboard?.text === text) copied = rowClipboard.values;
    const selected = checkedRows();
    if (!selected.length && !copied) return;
    const values = pastedCells(event.clipboardData);
    event.preventDefault(); event.stopPropagation(); stopEditing();
    const incoming = copied ?? values.map(values => ({
      ...Object.fromEntries(rowNames.map((name, i) => [name, values[i]?.trim() ?? ''])),
      manualPhase: true, manualRadius: true
    }));
    if (copied && selecting) {
      rowClipboard = { text, values: copied };
      insertRows(copied, body.rows.length); rowInsertion = null;
    } else if (!selected.length) {
      const index = rowInsertion ?? (end ? end.row + 1 : body.rows.length);
      insertRows(incoming, index); rowInsertion = null;
    } else {
      const assignments = rowPasteAssignments(selected.map(row => [...body.rows].indexOf(row)), incoming.length);
      for (const { target, source } of assignments) {
        const row = body.rows[target], data = incoming[source];
        const single = !copied && values.length === 1 && values[0].length === 1;
        for (const input of row.querySelectorAll('input[data-parameter]')) {
          if (writable(input)) writeCell(input, single ? values[0][0].trim() : data[input.name] ?? '');
        }
        if (!single && data.theta !== '' && Number.isFinite(Number(data.theta))) row.dataset.angleSign = Number(data.theta) < 0 ? -1 : 1;
      }
      if (incoming.length > selected.length) {
        const index = [...body.rows].indexOf(selected.at(-1)) + 1;
        insertRows(incoming.slice(selected.length), index);
      }
    }
    anchor = end = null; paint(); paintRows(); notify();
  }, true);
  for (const type of ['copy', 'cut']) table.addEventListener(type, event => {
    if (editing || !anchor || !end || !event.clipboardData) return;
    event.preventDefault();
    const range = cellRange(anchor, end), grid = rows();
    const text = grid.slice(range.top, range.bottom + 1).map(cells =>
      cells.slice(range.left, range.right + 1).map(input => numberText(input)).join('\t')).join('\n');
    event.clipboardData.setData('text/plain', text);
    event.clipboardData.setData(cellFormat, '1');
    if (type === 'cut') clear();
  });
  table.addEventListener('paste', event => {
    if (!event.clipboardData) return;
    if (!anchor || !end) return;
    const text = event.clipboardData.getData('text/plain');
    if (editing) {
      if (!/[\t\n\r]/.test(text)) return;
      stopEditing(); select(end);
    }
    event.preventDefault();
    const range = cellRange(anchor, end);
    const values = pastedCells(event.clipboardData, range.left);
    let bottom = range.top + values.length - 1;
    let right = Math.min(rows()[0].length - 1, range.left + Math.max(...values.map(row => row.length)) - 1);
    const single = values.length === 1 && values[0].length === 1;
    if (single) { bottom = range.bottom; right = range.right; }
    while (rows().length <= bottom) addRow();
    const grid = rows();
    for (let row = range.top; row <= bottom; row++) {
      for (let col = range.left; col <= right; col++) {
        if (writable(grid[row][col])) writeCell(grid[row][col], (single ? values[0][0] : values[row - range.top][col - range.left] ?? '').trim());
      }
    }
    anchor = { row: range.top, col: range.left };
    end = { row: bottom, col: right };
    paint();
    grid[range.top][range.left].closest('td').focus();
    notify();
  });
  new MutationObserver(() => {
    if (end && (end.row >= rows().length)) anchor = end = null;
    paint(); paintRows();
  }).observe(body, { childList: true });
  paint(); paintRows();
  return { isSelecting: () => selecting, setSelectionMode, editStart: input => input === editing ? original : undefined,
    refresh: () => { stopEditing(); paint(); paintRows(); } };
}
