import {setupForecast, setupMarket} from './trends.js?v=dashboard';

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
const n = new Intl.NumberFormat('he-IL', {maximumFractionDigits: 2});
const pct = (v) => v === null || v === undefined ? '—' : n.format(v) + '%';
const midpoint = (v) => !v ? null : v.midpointPct ?? (v.minPct + v.maxPct) / 2;
const range = (v) => !v ? '—' : v.midpointPct !== undefined ? pct(v.midpointPct) + '*' :
  v.minPct === v.maxPct ? pct(v.minPct) : n.format(v.minPct) + '–' + pct(v.maxPct);
const delta = (a, b) => Number((a - b).toFixed(2));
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

function chart(groups, {centered = false, units = 'הסתברות (%)'} = {}) {
  const container = el('div', undefined, 'plot');
  const limit = centered ? Math.max(.1, ...groups.flatMap((group) => group.rows.flatMap((row) =>
    [row.value, row.upper].filter(Number.isFinite).map(Math.abs)))) : 100;
  const origin = centered ? 50 : 0;
  const magnitude = (centered ? 50 : 100) / limit;
  for (const group of groups) {
    const section = el('div', undefined, 'group');
    section.append(el('h3', group.label));
    for (const row of group.rows) {
      const measure = el('div', undefined, 'measure c' + row.color);
      const track = el('div', undefined, 'track' + (centered ? ' signed' : ''));
      track.setAttribute('aria-hidden', 'true');
      if (Number.isFinite(row.value)) {
        const addBar = (start, width, kind = '') => {
          const bar = el('div', undefined, 'bar' + kind);
          bar.style.setProperty('--start', start + '%');
          bar.style.setProperty('--width', width + '%');
          track.append(bar);
        };
        if (row.upper > row.value) addBar(0, row.upper * magnitude, ' range');
        if (row.value !== 0) addBar(origin + Math.min(row.value, 0) * magnitude, Math.abs(row.value) * magnitude);
      }
      const value = el('bdi', row.display, 'value');
      value.dir = 'ltr';
      measure.append(el('span', row.name, 'measure-name'), track, value);
      section.append(measure);
    }
    container.append(section);
  }
  container.append(el('p', centered ? units + ' · קו אמצע 0' : units + ' · קנה מידה 0%–100%', 'chart-caption'));
  return container;
}

function forecastSection(report, keys) {
  byId('forecast-legend').replaceChildren(...legend(keys.names));
  const rows = report.forecast.map((day) => ({
    label: date(day.targetDate),
    rows: keys.ids.map((key, color) => {
      const value = day.estimates[key];
      return {
        color, name: labels[color], value: value?.minPct ?? midpoint(value),
        upper: value?.maxPct, display: range(value)
      };
    })
  }));
  const notes = [];
  if (report.forecast.some((day) => keys.ids.some((key) => day.estimates[key]?.midpointPct !== undefined))) {
    notes.push(el('p', '* אמצע טווח ששוחזר מהשוואה מאוחרת.', 'meta'));
  }
  if (report.forecast.some((day) => keys.ids.some((key) => day.estimates[key] === null))) {
    notes.push(el('p', '— אין הערכה מספרית זמינה.', 'meta'));
  }
  byId('forecast').replaceChildren(chart(rows), ...notes);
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

function differences(data, report, key, keys) {
  const history = Object.keys(data.reports).filter((d) => d < key && data.reports[d].weekEndsOn === report.weekEndsOn).sort();
  const previous = data.reports[history.at(-1)];
  const rows = report.forecast.map((day) => {
    const before = previous?.forecast.find((entry) => entry.targetDate === day.targetDate);
    return {
      label: date(day.targetDate),
      rows: keys.ids.map((id, color) => {
        const prev = before?.estimates[id], current = day.estimates[id];
        const a = midpoint(prev), b = midpoint(current);
        const value = a === null || b === null ? null : delta(b, a);
        return {color, name: labels[color], value, display: range(prev) + ' → ' + range(current) + ' (' + signed(value) + ')'};
      })
    };
  });
  const hasComparison = rows.some((group) => group.rows.some((row) => row.value !== null));
  byId('change-caption').textContent = hasComparison
    ? 'לעומת ' + date(history.at(-1)) + ' · הפרשים בין אמצעי טווחים · חלון התחזית להיום התקצר'
    : 'אין בדיקה קודמת בת־השוואה השבוע.';
  byId('changes').replaceChildren(...(hasComparison ? [chart(rows, {centered: true, units: 'נקודות אחוז'})] : []));
  byId('timeline').replaceChildren();
  if (history.length < 2) return;
  const checkDates = [...history, key];
  for (const id of keys.ids) {
    const series = report.forecast.flatMap((forecast) => {
      const rows = checkDates.slice(1).map((check, index) => {
        const read = (d) => midpoint(data.reports[d].forecast.find(
          (entry) => entry.targetDate === forecast.targetDate)?.estimates[id]);
        const a = read(checkDates[index]), b = read(check);
        const value = a === null || b === null ? null : delta(b, a);
        return {color: keys.ids.indexOf(id), name: date(check), display: signed(value), value};
      });
      return rows.filter((r) => r.value !== null).length >= 2 ? [{label: date(forecast.targetDate), rows}] : [];
    });
    if (series.length) byId('timeline').append(
      el('h3', 'התפתחות לפי בדיקה · ' + data.scenarios[id]),
      chart(series, {centered: true, units: 'נקודות אחוז'})
    );
  }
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
  const eligible = (sample) => sample.withinReportWeek && sample.eventWindowEndsAt &&
    sample.targetDate >= key && sample.targetDate <= report.weekEndsOn &&
    Date.parse(sample.eventWindowEndsAt) > Date.parse(sample.observedAt || report.publishedAt);
  const current = (data.marketObservations[key] || []).filter(eligible);
  const output = [];
  const graph = [];
  if (!current.length) output.push(el('p', 'אין חוזים מתאימים שנדגמו עד סוף השבוע.', 'meta'));
  for (const sample of current) {
    const weekDates = Object.keys(data.reports).filter((d) => d < key && data.reports[d].weekEndsOn === report.weekEndsOn).sort();
    const samples = weekDates.flatMap((day) => (data.marketObservations[day] || [])
      .filter((previous) => sameContract(sample, previous)).map((previous) => ({day, previous})));
    const previous = [...samples].reverse().find((item) => prices(sample, item.previous)[1] !== null);
    const [now, before] = prices(sample, previous?.previous);
    const title = marketEvents[sample.event] + ' · ' + date(sample.targetDate);
    const node = el('div', undefined, 'market-row');
    node.append(link(sample.contractUrl, title) || el('strong', title));
    node.append(el('p', 'צד ' + sample.outcome + ' · ' + sampleTime(sample) + ' · מחיר ' +
      pct(now) + (before === null ? ' · אין מדגם קודם בר־השוואה' :
        ' · קודם ' + pct(before) + ' · ' + signed(delta(now, before)) + ' נק׳ אחוז'), 'meta'));
    node.append(el('p', 'סיום האירוע ' + dateTime.format(new Date(sample.eventWindowEndsAt)), 'meta'));
    if (previous?.previous.provenance === 'market_price_history') node.append(el('p', 'המחיר הקודם שוחזר מהיסטוריית השוק.', 'meta'));
    output.push(node);
    if (previous) {
      const history = [...samples, {day: key, previous: sample}];
      const rows = history.slice(1).map((item, index) => {
        const [a, b] = prices(item.previous, history[index].previous);
        const v = b === null ? null : delta(a, b);
        return {color: 0, name: date(item.day), value: v, display: signed(v)};
      });
      if (rows.some((row) => row.value !== null)) graph.push({label: title, rows});
    }
  }
  if (graph.length) output.push(chart(graph, {centered: true, units: 'נקודות אחוז'}));
  byId('market').replaceChildren(...output);
}

function show(data, key) {
  const report = data.reports[key];
  const keys = {ids: Object.keys(data.scenarios), names: Object.values(data.scenarios)};
  byId('stamp').textContent = 'פורסם ' + dateTime.format(new Date(report.publishedAt));
  byId('week').textContent = 'הערכת שיפוט עד שבת ' + date(report.weekEndsOn);
  const total = report.cumulativeThroughEndOfWeek?.broadCampaign;
  byId('headline').textContent = 'חידוש מערכה רחבה עד שבת · ' + (total ? range(total) : 'אין אומדן מצטבר');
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
