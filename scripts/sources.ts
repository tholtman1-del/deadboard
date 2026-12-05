// Where do players come from? One report from Umami (sources of the visitors who opened the bench,
// tagged links, the "arrived" event for visits with no referrer, countries on the rise) and Google
// Search Console (searches for the name per day: a jump means people heard of DEADBOARD somewhere
// that day, and the countries say where). Both read through the logged-in Chrome of `npm run umami`
// (port 9333, profile ~/.deadboard/umami-profile); Search Console needs a Google login with access
// to the deadboard.org property in that window.
//
//   npm run sources                 last 7 days against the 7 before, Search Console last 30 days
//   npm run sources -- --days 14
//   npm run sources -- --no-gsc     Umami only
//
// Search Console is read from its web page (there is no free API without OAuth setup): if Google
// changes the page, that part says so and the Umami part still works.
import { fileURLToPath } from 'node:url';
import { gscDay, gscRows, sourceGroup, spikes, tagGroup } from '../src/sources';
import { evaluate, eventValues, PORT, type Tab, tabs, umami, WEBSITE } from './umami';

const DAY = 86_400_000;

const pad = (x: string | number, n: number) => String(x).padStart(n);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

interface Attribution { referrer: { name: string; value: number }[]; utm_source: { name: string; value: number }[]; total: { visitors: number } }
async function attribution(startAt: number, endAt: number): Promise<Attribution> {
  return umami<Attribution>('/reports/attribution', {}, {
    websiteId: WEBSITE, type: 'attribution', filters: {},
    parameters: { startDate: new Date(startAt).toISOString(), endDate: new Date(endAt).toISOString(), model: 'first-click', type: 'event', step: 'bench ready' },
  });
}
/** Bench players per source group (first visit's source), plus "No source known" for the rest. */
async function benchSources(startAt: number, endAt: number): Promise<{ total: number; groups: Map<string, number> }> {
  const a = await attribution(startAt, endAt);
  const groups = new Map<string, number>();
  const add = (g: string, n: number) => groups.set(g, (groups.get(g) ?? 0) + n);
  for (const r of a.referrer ?? []) add(sourceGroup(r.name), r.value);
  for (const r of a.utm_source ?? []) add(tagGroup(r.name), r.value);
  const known = [...groups.values()].reduce((s, n) => s + n, 0);
  groups.set('No source known', Math.max(0, a.total.visitors - known));
  return { total: a.total.visitors, groups };
}

async function umamiReport(days: number): Promise<void> {
  const now = Date.now();
  const cur = await benchSources(now - days * DAY, now);
  const prev = await benchSources(now - 2 * days * DAY, now - days * DAY);
  console.log(`\nPLAYERS WHO OPENED THE BENCH, by where their visit came from (Umami attribution, first click)`);
  console.log(`last ${days} days: ${cur.total} (${(cur.total / days).toFixed(0)}/day) · the ${days} days before: ${prev.total}\n`);
  console.log(`${'source'.padEnd(34)}${pad('now', 6)}${pad('/day', 7)}${pad('before', 8)}  change`);
  const names = [...new Set([...cur.groups.keys(), ...prev.groups.keys()])].sort((x, y) => (cur.groups.get(y) ?? 0) - (cur.groups.get(x) ?? 0));
  for (const g of names) {
    const n = cur.groups.get(g) ?? 0, p = prev.groups.get(g) ?? 0;
    if (n + p < 2) continue;
    const ch = p ? `${n >= p ? '+' : ''}${Math.round((100 * (n - p)) / p)}%` : 'new';
    console.log(`${g.slice(0, 33).padEnd(34)}${pad(n, 6)}${pad((n / days).toFixed(1), 7)}${pad(p, 8)}  ${ch}`);
  }

  // per day: when a source jumps, the day says which post or video it was
  const top = names.filter((g) => g !== 'No source known').slice(0, 7);
  console.log(`\nPER DAY (bench players; UTC days)\n${'day'.padEnd(11)}${pad('all', 5)}${pad('unknown', 8)}${top.map((g) => pad(g.split(' ')[0].slice(0, 9), 10)).join('')}`);
  const today0 = Date.parse(iso(now));
  for (let i = Math.max(days, 14) - 1; i >= 0; i--) {
    const s = today0 - i * DAY;
    const d = await benchSources(s, Math.min(s + DAY, now));
    console.log(`${iso(s).padEnd(11)}${pad(d.total, 5)}${pad(d.groups.get('No source known') ?? 0, 8)}${top.map((g) => pad(d.groups.get(g) ?? 0, 10)).join('')}`);
  }

  // visits with no referrer and no tag: how they were opened, and whether the device had played before
  const how = await eventValues('arrived', 'how', now - days * DAY, now);
  const before = await eventValues('arrived', 'before', now - days * DAY, now);
  const list = (m: Map<string, number>) => [...m].sort((x, y) => y[1] - x[1]).map(([k, n]) => `${k} ${n}`).join(' · ') || '(no data yet)';
  console.log(`\nVISITS WITH NO SOURCE ("arrived" event, all pages)\n  opened in:      ${list(how)}\n  played before:  ${list(before)}`);
  console.log(`  ("no" = a new device; "earlier day" = a returning player; "in-app X" = a link tapped inside app X)`);

  // countries on the rise: word of mouth tends to start in one language
  const country = async (a: number, b: number) => new Map((await umami<{ x: string; y: number }[]>('metrics', { startAt: a, endAt: b, type: 'country', limit: 60 })).map((r) => [r.x, r.y]));
  const cn = await country(now - days * DAY, now), cp = await country(now - 2 * days * DAY, now - days * DAY);
  const rises = [...cn].map(([k, n]) => [k, n, cp.get(k) ?? 0] as const).filter(([, n, p]) => n - p >= 5).sort((x, y) => (y[1] - y[2]) - (x[1] - x[2])).slice(0, 8);
  console.log(`\nCOUNTRIES ON THE RISE (all visitors, last ${days} days vs the ${days} before)\n  ${rises.map(([k, n, p]) => `${k} ${p}→${n}`).join(' · ') || '(none)'}`);
}

// ---- Search Console ---------------------------------------------------------------------------

const GSC = 'https://search.google.com/search-console/performance/search-analytics?resource_id=sc-domain%3Adeadboard.org';
async function gscTab(): Promise<Tab> {
  let t = (await tabs())?.find((x) => x.type === 'page' && x.url.startsWith('https://search.google.com/search-console'));
  if (!t) {
    await fetch(`http://127.0.0.1:${PORT}/json/new?${GSC}`, { method: 'PUT' });
    await new Promise((r) => setTimeout(r, 3000));
    t = (await tabs())?.find((x) => x.type === 'page' && x.url.startsWith('https://search.google.com/search-console'));
  }
  if (!t) throw new Error('could not open Search Console in the Chrome window');
  return t;
}
/** Loads a report view and returns its table, waiting until the page has settled. */
async function gscTable(tab: Tab, params: string): Promise<[string, number, number][]> {
  const url = `${GSC}&${params}`;
  // mark the old page: the new one is read only once the mark is gone
  await evaluate(tab, `window.__deadboardOld = true; location.href = ${JSON.stringify(url)}`).catch(() => undefined);
  let last = '';
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    const text = await evaluate<string>(tab, `(() => { const t = document.body.innerText; return !window.__deadboardOld && (t.includes('Rows per page') || /\\nImpressions\\nNo dat/.test(t)) ? t : ''; })()`).catch(() => '');
    if (/accounts\.google\.com|Sign in/.test(text.slice(0, 300))) throw new Error('log in to Google (Search Console) in the Chrome window, then run again');
    if (text && text === last) return gscRows(text);
    last = text;
  }
  throw new Error('Search Console did not load (or its page changed)');
}
const ymd = (d: string) => d.replaceAll('-', '');

async function gscReport(): Promise<void> {
  const tab = await gscTab();
  // Search Console lags about 2 days; tables show 10 rows, so read the 30 days in 10-day windows
  const end = Date.parse(iso(Date.now())) - 2 * DAY;
  const daily = new Map<string, { all: number; other: number }>();
  for (let w = 2; w >= 0; w--) {
    const a = iso(end - (w * 10 + 9) * DAY), b = iso(end - w * 10 * DAY);
    const win = `start_date=${ymd(a)}&end_date=${ymd(b)}&breakdown=date`;
    for (const [label, n] of await gscTable(tab, win)) { const d = gscDay(label); if (d) daily.set(d, { all: n, other: 0 }); }
    for (const [label, n] of await gscTable(tab, `${win}&query=-dead`)) { const d = gscDay(label); if (d && daily.has(d)) daily.get(d)!.other = n; }
  }
  const days = [...daily].sort((x, y) => x[0].localeCompare(y[0])).map(([day, v]) => ({ day, clicks: v.all - v.other, other: v.other }));
  console.log(`\nGOOGLE SEARCH CLICKS PER DAY (Search Console; "name" = searches containing "dead": deadboard, dead board, deadbord …)`);
  for (const d of days) console.log(`${d.day}  name ${pad(d.clicks, 4)}  ${'#'.repeat(Math.round(d.clicks / 3))}${d.other ? `   other ${d.other}` : ''}`);
  const other = days.reduce((s, d) => s + d.other, 0), name = days.reduce((s, d) => s + d.clicks, 0);
  console.log(`total: name ${name}, other searches ${other} (other = Google finding DEADBOARD for what people need, not its name)`);

  const jumps = spikes(days).slice(-3);
  if (!jumps.length) { console.log('\nno jumps in name searches: no new mention big enough to see'); return; }
  console.log('\nJUMPS IN NAME SEARCHES: people heard of DEADBOARD somewhere that day. Countries that rose:');
  for (const j of jumps) {
    const day = await gscTable(tab, `start_date=${ymd(j.day)}&end_date=${ymd(j.day)}&breakdown=country`);
    const base = new Map((await gscTable(tab, `start_date=${ymd(iso(Date.parse(j.day) - 7 * DAY))}&end_date=${ymd(iso(Date.parse(j.day) - DAY))}&breakdown=country`)).map(([c, n]) => [c, n / 7]));
    const rose = day.map(([c, n]) => [c, n, base.get(c) ?? 0] as const).sort((x, y) => (y[1] - y[2]) - (x[1] - x[2])).slice(0, 4);
    console.log(`  ${j.day}: ${j.clicks} (usually ${j.usual}) · ${rose.map(([c, n, b]) => `${c} ${n} (usually ${b.toFixed(0)})`).join(', ')}`);
  }
  console.log('  → search that day\'s date with the country\'s language (Telegram via tgstat, YouTube, forums) to find the post.');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const d = process.argv.indexOf('--days');
  const days = (d >= 0 && Number(process.argv[d + 1])) || 7;
  await umamiReport(days);
  if (!process.argv.includes('--no-gsc')) {
    try { await gscReport(); } catch (e) { console.log(`\nSearch Console: ${(e as Error).message}`); }
  }
  console.log('\nTag your own links so they show by name: deadboard.org/go/<name> (src/golinks.ts), e.g. /go/telegram, /go/reddit?c=r-electronics.');
  process.exit(0);
}
