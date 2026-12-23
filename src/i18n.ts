import { es } from './i18n.es';

/**
 * The game's languages. The key of each sentence is the English sentence itself, so the code reads on its own
 * and anything untranslated comes out in English. To add another language, just add another dictionary.
 */
const dictionaries: Record<string, Record<string, string>> = { en: {}, es };

/** The first of the browser's languages that we have; if none, English. */
export function pick(wanted: readonly string[]) {
  return wanted.map((l) => l.toLowerCase().split('-')[0]).find((l) => l in dictionaries) ?? 'en';
}

const asked = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('lang'); // ?lang=es to force it
export const lang = typeof location === 'undefined' ? 'en' : pick([...(asked ? [asked] : []), ...navigator.languages]);

/** `t('Caught in {s} s', { s: 12 })` */
export function t(text: string, values: Record<string, string | number> = {}) {
  return (dictionaries[lang][text] ?? text).replace(/\{(\w+)\}/g, (all, k: string) => String(values[k] ?? all));
}

/** Translates what is written in the HTML: content, `title` and `aria-label` of anything marked with `data-i18n`. */
if (typeof document !== 'undefined') {
  document.documentElement.lang = lang;
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n]')) {
    if (el.innerHTML.trim()) el.innerHTML = t(el.innerHTML.trim());
    for (const name of ['title', 'aria-label']) { const v = el.getAttribute(name); if (v) el.setAttribute(name, t(v)); }
  }
  document.documentElement.classList.add('translated');
}
