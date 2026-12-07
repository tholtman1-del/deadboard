// The lesson before a hardware hacking board and the debrief after its answer, as HTML. Text
// from the lessons is ours or quotes the OWASP ISTG (CC BY-SA 4.0); all of it is escaped.
import { t } from '../i18n';
import { ISTG_SOURCE } from '../lessons/hack-track';
import type { HackLesson } from '../lessons/istg';

type Esc = (s: string) => string;

/** The guide's credit, as CC BY-SA 4.0 asks: title, authors, licence, link, what was changed. */
export function istgCredit(esc: Esc, source = ISTG_SOURCE.url): string {
  return t('Quoted from {doc} by {authors}, licensed {licence}. Markdown links and emphasis removed; nothing else changed. These quotes stay under {licence}.', {
    doc: `<a href="${esc(source)}" target="_blank" rel="noopener">OWASP ISTG v1.0.1</a>`,
    authors: esc(ISTG_SOURCE.authors),
    licence: `<a href="${esc(ISTG_SOURCE.licenceUrl)}" target="_blank" rel="noopener">${esc(ISTG_SOURCE.licence)}</a>`,
  });
}

const casesHtml = (l: HackLesson, esc: Esc) => `
  <div class="hack-cases">
    ${l.cases.map((c) => `<div class="hack-case">${c.url ? `<a class="mono" href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.id)}</a>` : `<span class="mono">${esc(c.id)}</span>`} <span>${esc(c.title)}</span></div>`).join('')}
    <div class="hack-access muted">${t('Required access: physical {pa}, authorization {aa}', { pa: esc(l.access.physical), aa: esc(l.access.auth) })}</div>
  </div>`;

export function hackBriefHtml(l: HackLesson, esc: Esc, phone: boolean): string {
  const goals = `<div class="lesson-goals"><b>${t('After this lesson you can')}</b><ul>${l.objectives.map((o) => `<li>${esc(t(o))}</li>`).join('')}</ul></div>`;
  const rules = `
    <ul class="lesson-points">${l.points.map((p) => `<li>${esc(t(p))}</li>`).join('')}</ul>
    ${l.numbers.length ? `<dl class="lesson-nums">${l.numbers.map((n) => `<div><dt>${esc(t(n.label))}</dt><dd class="mono">${esc(t(n.value))}</dd></div>`).join('')}</dl>` : ''}`;
  const task = `<div class="lesson-task"><b>${t('On this board')}</b><span>${esc(t(l.task))}</span></div>`;
  return `
    <div class="lesson">
      ${casesHtml(l, esc)}
      ${goals}
      ${phone ? `${task}<details class="lesson-orig"><summary>${t('The rules')} (${l.points.length})</summary>${rules}</details>` : `${rules}${task}`}
      <p class="muted hack-ethics">${t('Only test devices you own or have written permission to test.')}</p>
      <details class="lesson-orig">
        <summary>${t('Read the original text (English)')}</summary>
        ${l.original.map((p) => `<p>${esc(p)}</p>`).join('')}
        <p class="muted">${istgCredit(esc, l.quoteSource)}</p>
      </details>
    </div>`;
}

export interface HackResult {
  /** The flag the answer unlocked. */
  flag: string;
  /** The lesson's own rule failed (e.g. the RX pin saw 5 V). */
  problem?: string;
}

export function hackDebriefHtml(l: HackLesson, r: HackResult, esc: Esc, quiz: Record<string, 'known' | 'again'> = {}): string {
  const passed = !r.problem;
  const known = l.questions.filter((_, i) => quiz[hackQuizKey(l.scenario, i)] === 'known').length;
  return `
    <div class="inspection">
      <div class="ins-verdict ${passed ? 'ok' : 'bad'}">
        <b>${passed ? t('Passed') : t('Not passed')}</b>
        <span>${passed ? t('Flag: {flag}', { flag: `<span class="mono">${esc(r.flag)}</span>` }) : esc(r.problem!)}</span>
      </div>
      ${casesHtml(l, esc)}
      ${l.cwe.length ? `<div class="hack-cwe"><div class="sub">${t('The weakness')}</div><ul>${l.cwe.map((c) => `<li><a href="https://cwe.mitre.org/data/definitions/${esc(c.id.replace('CWE-', ''))}.html" target="_blank" rel="noopener" class="mono">${esc(c.id)}</a> ${esc(c.name)}</li>`).join('')}</ul></div>` : ''}
      ${l.emb3d?.length ? `<div class="hack-cwe"><div class="sub">MITRE EMB3D</div><ul>${l.emb3d.map(({ id, summary }) => `<li><a href="https://emb3d.mitre.org/threats/${esc(id)}.html" target="_blank" rel="noopener" class="mono">${esc(id)}</a> ${esc(t(summary))}</li>`).join('')}</ul></div>` : ''}
      <div class="lesson-task"><b>${t('How the designer closes it')}</b><span>${esc(t(l.fix))}</span></div>
      <details class="lesson-orig">
        <summary>${t('Remediation, in the guide\'s words (English)')}</summary>
        <p>${esc(l.remediation)}</p>
        <p class="muted">${istgCredit(esc, l.remediationSource ?? l.quoteSource)}</p>
      </details>
      <div class="ins-qs">
        <div class="card-title">${t('Check yourself')} <span class="muted">${t('Answer in your head, then open the answer.')}</span> <span class="mono muted ins-qcount">${t('{n} of {total} known', { n: known, total: l.questions.length })}</span></div>
        ${l.questions.map((q, i) => {
          const key = hackQuizKey(l.scenario, i), mark = quiz[key];
          return `
          <details class="ins-q${mark ? ` ${mark}` : ''}">
            <summary>${esc(t(q.q))}</summary>
            <p>${esc(t(q.a))} <span class="muted">${t('self-check (ours)')}</span></p>
            <div class="ins-qact" role="group" aria-label="${t('Did you know it?')}">
              <button class="btn sm${mark === 'known' ? ' primary' : ''}" data-quiz="${esc(key)}" data-quiz-v="known" aria-pressed="${mark === 'known'}">${t('I knew it')}</button>
              <button class="btn sm ghost${mark === 'again' ? ' active' : ''}" data-quiz="${esc(key)}" data-quiz-v="again" aria-pressed="${mark === 'again'}">${t('Not yet')}</button>
            </div>
          </details>`;
        }).join('')}
      </div>
    </div>`;
}

/** Key of a self-check answer (kept with the soldering course's, on this device only). */
export const hackQuizKey = (scenario: string, i: number) => `${scenario}|hack|${i}`;
