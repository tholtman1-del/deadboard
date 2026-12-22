import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import './home.css';
import { initI18n, lang, t } from '../i18n';

import { translatePage } from './translate';

void initI18n().then(() => {
  translatePage();
  const link = document.querySelector<HTMLAnchorElement>('.practice-grid a')!;
  const url = new URL(link.href);
  url.searchParams.set('lang', lang());
  link.href = url.href;
});
for (const answer of document.querySelectorAll<HTMLButtonElement>('[data-answer]')) {
  answer.onclick = () => {
    const correct = answer.dataset.answer === '1';
    const result = document.querySelector<HTMLElement>('[role=status]')!;
    result.textContent = correct ? t('Correct!') : t('Try again');
    (result.nextElementSibling as HTMLElement).hidden = !correct;
  };
}
