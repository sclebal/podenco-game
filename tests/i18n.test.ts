import { expect, it } from 'vitest';
import { pick, t } from '../src/i18n';
import { es } from '../src/i18n.es';

const sources = import.meta.glob<string>(['../src/**/*.ts', '../listen/*.ts', '!../src/i18n*.ts'], { query: '?raw', import: 'default', eager: true });
const code = Object.values(sources).join('\n');
const html = Object.values(import.meta.glob<string>('../*.html', { query: '?raw', import: 'default', eager: true })).join('\n');
const used = new Set([...code.matchAll(/\bt\('([^']+)'/g)].map((m) => m[1]));
for (const [, tag, attrs, inner] of html.matchAll(/<(\w+) data-i18n([^>]*)>(.*?)<\/\1>/g)) {
  if (inner && inner !== 'II') used.add(inner);
  for (const [, v] of attrs.matchAll(/(?:title|aria-label)="([^"]+)"/g)) used.add(v);
  expect(tag).toBeTruthy();
}

it('every sentence in the game is in Spanish, and none is left over', () => {
  expect(used.size).toBeGreaterThan(150);
  expect([...used].filter((k) => !(k in es))).toEqual([]);
  expect(Object.keys(es).filter((k) => !used.has(k))).toEqual([]);
});
it('each translation keeps the same placeholders', () => {
  const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
  for (const [k, v] of Object.entries(es)) expect(holes(v), k).toEqual(holes(k));
});
it('picks the first browser language that we have and, if there is none, English', () => {
  expect(pick(['es-MX', 'en'])).toBe('es');
  expect(pick(['ca', 'es-ES', 'en'])).toBe('es');
  expect(pick(['en-GB', 'es'])).toBe('en');
  expect(pick(['de-DE', 'fr'])).toBe('en');
  expect(t('Test {n}/6', { n: 2 })).toBe('Test 2/6');
});
