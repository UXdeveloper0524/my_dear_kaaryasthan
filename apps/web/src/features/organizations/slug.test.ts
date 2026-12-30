import { expect, it } from 'vitest';
import { slugFromName } from './slug';

it.each([
  ['Acme Traders & Co.', 'acme-traders-co'],
  ['  Café Kochi  ', 'cafe-kochi'],
  ['കാര്യസ്ഥൻ', ''],
  [`${'a'.repeat(47)} b`, 'a'.repeat(47)],
])('turns %j into %j', (name, slug) => {
  expect(slugFromName(name)).toBe(slug);
});
