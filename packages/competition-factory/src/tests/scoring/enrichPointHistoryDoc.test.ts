import { enrichPointHistory } from '@Scoring/statistics/standalone';
import { expect, it } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';

const SOURCE = path.join(__dirname, '..', '..', 'scoring', 'statistics', 'standalone.ts');

it('enrichPointHistory documents only the parameter it takes', () => {
  expect(enrichPointHistory.length).toBe(1);
  const source = fs.readFileSync(SOURCE, 'utf8');
  const declaration = source.indexOf('export function enrichPointHistory(');
  const docStart = source.lastIndexOf('/**', declaration);
  const doc = source.slice(docStart, declaration);
  const params = [...doc.matchAll(/@param\s+(\w+)/g)].map(([, name]) => name);
  expect(params).toEqual(['rawPoints']);
  // the example calls it as it is declared
  expect(doc).toContain('enrichPointHistory(rawPointsFromLogger)');
});
