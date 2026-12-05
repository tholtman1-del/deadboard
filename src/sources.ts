// Pure helpers of the sources report (scripts/sources.ts): grouping referrers and tags into sources,
// finding jumps in searches for the name, reading Search Console's table text. No Node, no network.
import { GO_LINKS } from './golinks';

/** A referrer domain as a source group; an unknown domain stays itself, so a new source shows by name. */
export function sourceGroup(referrer: string): string {
  const r = referrer.toLowerCase();
  const rules: [RegExp, string][] = [
    [/(^|\.)google\.|googlequicksearchbox/, 'Google (mostly name searches)'],
    [/bing\.com|yandex\.|^ya\.ru|duckduckgo|search\.brave|yahoo\.|ecosia|baidu|naver|qwant|startpage/, 'Other search'],
    [/chatgpt|openai|perplexity|claude\.ai|gemini\.google|copilot|deepseek|you\.com|phind/, 'AI chats'],
    [/reddit/, 'Reddit'],
    [/tholtman1-del\.github\.io/, 'Old address (github.io)'],
    [/github\.com/, 'GitHub'],
    [/telegram|^t\.me$/, 'Telegram'],
    [/youtube|youtu\.be/, 'YouTube'],
    [/(^|\.)vk\.|vk\.com|ok\.ru|habr|pikabu|dzen|ai4coding|neuralfeed/, 'Russian sites'],
    [/instagram|facebook|threads|fb\.com/, 'Instagram / Facebook'],
    [/^t\.co$|(^|\.)x\.com|twitter/, 'X'],
    [/discord/, 'Discord'],
    [/mod\.io/, 'mod.io'],
    [/ycombinator/, 'Hacker News'],
  ];
  for (const [re, g] of rules) if (re.test(r)) return g;
  return r;
}

/** A utm_source as a source group. */
export function tagGroup(source: string): string {
  if (source === 'player-share') return 'Shared by players';
  if ((GO_LINKS as readonly string[]).includes(source)) return `go/${source}`;
  if (/chatgpt|openai|perplexity|claude|gemini|copilot/.test(source)) return 'AI chats';
  return `tag: ${source}`;
}

/** Days whose clicks jumped: at least 1.6× and +10 over the median of the 7 days before. */
export function spikes(days: { day: string; clicks: number }[]): { day: string; clicks: number; usual: number }[] {
  const out: { day: string; clicks: number; usual: number }[] = [];
  for (let i = 7; i < days.length; i++) {
    const prev = days.slice(i - 7, i).map((d) => d.clicks).sort((a, b) => a - b);
    const usual = prev[3];
    if (days[i].clicks >= Math.max(usual * 1.6, usual + 10)) out.push({ ...days[i], usual });
  }
  return out;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** "3 Dec 2026" or "Dec 3, 2026" → 2026-12-03 (Search Console's date column), else null. */
export function gscDay(s: string): string | null {
  const m = s.match(/^(\d{1,2}) (\w{3})\w* (\d{4})$/) ?? s.match(/^(\w{3})\w* (\d{1,2}), (\d{4})$/);
  if (!m) return null;
  const [d, mon] = /^\d/.test(m[1]) ? [m[1], m[2]] : [m[2], m[1]];
  const mi = MONTHS.indexOf(mon.toLowerCase());
  return mi < 0 ? null : new Date(Date.UTC(+m[3], mi, +d)).toISOString().slice(0, 10);
}

/** The rows of the table under the Search Console chart: [label, clicks, impressions]. */
export function gscRows(text: string): [string, number, number][] {
  const end = text.lastIndexOf('Rows per page');
  const start = text.lastIndexOf('Impressions\n', end);
  if (start < 0 || end < 0) return [];
  const num = (x: string) => Number(x.replace(/[,\s]/g, ''));
  return text.slice(start, end).split('\n')
    .map((l) => l.split('\t').map((x) => x.trim()))
    .filter((c) => c.length === 3 && c[0] && /^[\d,]+$/.test(c[1]) && /^[\d,]+$/.test(c[2]))
    .map((c) => [c[0], num(c[1]), num(c[2])]);
}
