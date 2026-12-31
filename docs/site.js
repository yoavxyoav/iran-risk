import {setupForecast, setupMarket} from './trends.js?v=charts-2';
import {chart, scenarioColors, targetColors, disposeReportCharts} from './charts.js?v=charts-2';

const byId = (id) => document.getElementById(id);
const dateTime = new Intl.DateTimeFormat('he-IL', {
  timeZone: 'Asia/Jerusalem', dateStyle: 'long', timeStyle: 'short'
});
const dayName = new Intl.DateTimeFormat('he-IL', {
  timeZone: 'Asia/Jerusalem', weekday: 'short', day: 'numeric', month: 'numeric'
});
const clock = new Intl.DateTimeFormat('he-IL', {
  timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});
const labels = ['מערכה רחבה', 'עימות ישיר', 'תקיפת ארה״ב'];
const types = {
  verified_fact: 'עובדה מאומתת', statement: 'הצהרה',
  unconfirmed_report: 'דיווח לא מאומת', recycled_report: 'דיווח ממוחזר',
  assessment: 'הערכה'
};
const marketEvents = {
  israel_iran_ceasefire_break: 'שבירת הפסקת האש ישראל–איראן',
  us_qualifying_strike_in_iran: 'תקיפה אמריקאית לפי תנאי החוזה',
  broad_campaign_resumption: 'חידוש מערכה רחבה'
};
const n = new Intl.NumberFormat('he-IL', {maximumFractionDigits: 3});
const pct = (v) => v === null || v === undefined ? '—' : n.format(v) + '%';
const midpoint = (v) => !v ? null : v.midpointPct ?? (v.minPct + v.maxPct) / 2;
const range = (v) => !v ? '—' : v.midpointPct !== undefined ? pct(v.midpointPct) + '*' :
  v.minPct === v.maxPct ? pct(v.minPct) : n.format(v.minPct) + '–' + pct(v.maxPct);
const delta = (a, b) => Number((a - b).toFixed(3));
const signed = (v) => v === null ? '—' : (v > 0 ? '+' : '') + n.format(v);
const date = (v) => dayName.format(new Date(v + 'T12:00:00Z'));

function el(tag, value, className) {
  const node = document.createElement(tag);
  if (value !== undefined) node.textContent = value;
  if (className) node.className = className;
  return node;
}

function link(url, label) {
  try {
    const parsed = new URL(url);
    if (!['https:', 'http:'].includes(parsed.protocol)) return null;
    const a = el('a', label || parsed.hostname.replace(/^www\./, ''));
    a.href = parsed.href;
    a.rel = 'noopener noreferrer';
    a.target = '_blank';
    return a;
  } catch {
    return null;
  }
}

function sources(urls) {
  const list = el('div', undefined, 'sources');
  const counts = new Map();
  for (const url of new Set(urls || [])) {
    const a = link(url);
    if (!a) continue;
    const label = a.textContent;
    const count = (counts.get(label) || 0) + 1;
    counts.set(label, count);
    if (count > 1) a.textContent += ' ' + count;
    list.append(a);
  }
  return list;
}

function legend(names) {
  return names.map((name, index) => {
    const item = el('span', undefined, 'c' + index);
    item.append(el('i', undefined, 'swatch'), document.createTextNode(name));
    return item;
  });
}

function forecastSection(report, keys) {
  byId('forecast-legend').replaceChildren(...legend(keys.names));
  const series = keys.ids.map((key, i) => ({
    name: keys.names[i], color: scenarioColors[i],
    points: report.forecast.map(day => {
      const v = day.estimates[key];
      if (midpoint(v) === null) return null;
      return {value: midpoint(v), min: v.minPct, max: v.maxPct, label: range(v),
        recovered: v.midpointPct !== undefined};
    })
  }));
  const chartNode = chart({dates: report.forecast.map(d => date(d.targetDate)), series,
    kind: 'range', units: '%', title: 'הסתברות יומית לתחילת התרחיש'});
  const totals = el('div', undefined, 'weekly-totals');
  keys.ids.forEach((key, i) => {
    const cell = el('div', undefined, 'total c' + i);
    cell.append(el('span', keys.names[i]), el('bdi', range(report.cumulativeThroughEndOfWeek?.[key])));
    totals.append(cell);
  });
  const notes = [];
  if (report.forecast.some(day => keys.ids.some(key => day.estimates[key]?.midpointPct !== undefined))) {
    notes.push(el('p', '* אמצע טווח ששוחזר מהשוואה מאוחרת.', 'meta'));
  }
  if (report.forecast.some(day => keys.ids.some(key => day.estimates[key] == null))) {
    notes.push(el('p', '— אין הערכה מספרית זמינה.', 'meta'));
  }
  byId('forecast').replaceChildren(chartNode, el('p', 'מצטבר עד שבת', 'totals-label'), totals, ...notes);
}

function notesSection(report) {
  const content = [el('p', report.summary.he)];
  if (report.summary.items?.length) {
    const list = el('ul');
    for (const item of report.summary.items) {
      const li = el('li');
      li.append(el('strong', types[item.kind] + ' · '), document.createTextNode(item.he), sources(item.sourceUrls));
      list.append(li);
    }
    content.push(list);
  }
  content.push(sources(report.summary.sourceUrls));
  for (const note of report.qualityNotes || []) content.push(el('p', note, 'meta'));
  byId('notes').replaceChildren(...content);
}

function calendarDays(first, last) {
  const result = [];
  for (let t = Date.parse(first + 'T12:00:00Z'); t <= Date.parse(last + 'T12:00:00Z'); t += 86400000)
    result.push(new Date(t).toISOString().slice(0, 10));
  return result;
}
function weekStart(end) {
  return new Date(Date.parse(end + 'T12:00:00Z') - 6 * 86400000).toISOString().slice(0, 10);
}
const shortDate = d => d.slice(8) + '.' + d.slice(5, 7);

function differences(data, report, key, keys) {
  const history = Object.keys(data.reports).filter(d => d < key && data.reports[d].weekEndsOn === report.weekEndsOn).sort();
  const previous = data.reports[history.at(-1)];
  const series = keys.ids.map((id, i) => ({
    name: keys.names[i], color: scenarioColors[i],
    points: report.forecast.map(day => {
      const before = previous?.forecast.find(entry => entry.targetDate === day.targetDate);
      const prev = before?.estimates[id], current = day.estimates[id];
      const a = midpoint(prev), b = midpoint(current);
      const value = a === null || b === null ? null : delta(b, a);
      return {value, label: signed(value), detail: range(prev) + ' → ' + range(current) + '  (' + signed(value) + ')'};
    })
  }));
  const hasComparison = series.some(s => s.points.some(p => p.value !== null));
  byId('change-caption').textContent = hasComparison
    ? 'לעומת ' + date(history.at(-1)) + ' · אמצעי טווחים · חלון התחזית להיום התקצר'
    : 'אין בדיקה קודמת בת־השוואה השבוע.';
  const changes = byId('changes');
  changes.replaceChildren();
  if (hasComparison) {
    const keyLegend = el('div', undefined, 'legend');
    keyLegend.append(...legend(keys.names));
    changes.append(keyLegend, chart({dates: report.forecast.map(d => date(d.targetDate)), series,
      kind: 'bar', detail: true, title: 'שינוי מהבדיקה הקודמת בנקודות אחוז'}));
  }
  const timeline = byId('timeline');
  timeline.replaceChildren();
  if (history.length < 2) return;
  const checkDates = [...history, key];
  const days = calendarDays(weekStart(report.weekEndsOn), key);
  const targets = report.forecast.map(d => d.targetDate);
  const groups = keys.ids.map((id, i) => ({
    id, i, series: targets.map((target, j) => ({
      name: shortDate(target), color: targetColors[j],
      points: days.map(check => {
        const index = checkDates.indexOf(check);
        if (index <= 0) return null;
        const read = d => midpoint(data.reports[d].forecast.find(entry => entry.targetDate === target)?.estimates[id]);
        const a = read(checkDates[index - 1]), b = read(check);
        return a === null || b === null ? null : {value: delta(b, a)};
      })
    }))
  })).filter(group => group.series.some(s => s.points.filter(Boolean).length >= 2));
  if (!groups.length) return;
  const heading = el('h2', 'התפתחות השינוי בתחזיות');
  const axis = el('p', 'נקודות אחוז לפי תאריך הבדיקה', 'meta');
  const targetLegend = el('div', undefined, 'legend target-legend');
  targets.forEach((target, j) => {
    const item = el('span', undefined);
    const mark = el('i', undefined, 'swatch');
    mark.style.background = targetColors[j];
    item.append(mark, document.createTextNode(shortDate(target)));
    targetLegend.append(item);
  });
  const grid = el('div', undefined, 'small-multiples');
  for (const group of groups) {
    const card = el('div', undefined, 'mini-chart');
    const label = el('h3', keys.names[group.i]);
    label.style.color = scenarioColors[group.i];
    card.append(label, chart({dates: days.map(shortDate), series: group.series, kind: 'line',
      compact: true, title: label.textContent + ' – שינוי בנקודות אחוז'}));
    grid.append(card);
  }
  timeline.append(heading, axis, targetLegend, grid);
}

function sameContract(a, b) {
  return a.event === b.event && a.targetDate === b.targetDate && a.outcome === b.outcome &&
    (a.contractId && b.contractId ? a.contractId === b.contractId :
      a.contractUrl && b.contractUrl && a.contractUrl === b.contractUrl);
}

function sampleTime(sample) {
  return sample.observedAt ? clock.format(new Date(sample.observedAt)) : sample.observedLocalTime || 'שעה לא זמינה';
}

function prices(a, b) {
  const hasSpread = (x) => Number.isFinite(x.bidCents) && Number.isFinite(x.askCents);
  if (b && hasSpread(a) && hasSpread(b)) {
    const mid = (x) => (x.bidCents + x.askCents) / 2;
    return [mid(a), mid(b)];
  }
  return [a.priceCents, b && a.method && a.method === b.method ? b.priceCents : null];
}

function marketSection(data, report, key) {
  const eligible = sample => sample.withinReportWeek && sample.eventWindowEndsAt &&
    sample.targetDate >= key && sample.targetDate <= report.weekEndsOn &&
    Date.parse(sample.eventWindowEndsAt) > Date.parse(sample.observedAt || report.publishedAt);
  const current = (data.marketObservations[key] || []).filter(eligible);
  const output = [];
  const graph = el('div', undefined, 'market-multiples');
  const cards = el('div', undefined, 'market-cards');
  const days = calendarDays(weekStart(report.weekEndsOn), key);
  if (!current.length) output.push(el('p', 'אין חוזים מתאימים שנדגמו עד סוף השבוע.', 'meta'));
  for (const sample of current) {
    const color = sample.event === 'israel_iran_ceasefire_break' ? scenarioColors[1] :
      sample.event === 'us_qualifying_strike_in_iran' ? scenarioColors[2] : scenarioColors[0];
    const samples = days.slice(0,-1).flatMap(day => {
      const match = (data.marketObservations[day] || []).filter(previous =>
        sameContract(sample, previous) && prices(sample, previous)[1] !== null).at(-1);
      return match ? [{day, previous: match}] : [];
    });
    const previous = samples.at(-1);
    const [now, before] = prices(sample, previous?.previous);
    const title = marketEvents[sample.event] + ' · ' + date(sample.targetDate);
    const card = el('div', undefined, 'market-row');
    card.style.setProperty('--contract-color', color);
    card.append(link(sample.contractUrl, title) || el('strong', title));
    const value = el('div', undefined, 'market-price');
    value.append(el('bdi', n.format(now) + '¢', 'market-current'));
    if (before !== null) {
      value.append(el('bdi', n.format(before) + '¢ → ' + n.format(now) + '¢', 'market-before'));
      value.append(el('bdi', signed(delta(now, before)) + ' נק׳ אחוז', 'market-delta'));
    } else value.append(el('span', 'אין מדגם קודם בר־השוואה', 'meta'));
    card.append(value);
    card.append(el('p', 'צד ' + sample.outcome + ' · דגימה ' + sampleTime(sample) + ' · סיום ' +
      dateTime.format(new Date(sample.eventWindowEndsAt)), 'meta'));
    if (previous) card.append(el('p', 'דגימה קודמת: ' + date(previous.day) + ' ' + sampleTime(previous.previous) +
      (previous.previous.provenance === 'market_price_history' ? ' · שוחזר מהיסטוריית השוק' : ''), 'meta'));
    cards.append(card);
    if (!previous) continue;
    const history = [...samples, {day: key, previous: sample}];
    const points = days.map(day => {
      const index = history.findIndex(item => item.day === day);
      if (index <= 0) return null;
      const [a,b] = prices(history[index].previous, history[index-1].previous);
      if (b === null) return null;
      const value = delta(a,b);
      return {value, label: signed(value)};
    });
    if (points.some(Boolean)) {
      const panel = el('div', undefined, 'mini-chart');
      const label = el('h3', title);
      label.style.color = color;
      panel.append(label, chart({dates: days.map(shortDate), series: [{name: title, color, points}],
        kind: 'bar', compact: true, title: title + ' – שינוי בנקודות אחוז'}));
      graph.append(panel);
    }
  }
  if (graph.childElementCount) output.push(el('p', 'נקודות אחוז לפי תאריך הבדיקה', 'meta'), graph);
  if (cards.childElementCount) output.push(cards);
  byId('market').replaceChildren(...output);
}

function show(data, key) {
  disposeReportCharts();
  const report = data.reports[key];
  const keys = {ids: Object.keys(data.scenarios), names: Object.values(data.scenarios)};
  byId('stamp').textContent = 'פורסם ' + dateTime.format(new Date(report.publishedAt));
  byId('week').textContent = 'הערכת שיפוט עד שבת ' + date(report.weekEndsOn);
  const total = report.cumulativeThroughEndOfWeek?.broadCampaign;
  byId('headline').replaceChildren(el('span', 'חידוש מערכה רחבה עד שבת'), el('bdi', total ? range(total) : 'אין אומדן מצטבר', 'headline-value'));
  byId('confidence').textContent = report.confidence === 'low' ? 'ביטחון נמוך' : '';
  forecastSection(report, keys);
  notesSection(report);
  differences(data, report, key, keys);
  marketSection(data, report, key);
}

async function start() {
  const response = await fetch('./iran-risk-data.json', {cache: 'no-cache'});
  if (!response.ok) throw new Error('HTTP ' + response.status);
  const data = await response.json();
  const dates = Object.keys(data.reports).sort().reverse();
  if (!dates.length) throw new Error('Missing reports');
  const archive = byId('archive');
  for (const key of dates) archive.append(new Option(date(key) + ' · ' + key.slice(0, 4), key));
  const requested = new URL(location.href).searchParams.get('report');
  archive.value = dates.includes(requested) ? requested : dates[0];
  show(data, archive.value);
  archive.disabled = false;

  function selectReport(key, fromTrend = false) {
    archive.value = key;
    const url = new URL(location.href);
    url.searchParams.set('report', key);
    if (fromTrend) url.hash = 'daily-report';
    history.replaceState(null, '', url);
    show(data, key);
    if (fromTrend) byId('daily-report').scrollIntoView();
  }

  archive.addEventListener('change', () => selectReport(archive.value));
  setupForecast(data, (key) => selectReport(key, true));
  setupMarket(data);
  byId('dashboard').hidden = false;
  byId('status').hidden = true;
  const section = location.hash.slice(1) || (dates.includes(requested) ? 'daily-report' : '');
  byId(section)?.scrollIntoView();
}

start().catch(() => { byId('status').textContent = 'טעינת הדוחות נכשלה. אפשר לנסות שוב ברענון העמוד.'; });

