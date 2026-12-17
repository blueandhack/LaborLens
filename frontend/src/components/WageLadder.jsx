import { useTranslation } from '../i18n/language.js';
import { ROMAN, formatHourly, formatShort, formatYearly } from '../utils/wageLevels';
import './WageLevels.css';

// Levels I–IV on one scale, with pins for the wages being compared (each on its own row).
export function WageLadder({ yearly, markers = [], label }) {
  const t = useTranslation();
  if (!yearly) return null;
  const values = [...yearly, ...markers.map(marker => marker.value).filter(Number.isFinite)];
  const lo = Math.min(yearly[0] * 0.85, ...values.map(value => value * 0.97));
  const hi = Math.max(yearly[3] * 1.12, ...values.map(value => value * 1.03));
  const at = value => `${((value - lo) / (hi - lo)) * 100}%`;
  const bounds = [lo, ...yearly, hi];
  const description = `${label ? label + ': ' : ''}${yearly.map((value, index) => t("Level {0} {1}", ROMAN[index + 1], formatYearly(value))).join(', ')}`
    + markers.filter(marker => Number.isFinite(marker.value)).map(marker => `; ${marker.label} ${formatYearly(marker.value)}`).join('');
  return <div className="wage-ladder" role="img" aria-label={description} style={{ '--pin-rows': markers.length }}>
    <div className="wage-ladder-pins" aria-hidden="true">
      {markers.map((marker, index) => Number.isFinite(marker.value) && <span key={marker.label} className={`wage-pin tone-${marker.tone || 'offer'}`}
        style={{ left: at(marker.value), top: `${index * 26}px`, '--align': (marker.value - lo) / (hi - lo) > 0.7 ? '-100%' : (marker.value - lo) / (hi - lo) < 0.3 ? '0%' : '-50%' }}>
        {marker.label} {formatShort(marker.value)}
      </span>)}
    </div>
    <div className="wage-ladder-track" aria-hidden="true">
      {bounds.slice(0, -1).map((start, index) => <span key={index} className={`wage-band band-${index}`} style={{ left: at(start), width: `calc(${at(bounds[index + 1])} - ${at(start)})` }}>
        <b>{index === 0 ? '' : ROMAN[index]}</b>
      </span>)}
      {markers.map(marker => Number.isFinite(marker.value) && <span key={marker.label} className={`wage-line tone-${marker.tone || 'offer'}`} style={{ left: at(marker.value) }} />)}
    </div>
    <div className="wage-ladder-ticks" aria-hidden="true">
      {yearly.map((value, index) => <span key={index} style={{ left: at(value) }}><span className="wide">{formatYearly(value)}</span><span className="narrow">{formatShort(value)}</span></span>)}
    </div>
  </div>;
}

// The four levels as hourly and yearly wages; `highlight` marks a level.
export function LevelTable({ ladder, highlight, caption }) {
  const t = useTranslation();
  if (!ladder?.yearly) return null;
  return <div className="wage-table-scroll"><table className="wage-level-table">
    {caption && <caption>{caption}</caption>}
    <thead><tr><th scope="col">{t("Level")}</th><th scope="col">{t("Hourly")}</th><th scope="col">{t("Yearly")}</th></tr></thead>
    <tbody>{ladder.yearly.map((value, index) => <tr key={index} className={highlight === index + 1 ? 'is-highlight' : undefined}>
      <th scope="row">{t("Level {0}", ROMAN[index + 1])}</th><td>{formatHourly(ladder.hourly[index])}</td><td>{formatYearly(value)}</td>
    </tr>)}</tbody>
  </table></div>;
}
