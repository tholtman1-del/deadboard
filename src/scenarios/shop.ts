import { dailyKey } from './daily';
import { tk } from '../i18n';

// Shop jobs reuse the original scenarios, checks and saved wins. The library stays unrestricted.
export const tickets: Record<string, string> = {
  'builtin-first-light': tk("My flashlight stays dark when I press the button."),
  'builtin-tut-cold-joint': tk("The green light is out. The copper looks fine to me."),
  'builtin-tut-solder-bridge': tk("The red light is off but the battery is draining."),
  'builtin-tut-polarity': tk("I just fitted this LED. Why is it still dark?"),
  'builtin-tut-resistor': tk("The blue light is barely visible on USB power."),
  'builtin-tut-divider': tk("Our tester needs 2.50 V at TP1. Can you check it?"),
  'builtin-transistor-switch': tk("My bike tail light barely glows when I press the switch."),
  'builtin-bridge-troll': tk("We soldered this in a hurry. Neither indicator works."),
  'builtin-backwards-day': tk("Our USB status board has two lights. Both are out."),
  'builtin-smoke-test': tk("The fuse blew and we lost the 5 V supply."),
  'builtin-ghost-short': tk("It came back from the field with a blown fuse and a missing part."),
  'builtin-sagging-rail': tk("The reference voltage collapses under load."),
  'demo-mnt-reform2-mb30': tk("My laptop powers up but never starts."),
};
export const jobs = Object.keys(tickets);
export const ranks = [tk('Apprentice'), tk('Technician'), tk('Senior technician'), tk('Shop owner'), tk('Master technician')];
export function career(solved: ReadonlySet<string>) {
  const count = jobs.filter(id => solved.has(id)).length;
  const tier = Math.min(Math.floor(count / 3), ranks.length - 1);
  return { count, rank: ranks[tier], available: jobs.slice(0, 3 * (tier + 1)).filter(id => !solved.has(id)) };
}

export interface Repair { id: string; date: string; probes: number; hints: number; moves: number; daily?: string }
const store = 'deadboard_repairs_v1';
export function readRepairs(): Repair[] {
  try {
    const rows = JSON.parse(localStorage.getItem(store) || '[]');
    return rows.filter((r: Repair) => r && typeof r.id === 'string' && validDay(r.date) &&
      (!r.daily || validDay(r.daily)) && [r.probes, r.moves, r.hints].every(n => Number.isSafeInteger(n) && n >= 0));
  } catch { return []; }
}
export function saveRepair(rows: Repair[], r: Repair) {
  rows.unshift(r);
  try { localStorage.setItem(store, JSON.stringify(rows)); } catch { /* session only */ }
}
export function validDay(key: string) {
  const ms = Date.parse(key);
  return /^\d{4}-\d{2}-\d{2}$/.test(key) && Number.isFinite(ms) && dailyKey(new Date(ms)) === key;
}
const day = 86_400_000;
export function calendar(rows: Repair[], today: string) {
  const wins = new Set(rows.filter(r => r.daily === r.date).map(r => r.date));
  const ago = (n: number) => dailyKey(new Date(Date.parse(today) - n * day));
  const offset = wins.has(today) ? 0 : 1;
  let streak = 0;
  while (wins.has(ago(streak + offset))) streak++;
  return { streak, days: Array.from({ length: 14 }, (_, i) => ({ date: ago(13 - i), done: wins.has(ago(13 - i)) })) };
}
const themes = [
  { title: tk('Solder and rework'), ids: ['builtin-tut-cold-joint', 'builtin-tut-solder-bridge', 'builtin-tut-resistor'] },
  { title: tk('Power faults'), ids: ['builtin-tut-divider', 'builtin-smoke-test', 'builtin-sagging-rail'] },
  { title: tk('Dark LEDs'), ids: ['builtin-first-light', 'builtin-tut-polarity', 'builtin-bridge-troll'] },
];
export function weekly(rows: Repair[], today: string) {
  const week = Math.floor((Date.parse(today) / day + 3) / 7);
  const start = dailyKey(new Date((week * 7 - 3) * day));
  const theme = themes[((week % themes.length) + themes.length) % themes.length];
  const done = new Set(rows.filter(r => r.date >= start && r.date <= today).map(r => r.id));
  return { ...theme, remaining: theme.ids.filter(id => !done.has(id)) };
}
