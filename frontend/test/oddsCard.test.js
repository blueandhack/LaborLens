import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chanceOf, forecastOdds, readOddsState, writeOddsState } from '../src/utils/lotteryForecast.js';
import { cardFileName, oddsCardModel, readShared, shareLink, shareText, sharedKey } from '../src/utils/oddsCard.js';
import { english, loadTranslation } from '../src/i18n/language.js';
import { getPageSEO } from '../src/utils/seo.js';

const data = JSON.parse(readFileSync(new URL('../../backend/data/h1b-lottery.json', import.meta.url)));
const forecast = data.forecast, preliminary = data.years['2027'].preliminary;
const result = forecastOdds(forecast, preliminary);
const central = result.scenarios.find(item => item.key === 'central');

test('a shared estimate carries only a wage level and degree', () => {
  assert.equal(sharedKey(2, true), '2-us');
  assert.equal(sharedKey(0, false), '1-other');
  assert.deepEqual(readShared('4-us'), { level: 4, advanced: true });
  assert.deepEqual(readShared('1-other'), { level: 1, advanced: false });
  for (const bad of ['', '5-us', '2-phd', '2-us&wage=1', null]) assert.equal(readShared(bad), null);
  const link = new URL(shareLink(3, false));
  assert.equal(link.origin + link.pathname, 'https://laborlens.fyi/h1b-lottery-odds');
  assert.deepEqual([...link.searchParams.keys()], ['shared']);
  assert.equal(cardFileName(3, false), 'laborlens-h1b-odds-level-iii-other.png');

  // The page keeps the shared key in the URL until the reader enters anything.
  const state = readOddsState(new URLSearchParams('shared=2-us'));
  assert.equal(state.shared, '2-us');
  assert.equal(writeOddsState(state).toString(), 'shared=2-us');
  assert.equal(readOddsState(new URLSearchParams('shared=9-us')).shared, '');
  assert.equal(getPageSEO('/h1b-lottery-odds', '?shared=2-us').robots, 'noindex, follow');
});

test('the card shows the chance, range and every level for the same degree', () => {
  const model = oddsCardModel({ forecast, result, central, level: 2, advanced: true }, english);
  assert.equal(model.kicker, `FY${forecast.fiscalYear} H-1B lottery · estimate`);
  assert.equal(model.chance, `${Math.round(chanceOf(central.odds, 2, true) * 100)}%`);
  assert.equal(model.profile, 'Level II offer · U.S. master’s or higher');
  assert.equal(model.context, '');
  assert.match(model.range, /^Likely range \d+(–\d+)?%$/);
  assert.deepEqual(model.bars.map(bar => bar.name), ['Level IV', 'Level III', 'Level II', 'Level I']);
  assert.deepEqual(model.bars.map(bar => bar.mine), [false, false, true, false]);
  for (let index = 1; index < 4; index++) assert.ok(model.bars[index - 1].value > model.bars[index].value);
  assert.equal(model.url, 'laborlens.fyi/h1b-lottery-odds');
  assert.match(shareText(model, english), new RegExp(`^My estimated chance in the FY${forecast.fiscalYear} H-1B lottery: \\d+% \\(Level II offer`));

  const other = oddsCardModel({ forecast, result, central, level: 1, advanced: false, context: ' Accountants · Houston ' }, english);
  assert.equal(other.profile, 'Level I offer · No U.S. master’s');
  assert.equal(other.context, 'Accountants · Houston');
  assert.equal(other.barsTitle, 'By wage level, without a U.S. master’s');
  assert.ok(chanceOf(central.odds, 1, false) < chanceOf(central.odds, 2, true));
});

test('the card is translated', async () => {
  const t = await loadTranslation('zh-CN');
  const model = oddsCardModel({ forecast, result, central, level: 4, advanced: true }, t);
  assert.equal(model.profile, 'IV 级薪资报价 · ' + t('U.S. master’s or higher'));
  assert.equal(model.cta, '估算你的概率');
  assert.match(shareText(model, t), /^我在 FY\d+ H-1B 抽签 中的估算中签概率/);
});
