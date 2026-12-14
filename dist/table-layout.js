export function distributeColumns(available, minimums) {
  const widths = minimums.map(() => 0), pending = new Set(minimums.map((_, i) => i));
  let remaining = Math.max(available, minimums.reduce((sum, value) => sum + value, 0));
  while (pending.size) {
    const share = remaining / pending.size;
    const fixed = [...pending].filter(i => minimums[i] > share);
    if (!fixed.length) { for (const i of pending) widths[i] = share; break; }
    for (const i of fixed) { widths[i] = minimums[i]; remaining -= widths[i]; pending.delete(i); }
  }
  return widths;
}

export function setupTableLayout(table) {
  // The two efficiency inputs share one heading and split its width equally.
  let start = 0;
  const groups = [...table.tHead.rows[0].cells].slice(1, -1).map(header => {
    const group = { header, start, span: header.colSpan };
    start += group.span;
    return group;
  });
  const columns = [...table.querySelectorAll('col')].slice(1, -1);
  const measure = document.createElement('canvas').getContext('2d');
  const fontOf = element => {
    const style = getComputedStyle(element);
    return `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  };
  let frame = null;
  function layout() {
    frame = null;
    const minimums = groups.map(({ header, start, span }) => {
      const compact = header.querySelector('.header-compact');
      measure.font = fontOf(header);
      let minimum = span > 1 ? 40 : measure.measureText(compact.textContent).width + 20;
      for (const row of table.tBodies[0].rows) {
        for (let i = 0; i < span; i++) {
          const input = row.cells[start + i + 1].querySelector('input');
          if (!input) continue;
          measure.font = fontOf(input);
          const prefix = input.parentElement.querySelector('.efficiency-prefix');
          const extra = prefix ? prefix.getBoundingClientRect().width : 0;
          minimum = Math.max(minimum, measure.measureText(input.value || input.placeholder).width + 20 + extra);
        }
      }
      return Math.ceil(minimum) * span;
    });
    const widths = distributeColumns(table.parentElement.clientWidth - 80, minimums);
    table.style.width = `${80 + widths.reduce((sum, width) => sum + width, 0)}px`;
    widths.forEach((width, index) => {
      const { header, start, span } = groups[index];
      for (let i = 0; i < span; i++) columns[start + i].style.width = `${width / span}px`;
      const full = header.querySelector('.header-full'), compact = header.querySelector('.header-compact');
      if (!full || !compact) return;
      measure.font = fontOf(header);
      const abbreviated = measure.measureText(full.textContent).width + 20 > width;
      full.hidden = abbreviated; compact.hidden = !abbreviated;
    });
    for (const label of document.querySelectorAll('.unified-master label')) {
      const full = label.querySelector('.header-full'), compact = label.querySelector('.header-compact');
      if (!full || !compact) continue;
      measure.font = fontOf(label);
      const abbreviated = measure.measureText(full.textContent).width > label.getBoundingClientRect().width;
      full.hidden = abbreviated; compact.hidden = !abbreviated;
    }
  }
  const schedule = () => { if (frame === null) frame = requestAnimationFrame(layout); };
  new ResizeObserver(schedule).observe(table.parentElement);
  new MutationObserver(schedule).observe(table.tBodies[0], { childList: true, subtree: true });
  for (const type of ['input', 'change', 'focusout', 'tablecommit']) document.addEventListener(type, schedule);
  schedule();
}
