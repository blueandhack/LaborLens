import test from 'node:test';
import assert from 'node:assert/strict';
import { textMatcher } from '../src/utils/textSearch.js';

test('finds program identifiers and terms across titles and descriptions in any order', () => {
  assert.ok(textMatcher(' odds  H1B ')('H-1B lottery', 'Selection odds'));
  assert.ok(textMatcher('I-140')('I140'));
  assert.equal(textMatcher('wage amounts')('Wage levels'), false);
  assert.ok(textMatcher(' ')('Any page'));
});

test('matches raw columns, formatted values and translated labels', () => {
  assert.ok(textMatcher('soc code')('PWD_SOC_CODE'));
  assert.ok(textMatcher('120000')('$120,000'));
  assert.ok(textMatcher('工资')('现行工资'));
  assert.ok(textMatcher('salario')('Salario'));
  assert.equal(textMatcher('स्थिति')('वेतन'), false);
});
