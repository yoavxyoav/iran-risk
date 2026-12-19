const dayMs = 24 * 60 * 60 * 1000;
const wholeDate = new Intl.DateTimeFormat('he-IL', {
  timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'long', year: 'numeric'
});
const shortDate = new Intl.DateTimeFormat('he-IL', {
  timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric'
});
const clock = new Intl.DateTimeFormat('he-IL', {
  timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});
const number = new Intl.NumberFormat('he-IL', {maximumFractionDigits: 2});
const events = {
  israel_iran_ceasefire_break: 'שבירת הפסקת האש ישראל–איראן',
  us_qualifying_strike_in_iran: 'תקיפה אמריקאית לפי תנאי החוזה',
  broad_campaign_resumption: 'חידוש מערכה רחבה'
};
const methods = {
  midpoint: 'אמצע מרווח', approx_midpoint: 'אמצע מרווח משוער', ask: 'מחיר היצע',
  bid: 'מחיר ביקוש', last_trade: 'עסקה אחרונה', reported_price: 'מחיר מדווח'
};
const palette = ['#14637d', '#087562', '#a64723'];
const marketColor = '#764986';
const byId = (id) => document.getElementById(id);
const dateMs = (date) => Date.parse(date + 'T12:00:00Z');
const dateKey = (ms) => new Date(ms).toISOString().slice(0, 10);
const addDays = (date, days) => dateKey(dateMs(date) + days * dayMs);

function allDays(first, last) {
  return Array.from({length: Math.round((dateMs(last) - dateMs(first)) / dayMs) + 1},
    (_, offset) => addDays(first, offset));
}

function seriesFor(data, dates, horizon) {
  return Object.entries(data.scenarios).map(([key, name], index) => ({
    name, color: palette[index],
    dots: dates.map((date) => {
      const report = data.reports[date];
      if (!report) return null;
      const row = horizon === 'weekly' ? null :
        report.forecast.find((entry) => entry.targetDate === addDays(date, Number(horizon)));
      const estimate = horizon === 'weekly' ? report.cumulativeThroughEndOfWeek?.[key] : row?.estimates[key];
      if (!estimate) return null;
      const midpoint = estimate.midpointPct ?? (estimate.minPct + estimate.maxPct) / 2;
      return {
        value: midpoint, min: estimate.minPct ?? midpoint, max: estimate.maxPct ?? midpoint,
        recovered: estimate.midpointPct !== undefined ||
          (row && ['later_comparison', 'reconstructed_midpoint', 'retrieved_excerpt'].includes(row.provenance)),
        week: horizon === 'weekly' ? report.weekEndsOn : null
      };
    })
  }));
}

function marketGroups(data) {
  const groups = new Map();
  for (const [date, records] of Object.entries(data.marketObservations)) {
    for (const sample of records) {
      const identity = sample.contractId || sample.contractUrl;
      const parts = [sample.event, sample.targetDate, sample.outcome, sample.method, identity || null];
      const key = JSON.stringify(parts);
      if (!groups.has(key)) groups.set(key, {sample, known: Boolean(identity && sample.method), observations: new Map()});
      const byDate = groups.get(key).observations;
      if (!byDate.has(date)) byDate.set(date, []);
      byDate.get(date).push(sample);
    }
  }
  return [...groups.values()].sort((a, b) =>
    b.sample.targetDate.localeCompare(a.sample.targetDate) || Number(b.known) - Number(a.known));
}

function element(tag, value, cls) {
  const node = document.createElement(tag);
  if (value !== undefined) node.textContent = value;
  if (cls) node.className = cls;
  return node;
}

function webLink(url, label) {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (!['https:', 'http:'].includes(parsed.protocol)) return null;
    const node = element('a', label);
    node.href = parsed.href;
    return node;
  } catch {
    return null;
  }
}

function chartScale(series) {
  const maximum = Math.max(.1, ...series.flatMap(({dots}) => dots.filter(Boolean).map((dot) => dot.max)));
  const power = 10 ** Math.floor(Math.log10(maximum / 4));
  const step = [1, 2, 2.5, 5, 10].map((v) => v * power).find((v) => maximum <= 4 * v);
  return {step, ceiling: Math.min(100, Math.ceil(maximum / step) * step)};
}

function segments(dots, join) {
  const runs = [];
  let run = [];
  dots.forEach((dot, index) => {
    if (!dot || (run.length && run.at(-1).dot.week !== dot.week)) {
      if (run.length) runs.push(run);
      run = [];
    }
    if (dot) {
      run.push({dot, index});
      if (!join) {
        runs.push(run);
        run = [];
      }
    }
  });
  if (run.length) runs.push(run);
  return runs;
}

function timeline(canvas, onSelect) {
  const ctx = canvas.getContext('2d');
  let state;
  let bounds;

  function draw() {
    if (!state || !ctx) return;
    const {dates, series, selected, unit, join} = state;
    const {width, height} = canvas.getBoundingClientRect();
    if (!width || !height) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.scale(ratio, ratio);
    const left = 42, right = width - 13, top = 13, bottom = height - 33;
    const x = (index) => dates.length === 1 ? (left + right) / 2 :
      left + index * (right - left) / (dates.length - 1);
    const {step, ceiling} = chartScale(series);
    const y = (v) => bottom - v / ceiling * (bottom - top);
    bounds = {left, right, size: dates.length};

    ctx.font = '11px system-ui, sans-serif';
    ctx.direction = 'ltr';
    ctx.lineWidth = 1;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let tick = 0; tick <= ceiling + .00001; tick += step) {
      ctx.fillStyle = '#486171';
      ctx.fillText(number.format(tick) + unit, left - 6, y(tick));
      ctx.strokeStyle = '#d6e1e5';
      ctx.beginPath();
      ctx.moveTo(left, y(tick));
      ctx.lineTo(right, y(tick));
      ctx.stroke();
    }
    ctx.strokeStyle = '#8aa3ac';
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(x(selected), top);
    ctx.lineTo(x(selected), bottom);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.textAlign = 'center';
    const period = Math.max(1, Math.ceil((dates.length - 1) / Math.max(1, Math.floor((right - left) / 65))));
    const labels = dates.map((_, i) => i).filter((i) => i === dates.length - 1 ||
      (i % period === 0 && (i === 0 || x(dates.length - 1) - x(i) >= 34)));
    for (const index of labels) {
      ctx.fillStyle = '#486171';
      ctx.fillText(shortDate.format(dateMs(dates[index])), x(index), bottom + 15);
    }

    for (const {color, dots} of series) {
      const runs = segments(dots, join);
      if (join && runs.length > 1) {
        ctx.beginPath();
        for (let i = 1; i < runs.length; i++) {
          const before = runs[i - 1].at(-1);
          const after = runs[i][0];
          if (before.dot.week !== after.dot.week || after.index === before.index + 1) continue;
          ctx.moveTo(x(before.index), y(before.dot.value));
          ctx.lineTo(x(after.index), y(after.dot.value));
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.9;
        ctx.setLineDash([5, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      for (const run of runs) {
        if (run.length > 1) {
          if (run.some(({dot}) => dot.max > dot.min)) {
            ctx.fillStyle = color;
            ctx.globalAlpha = .13;
            ctx.beginPath();
            run.forEach(({index, dot}, i) => ctx[i === 0 ? 'moveTo' : 'lineTo'](x(index), y(dot.max)));
            for (const {index, dot} of [...run].reverse()) ctx.lineTo(x(index), y(dot.min));
            ctx.closePath();
            ctx.fill();
            ctx.globalAlpha = 1;
          }
          ctx.beginPath();
          run.forEach(({index, dot}, i) => ctx[i === 0 ? 'moveTo' : 'lineTo'](x(index), y(dot.value)));
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.9;
          ctx.stroke();
        }
        for (const {index, dot} of run) {
          const cx = x(index);
          if (dot.max > dot.min) {
            ctx.strokeStyle = color;
            ctx.globalAlpha = .45;
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(cx, y(dot.max));
            ctx.lineTo(cx, y(dot.min));
            ctx.stroke();
            ctx.globalAlpha = 1;
          }
          ctx.beginPath();
          ctx.arc(cx, y(dot.value), index === selected ? 4.6 : 2.8, 0, Math.PI * 2);
          ctx.fillStyle = dot.recovered ? '#fff' : color;
          ctx.fill();
          if (dot.recovered) {
            ctx.strokeStyle = color;
            ctx.lineWidth = 1.6;
            ctx.stroke();
          }
        }
      }
    }
  }

  new ResizeObserver(draw).observe(canvas);
  canvas.addEventListener('click', (event) => {
    if (!bounds) return;
    const offset = event.clientX - canvas.getBoundingClientRect().left;
    const index = Math.round((offset - bounds.left) / (bounds.right - bounds.left) * (bounds.size - 1));
    onSelect(Math.max(0, Math.min(bounds.size - 1, index)));
  });
  return (dates, series, selected, unit, join = true) => {
    state = {dates, series, selected, unit, join};
    draw();
  };
}

function setDates(select, dates, selected) {
  select.replaceChildren(...dates.map((date) => new Option(wholeDate.format(dateMs(date)), date)));
  select.value = selected;
}

function setupForecast(data) {
  const keys = Object.keys(data.reports).sort();
  const dates = allDays(keys[0], keys.at(-1));
  const mode = byId('forecast-mode');
  const picker = byId('forecast-date');
  const output = byId('forecast-values');
  byId('archive-range').textContent = wholeDate.format(dateMs(keys[0])) + ' עד ' +
    wholeDate.format(dateMs(keys.at(-1))) + ' · ' + keys.length + ' דוחות';
  Object.values(data.scenarios).forEach((name, index) => {
    const legend = element('span', undefined, 'c' + index);
    legend.append(element('i', undefined, 'swatch'), document.createTextNode(name));
    byId('trends-legend').append(legend);
  });
  setDates(picker, dates, dates.at(-1));
  const renderChart = timeline(byId('forecast-chart'), (i) => {
    picker.value = dates[i];
    render();
  });
  let series;
  function render() {
    const index = dates.indexOf(picker.value);
    const report = data.reports[picker.value];
    output.replaceChildren();
    renderChart(dates, series, index, '%');
    if (!report) {
      output.append(element('p', 'אין דוח בארכיון לתאריך הזה.', 'meta'));
      return;
    }
    series.forEach(({name, dots}, i) => {
      const p = element('p', undefined, 'c' + i);
      const dot = dots[index];
      const score = !dot ? 'אין אומדן' : dot.min === dot.max ? number.format(dot.value) + '%' :
        number.format(dot.min) + '–' + number.format(dot.max) + '%';
      const formatted = element('bdi', score);
      p.append(document.createTextNode(name), element('strong'));
      p.lastElementChild.append(formatted);
      if (dot?.recovered) p.append(element('small', 'שוחזר', 'meta'));
      output.append(p);
    });
    const source = element('a', 'לדוח המקורי');
    source.href = './?report=' + picker.value;
    output.append(source);
  }
  function refreshMode() {
    series = seriesFor(data, dates, mode.value);
    byId('forecast-note').textContent = mode.value === 'weekly'
      ? 'עד שבת של שבוע הפרסום. אורך החלון משתנה במהלך השבוע.'
      : 'סיכוי להתחלה בתאריך היעד · הציר האופקי מציג את תאריך הפרסום.';
    if (series.every(({dots}) => !dots[dates.indexOf(picker.value)])) {
      const last = dates.findLastIndex((_, i) => series.some(({dots}) => dots[i]));
      if (last >= 0) picker.value = dates[last];
    }
    render();
  }
  mode.addEventListener('change', refreshMode);
  picker.addEventListener('change', render);
  refreshMode();
}

function setupMarket(data) {
  const groups = marketGroups(data);
  if (!groups.length) {
    byId('market-panel').hidden = true;
    return;
  }
  const contracts = byId('market-contract');
  const picker = byId('market-date');
  const output = byId('market-values');
  const groupLabel = ({sample}) => events[sample.event] + ' · ' +
    shortDate.format(dateMs(sample.targetDate)) + ' · ' + sample.outcome + ' · ' +
    (methods[sample.method] || 'שיטה לא ידועה');
  contracts.replaceChildren(...groups.map((group, index) =>
    new Option(groupLabel(group), String(index))));
  const documented = groups.findIndex(({known}) => known);
  contracts.value = String(documented >= 0 ? documented : 0);
  let dates, group, series;
  const renderChart = timeline(byId('market-chart'), (i) => {
    picker.value = dates[i];
    render();
  });
  function render() {
    const index = dates.indexOf(picker.value);
    const samples = group.observations.get(picker.value);
    output.replaceChildren();
    renderChart(dates, series, index, '', group.known);
    if (!samples) {
      output.append(element('p', 'אין דגימה בתאריך הזה.', 'meta'));
      return;
    }
    for (const sample of samples) {
      const price = element('p');
      price.append(element('strong', number.format(sample.priceCents) + ' סנט'));
      const time = sample.observedAt ? clock.format(new Date(sample.observedAt)) : sample.observedLocalTime;
      const recovered = ['reconstructed_from_later_chart', 'market_price_history'].includes(sample.provenance);
      if (time || recovered) price.append(element('small', [time, recovered && 'שוחזר'].filter(Boolean).join(' · '), 'meta'));
      output.append(price);
    }
    const link = webLink(group.sample.contractUrl, 'לחוזה בפולימרקט');
    if (link) output.append(link);
  }
  function refreshContract() {
    group = groups[Number(contracts.value)];
    const measured = [...group.observations.keys()].sort();
    dates = allDays(measured[0], measured.at(-1));
    setDates(picker, dates, measured.at(-1));
    series = [{color: marketColor, dots: dates.map((day) => {
      const sample = group.observations.get(day)?.at(-1);
      if (!sample) return null;
      return {
        value: sample.priceCents, min: sample.priceCents, max: sample.priceCents,
        recovered: ['reconstructed_from_later_chart', 'market_price_history'].includes(sample.provenance)
      };
    })}];
    byId('market-note').textContent = group.known ? 'הדגימה האחרונה בכל תאריך.' :
      'דגימות ללא מזהה חוזה או שיטת מדידה מאומתת.';
    render();
  }
  contracts.addEventListener('change', refreshContract);
  picker.addEventListener('change', render);
  refreshContract();
}

async function start() {
  const response = await fetch('./iran-risk-data.json', {cache: 'no-cache'});
  if (!response.ok) throw new Error('Unable to load the archive');
  const data = await response.json();
  if (!Object.keys(data.reports).length) {
    byId('trends-status').textContent = 'אין עדיין דוחות בארכיון.';
    return;
  }
  setupForecast(data);
  setupMarket(data);
  byId('trends').hidden = false;
  byId('trends-status').hidden = true;
}

start().catch(() => {
  byId('trends-status').textContent = 'טעינת הטרנדים נכשלה. אפשר לנסות שוב ברענון העמוד.';
});
