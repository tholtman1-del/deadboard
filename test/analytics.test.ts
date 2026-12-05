// Website analytics: only the public site with a real id is tracked; active-time milestones fire once each.
import { GO_LINKS, goPage, homeMeta } from '../src/golinks';
import { gscDay, gscRows, sourceGroup, spikes, tagGroup } from '../src/sources';
import { analyticsEnabled, arrival, milestonesCrossed, MILESTONES, scrollBucket, secondsBucket, SITE_HOST, trackEvent } from '../src/analytics';

function assert(c: unknown, m: string): asserts c { if (!c) throw new Error(m); }

const id = '94db1cb1-74f4-4a40-ad6c-962362670409';
assert(analyticsEnabled(id, SITE_HOST), 'public site with an id: tracked');
assert(!analyticsEnabled('', SITE_HOST), 'no id (forks, unset variable): not tracked');
assert(!analyticsEnabled('nonsense', SITE_HOST), 'malformed id: not tracked');
for (const host of ['localhost', '127.0.0.1', '', 'tholtman1-del.github.io', 'someone-else.github.io', 'deadboard.local']) {
  assert(!analyticsEnabled(id, host), `${host || 'app (file:// / custom scheme)'}: not tracked`);
}

assert(milestonesCrossed(0, 59).length === 0, 'under a minute: nothing');
assert(JSON.stringify(milestonesCrossed(45, 60)) === '[1]', 'reaching 60 s fires 1 min');
assert(milestonesCrossed(60, 75).length === 0, 'a milestone fires only once');
assert(JSON.stringify(milestonesCrossed(30, 950)) === '[1,5,15]', 'a long jump fires every passed milestone');
// summing 15 s ticks over 5 hours fires every milestone exactly once
const fired: number[] = [];
for (let s = 0; s < 5 * 3600; s += 15) fired.push(...milestonesCrossed(s, s + 15));
assert(JSON.stringify(fired) === JSON.stringify(MILESTONES), `all milestones once: ${fired}`);

// leave events: time and scroll depth only as ranges
assert(['0', 4.9, 5, 14.9, 15, 29, 30, 59.9, 60, 3600].map((x) => secondsBucket(+x)).join() === '<5s,<5s,5-15s,5-15s,15-30s,15-30s,30-60s,30-60s,60s+,60s+', 'seconds ranges');
assert([0, 0.1, 0.25, 0.5, 0.74, 0.75, 0.99, 1, 1.4, -1].map(scrollBucket).join() === '0%,0%,25%,50%,50%,75%,75%,100%,100%,0%', 'scroll quarters');

// "arrived": only for visits Umami calls direct; how it was opened and whether this device played before
const chrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const insta = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 357.0.0';
const wv = 'Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36';
const base = { referrer: '', search: '', navType: 'navigate', standalone: false, ua: chrome, firstDay: null as string | null, today: '2026-12-05' };
const arr = (o: Partial<typeof base>) => JSON.stringify(arrival({ ...base, ...o }));
assert(arr({}) === '{"how":"browser","before":"no"}', `direct, new: ${arr({})}`);
assert(arr({ referrer: 'https://www.google.com/' }) === 'null', 'a referring site: Umami has it');
assert(arr({ referrer: 'https://deadboard.org/' }) === 'null', 'a link inside the site: not an arrival');
assert(arr({ search: '?utm_source=chatgpt.com' }) === 'null', 'a utm tag: Umami has it');
assert(arr({ navType: 'reload' }) === 'null' && arr({ navType: 'back_forward' }) === 'null', 'reload / back: not an arrival');
assert(arr({ search: '?board=builtin-first-light' }) !== 'null', 'other query parameters still count');
assert(arr({ ua: insta }) === '{"how":"in-app Instagram","before":"no"}', `Instagram: ${arr({ ua: insta })}`);
assert(arr({ ua: wv }) === '{"how":"in-app Android","before":"no"}', `Android WebView: ${arr({ ua: wv })}`);
assert(arr({ standalone: true, ua: insta }) === '{"how":"home screen","before":"no"}', 'home screen wins');
assert(arr({ firstDay: '2026-12-05' }) === '{"how":"browser","before":"today"}', 'played earlier today');
assert(arr({ firstDay: '2026-11-30' }) === '{"how":"browser","before":"earlier day"}', 'played on an earlier day');
assert(arr({ firstDay: 'garbage' }) === '{"how":"browser","before":"no"}', 'a broken stored date: never played');

// short tagged links (/go/<name>) and the sources report
const fsName = 'node:fs';
const { readFileSync } = (await import(/* @vite-ignore */ fsName)) as { readFileSync(p: string, enc: 'utf8'): string };
const meta = homeMeta(readFileSync('index.html', 'utf8'));
assert(meta.title.includes('DEADBOARD') && meta.image.startsWith('https://deadboard.org/'), 'go pages copy the homepage preview');
assert(new Set(GO_LINKS).size === GO_LINKS.length && GO_LINKS.every((n) => /^[a-z0-9-]+$/.test(n)), 'go link names: unique, url-safe');
const tg = goPage('telegram', meta);
assert(tg.includes('url=/?utm_source=telegram&utm_medium=golink') && tg.includes("location.replace('/?utm_source=telegram&utm_medium=golink'"), 'go page forwards with the tag');
assert(tg.includes('<meta name="robots" content="noindex" />') && tg.includes('og:image'), 'go page: not indexed, has a preview');
assert(tg.includes("/^[\\w-]{1,40}$/.test(c)"), 'campaign: only short word characters reach the address');
let threw = false; try { goPage('bad"name', meta); } catch { threw = true; }
assert(threw, 'a go link name is checked');
assert(sourceGroup('google.com') === 'Google (mostly name searches)' && sourceGroup('com.google.android.googlequicksearchbox') === 'Google (mostly name searches)', 'google');
assert(sourceGroup('com.reddit.frontpage') === 'Reddit' && sourceGroup('away.vk.ru') === 'Russian sites' && sourceGroup('org.telegram.messenger') === 'Telegram', 'app referrers');
assert(sourceGroup('tholtman1-del.github.io') === 'Old address (github.io)' && sourceGroup('github.com') === 'GitHub', 'old address before github');
assert(sourceGroup('some-new-blog.example') === 'some-new-blog.example', 'an unknown source keeps its name');
assert(tagGroup('telegram') === 'go/telegram' && tagGroup('player-share') === 'Shared by players' && tagGroup('chatgpt.com') === 'AI chats' && tagGroup('zzz') === 'tag: zzz', 'tags');
assert(gscDay('3 Dec 2026') === '2026-12-03' && gscDay('Dec 3, 2026') === '2026-12-03' && gscDay('Total') === null, 'Search Console dates');
const rows = gscRows('Top\nDay\n\t\nClicks\n\t\nImpressions\n\n3 Dec 2026\t34\t66\n2 Dec 2026\t1,032\t1,101\nRows per page\n5');
assert(JSON.stringify(rows) === '[["3 Dec 2026",34,66],["2 Dec 2026",1032,1101]]', `Search Console rows: ${JSON.stringify(rows)}`);
const flat = Array.from({ length: 10 }, (_, i) => ({ day: `d${i}`, clicks: 25 }));
assert(spikes(flat).length === 0, 'no jump on a flat line');
assert(JSON.stringify(spikes([...flat, { day: 'x', clicks: 60 }])) === '[{"day":"x","clicks":60,"usual":25}]', 'a jump is found');
assert(spikes([...flat, { day: 'y', clicks: 34 }]).length === 0, 'small wobbles are not jumps');

// bench events: no-ops without the Umami script (apps, dev)
const g = globalThis as { window?: unknown };
const hadWindow = 'window' in g, oldWindow = g.window;
g.window = {};
trackEvent('board fixed', { board: 'x' }); // no umami: must not throw
const sent: unknown[] = [];
g.window = { umami: { track: (a: unknown, b?: unknown) => sent.push(typeof a === 'function' ? a({ website: 'w', url: '/app.html' }) : [a, b]) } };
trackEvent('board fixed', { board: 'builtin-first-light' });
if (hadWindow) g.window = oldWindow; else delete g.window;
assert(JSON.stringify(sent[0]) === '["board fixed",{"board":"builtin-first-light"}]', `event sent: ${JSON.stringify(sent[0])}`);
assert(sent.length === 1, `one call: ${JSON.stringify(sent)}`);

console.log('analytics: ok');
