// Responsive charts rendered directly from the report's JSON, without external packages.
export const scenarioColors = ['#164f78', '#087962', '#a64424'];
export const targetColors = ['#006f9f', '#963f79', '#917218', '#5764a7', '#3e8061', '#ae5264', '#66707b'];
const ink = '#172f40', muted = '#506778', grid = '#dce7eb';
const format = new Intl.NumberFormat('he-IL', {maximumFractionDigits: 3});
const observers = new Set();

export function disposeReportCharts() {
  for (const observer of observers) observer.disconnect();
  observers.clear();
}

function node(tag, cls, value) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (value !== undefined) el.textContent = value;
  return el;
}

function niceStep(value) {
  if (!(value > 0)) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  return ([1, 2, 2.5, 5, 10].find((n) => n * power >= value - 1e-12) || 10) * power;
}

function bounds(series, kind) {
  const values = series.flatMap(s => s.points.flatMap(p => p && Number.isFinite(p.value)
    ? [p.value, p.min ?? p.value, p.max ?? p.value] : []));
  const min = Math.min(0, ...values), max = Math.max(0, ...values);
  const extent = Math.max(max - min, .05);
  const step = niceStep(extent / 5);
  let lo = kind === 'range' ? 0 : Math.floor((min < 0 ? min - extent * .09 : 0) / step) * step;
  let hi = Math.ceil((max > 0 ? max + extent * .12 : (lo === 0 ? step : 0)) / step) * step;
  if (kind === 'range') hi = Math.min(100, hi);
  if (hi <= lo) hi = lo + step;
  return {lo, hi, step};
}

export function chart({dates, series, kind, units = '', compact = false, detail = false, title = ''}) {
  const frame = node('div', 'chart-frame' + (compact ? ' compact' : ''));
  const scroller = node('div', 'chart-scroll');
  const body = node('div', 'chart-body');
  const minWidth = kind === 'line' ? Math.max(265, dates.length * 44 + 48) : Math.max(270, dates.length *
    (series.length > 1 ? 175 : 62) + 50);
  body.style.minWidth = minWidth + 'px';
  const canvas = node('canvas', 'report-canvas');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', (title || (kind === 'range' ? 'הסתברויות יומיות' : 'שינוי בנקודות אחוז')) + '. ' +
    dates.map((d, i) => d + ': ' + series.map(s => s.name + ' ' +
      (s.points[i]?.label ?? (Number.isFinite(s.points[i]?.value) ? format.format(s.points[i].value) : 'אין נתון'))).join(', ')).join('; '));
  body.append(canvas);

  if (detail) {
    const cells = node('div', 'chart-detail');
    cells.style.setProperty('--days', dates.length);
    for (let i = 0; i < dates.length; i++) {
      const col = node('div', 'date-detail');
      for (const s of series) {
        const p = s.points[i];
        const line = node('div', 'detail-line');
        line.style.color = s.color;
        const label = node('span', 'detail-text', p?.detail ?? p?.label ?? '—');
        label.dir = 'ltr';
        line.append(label);
        col.append(line);
      }
      cells.append(col);
    }
    body.append(cells);
  }
  scroller.append(body);
  frame.append(scroller);

  function draw() {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * ratio);
    canvas.height = Math.round(rect.height * ratio);
    const ctx = canvas.getContext('2d');
    ctx.scale(ratio, ratio);
    const w = rect.width, h = rect.height;
    const left = 47, right = w - 13, top = 24, bottom = h - 39;
    const {lo, hi, step} = bounds(series, kind);
    const y = v => bottom - (v - lo) / (hi - lo) * (bottom - top);
    const cell = (right - left) / Math.max(1, dates.length);
    const center = i => left + (i + .5) * cell;
    const xLine = i => dates.length === 1 ? (left + right) / 2 :
      left + 10 + i * (right - left - 20) / (dates.length - 1);
    ctx.lineWidth = 1;
    ctx.font = '11px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';
    ctx.direction = 'ltr';
    const tickCount = Math.round((hi - lo) / step);
    for (let i = 0; i <= tickCount; i++) {
      const v = lo + i * step;
      const isZero = Math.abs(v) < 1e-9;
      ctx.strokeStyle = isZero ? muted : grid;
      ctx.lineWidth = isZero ? 1.5 : 1;
      ctx.beginPath(); ctx.moveTo(left, y(v)); ctx.lineTo(right, y(v)); ctx.stroke();
      ctx.fillStyle = muted;
      ctx.fillText(format.format(isZero ? 0 : v) + units, left - 7, y(v));
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = compact ? '11px system-ui, sans-serif' : '600 13px system-ui, sans-serif';
    ctx.fillStyle = ink;
    ctx.direction = 'rtl';
    dates.forEach((d, i) => ctx.fillText(d, kind === 'line' ? xLine(i) : center(i), bottom + 11));
    ctx.direction = 'ltr';

    if (kind === 'line') {
      series.forEach((s, j) => {
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        let connected = false;
        s.points.forEach((p, i) => {
          if (!Number.isFinite(p?.value)) { connected = false; return; }
          ctx[connected ? 'lineTo' : 'moveTo'](xLine(i), y(p.value));
          connected = true;
        });
        ctx.stroke();
        s.points.forEach((p, i) => {
          if (!Number.isFinite(p?.value)) return;
          const x = xLine(i), yy = y(p.value), r = 4;
          ctx.fillStyle = s.color;
          ctx.beginPath();
          if (j % 3 === 1) ctx.rect(x-r, yy-r, 2*r, 2*r);
          else if (j % 3 === 2) { ctx.moveTo(x, yy-r-1); ctx.lineTo(x+r+1, yy); ctx.lineTo(x, yy+r+1); ctx.lineTo(x-r-1, yy); ctx.closePath(); }
          else ctx.arc(x, yy, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.stroke();
        });
      });
      return;
    }

    const separation = Math.min(78, cell * .86 / Math.max(1, series.length));
    series.forEach((s, j) => {
      s.points.forEach((p, i) => {
        const x = center(i) + (j - (series.length - 1) / 2) * separation;
        if (!Number.isFinite(p?.value)) return;
        ctx.strokeStyle = s.color;
        ctx.fillStyle = s.color;
        ctx.lineWidth = 2.6;
        const yy = y(p.value);
        if (kind === 'range') {
          const low = y(p.min ?? p.value), high = y(p.max ?? p.value), cap = 7;
          if (low !== high) {
            ctx.beginPath();
            ctx.moveTo(x, low); ctx.lineTo(x, high);
            ctx.moveTo(x - cap, low); ctx.lineTo(x + cap, low);
            ctx.moveTo(x - cap, high); ctx.lineTo(x + cap, high);
            ctx.stroke();
          }
          ctx.beginPath(); ctx.arc(x, yy, 4.8, 0, 2*Math.PI);
          ctx.fillStyle = p.recovered ? '#fff' : s.color; ctx.fill();
          ctx.strokeStyle = p.recovered ? s.color : '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
          ctx.fillStyle = s.color; ctx.textBaseline = 'bottom';
          ctx.font = (separation < 62 ? '600 11px' : '700 13px') + ' system-ui, sans-serif';
          ctx.fillText(p.label ?? format.format(p.value) + '%', x, high - 8);
        } else {
          const width = Math.min(32, separation * .62);
          const zero = y(0);
          const height = Math.max(2, Math.abs(yy - zero));
          ctx.beginPath();
          ctx.roundRect(x - width/2, p.value < 0 ? zero : zero-height, width, height, Math.min(3, height/2));
          ctx.fill();
          ctx.textBaseline = p.value < 0 ? 'top' : 'bottom';
          ctx.font = (separation < 58 ? '600 11px' : '700 12px') + ' system-ui, sans-serif';
          ctx.fillText(p.label ?? format.format(p.value), x, p.value < 0 ? yy + 5 : yy - 6);
        }
      });
    });
  }
  const observer = new ResizeObserver(draw);
  observers.add(observer);
  observer.observe(canvas);
  draw();
  return frame;
}
