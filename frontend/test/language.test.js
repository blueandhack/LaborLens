import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { english, initialLanguage, languages, loadTranslation, storageKey } from '../src/i18n/language.js';
import { NAV_GROUPS } from '../src/utils/navigation.js';
import { programs } from '../src/utils/programs.js';
import { formatCaseDate, presentCase } from '../src/utils/casePresentation.js';
import { caseSortOptions } from '../src/utils/sorting.js';
import { getCaseSEO, getPageSEO } from '../src/utils/seo.js';

test('prerender and new visitors use English regardless of browser preferences', t => {
  assert.equal(initialLanguage(), 'en');
  let saved;
  t.after(() => { delete globalThis.window; });
  globalThis.window = {
    navigator: { languages: ['ko-KR', 'th-TH', 'vi-VN', 'hi-IN', 'es', 'zh-CN'] },
    localStorage: { getItem(key) { assert.equal(key, storageKey); return saved; } },
  };
  assert.equal(initialLanguage(), 'en');
  for (saved of Object.keys(languages)) assert.equal(initialLanguage(), saved);
  saved = 'constructor';
  assert.equal(initialLanguage(), 'en');
  Object.defineProperty(window, 'localStorage', { get() { throw Error('Storage disabled'); } });
  assert.equal(initialLanguage(), 'en');
});

test('catalogs cover navigation and program copy and preserve every slot', () => {
  const read = name => JSON.parse(readFileSync(new URL('../src/i18n/' + name + '.json', import.meta.url)));
  const keys = Object.keys(read('es')).sort();
  const slots = text => (text.match(/\{\d+\}/g) || []).sort();
  for (const lang of Object.keys(languages).filter(code => code !== 'en')) {
    const messages = read(lang);
    assert.deepEqual(Object.keys(messages).sort(), keys);
    for (const [key, message] of Object.entries(messages)) {
      assert.ok(message.trim(), key);
      assert.deepEqual(slots(message), slots(key), key);
    }
    for (const group of NAV_GROUPS) {
      for (const item of group.items) assert.ok(messages[item.description], item.description);
    }
    for (const program of Object.values(programs)) {
      for (const field of ['title', 'description', 'subtitle', 'dateLabel', 'wageLabel', 'yearLabel']) {
        assert.ok(messages[program[field]], program[field]);
      }
    }
  }
});

test('translated messages can reorder text and React links without interpreting user input', async () => {
  const t = await loadTranslation('zh-CN');
  const link = createElement('a', { href: '/employers' }, 'A & B');
  const html = renderToStaticMarkup(t('Search {0} cases for {1}', '<PWD>', link));
  assert.equal(html, '查询<a href="/employers">A &amp; B</a>的 &lt;PWD&gt; 案件');
  const hi = await loadTranslation('hi');
  assert.equal(renderToStaticMarkup(hi('Search {0} cases for {1}', 'PWD', link)),
    '<a href="/employers">A &amp; B</a> के PWD केस खोजें');
  const ko = await loadTranslation('ko-KR');
  assert.equal(renderToStaticMarkup(ko('Search {0} cases for {1}', 'PWD', link)),
    '<a href="/employers">A &amp; B</a>의 PWD 사건 검색');
  assert.equal(t('Untranslated {0}', '$& {1}'), 'Untranslated $& {1}');
  assert.equal(await loadTranslation('unknown'), english);
});

test('localized presentation keeps record values, query parameters and English metadata stable', async () => {
  const record = {
    _id: 'abc', CASE_NUMBER: 'P-100', EMPLOYER_LEGAL_BUSINESS_NAME: 'Search', JOB_TITLE: 'Other',
    CASE_STATUS: 'Certified', PWD_UNIT_OF_PAY: 'Hour', PWD_WAGE_RATE: 55,
  };
  const seo = getCaseSEO(record, 'pwd');
  const hourly = { es: 'Hora', 'zh-CN': '小时', hi: 'घंटा', 'ko-KR': '시간', vi: 'giờ', th: 'ชั่วโมง' };
  assert.deepEqual(Object.keys(hourly).sort(), Object.keys(languages).filter(code => code !== 'en').sort());
  for (const [lang, unit] of Object.entries(hourly)) {
    const t = await loadTranslation(lang);
    const item = presentCase(record, 'pwd', t);
    assert.equal(item.employer, 'Search');
    assert.equal(item.title, 'Other');
    assert.equal(item.statusClass, 'certified');
    assert.equal(item.wage, `$55 / ${unit}`);
    const date = formatCaseDate('2026-01-01', t);
    assert.notEqual(date, formatCaseDate('2026-01-01'));
    assert.match(date, /2026/);
    const options = caseSortOptions('h1b', t);
    assert.deepEqual(options.map(o => o.value), caseSortOptions('h1b').map(o => o.value));
    assert.notEqual(options[0].label, caseSortOptions('h1b')[0].label);
    assert.deepEqual(getCaseSEO(record, 'pwd'), seo);
    assert.equal(getPageSEO('/').structuredData['@graph'][1].inLanguage, 'en');
  }
});
