// The shareable lottery odds card: what it says, and the link it carries.
// Drawing lives in drawOddsCard.js; this part runs anywhere, so it is tested.
import { LEVELS, chanceOf, chanceRange, formatChance, formatRange } from './lotteryForecast.js';
import { ROMAN } from './wageLevels.js';
import { fyLabel } from './uscisPresentation.js';

export const ODDS_PATH = '/h1b-lottery-odds';
export const CARD_SIZE = { width: 1200, height: 630 };

// A shared estimate is only a wage level and whether the worker holds a U.S.
// master's: never the salary, occupation, worksite or employer behind it.
export function sharedKey(level, advanced) {
  return `${Math.max(1, Math.min(4, level))}-${advanced ? 'us' : 'other'}`;
}
export function readShared(value) {
  const match = /^([1-4])-(us|other)$/.exec(value || '');
  return match ? { level: Number(match[1]), advanced: match[2] === 'us' } : null;
}
export function shareLink(level, advanced, origin = 'https://laborlens.fyi') {
  return `${origin}${ODDS_PATH}?${new URLSearchParams({ shared: sharedKey(level, advanced) })}`;
}

// Everything the card shows. `context` is the optional occupation and area line,
// included only when the reader turns it on.
export function oddsCardModel({ forecast, result, central, level, advanced, context = '' }, t) {
  const degree = advanced ? t('U.S. master’s or higher') : t('No U.S. master’s');
  const lottery = t('{0} H-1B lottery', fyLabel(forecast.fiscalYear));
  const rangeValue = t(formatRange(chanceRange(result.scenarios, level, advanced)));
  return {
    lottery,
    kicker: `${lottery} · ${t('estimate')}`,
    chance: t(formatChance(chanceOf(central.odds, level, advanced))),
    label: t('estimated chance of selection'),
    profile: `${t('Level {0} offer', ROMAN[level])} · ${degree}`,
    context: context.trim(),
    rangeValue,
    range: t('Likely range {0}', rangeValue),
    barsTitle: advanced ? t('By wage level, with a U.S. master’s') : t('By wage level, without a U.S. master’s'),
    bars: [...LEVELS].reverse().map(item => {
      const value = chanceOf(central.odds, item, advanced);
      return { level: item, name: t('Level {0}', ROMAN[item]), value, text: t(formatChance(value)), mine: item === level };
    }),
    cta: t('Estimate yours'),
    url: 'laborlens.fyi' + ODDS_PATH,
    note: t('An estimate, not a USCIS number.'),
  };
}

// The text that goes with a shared image or link.
export function shareText(model, t) {
  return t('My estimated chance in the {0}: {1} ({2}). Estimate yours:', model.lottery, model.chance, model.profile);
}

export const cardFileName = (level, advanced) => `laborlens-h1b-odds-level-${ROMAN[level].toLowerCase()}-${advanced ? 'us-masters' : 'other'}.png`;
