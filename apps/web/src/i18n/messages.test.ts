import { expect, it } from 'vitest';
import en from '../../messages/en.json';
import ml from '../../messages/ml.json';

function entries(messages: Record<string, Record<string, string>>) {
  return Object.entries(messages)
    .flatMap(([namespace, values]) =>
      Object.entries(values).map(
        ([key, text]) =>
          `${namespace}.${key} ${(text.match(/\{\w+\}/g) ?? []).sort()}`,
      ),
    )
    .sort();
}

it('has the same keys and placeholders in English and Malayalam', () => {
  expect(entries(ml)).toEqual(entries(en));
});
