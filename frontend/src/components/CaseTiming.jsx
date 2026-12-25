import { useTranslation } from '../i18n/language.js';
import { Link } from 'react-router-dom';
import { useJSON } from '../utils/useJSON';
import { PROCESSING_PATH, PROCESSING_URL, POSITIONS, caseTiming, formatDate, formatMonth, formatNumber, isDecided, parseDay, writeState as writeProcessingState } from '../utils/processingTimes';
import { BULLETIN_PATH, writeState as writeBulletinState } from '../utils/visaBulletin';
import './Timing.css';

const href = (path, params) => (params.toString() ? `${path}?${params}` : path);
const days = (value, t) => t(value === 1 ? '{0} day' : '{0} days', formatNumber(value, t));

// The middle half and nine in ten of the month's cases as a band, with this case marked.
function TimingBar({ entry, elapsed }) {
  const t = useTranslation();
  const low = Math.min(entry.p10, elapsed), high = Math.max(entry.p90, elapsed);
  const pad = Math.max(1, (high - low) * 0.08), from = Math.max(0, low - pad), span = high + pad - from;
  const at = value => `${((value - from) / span) * 100}%`;
  return <div className="timing-bar" aria-hidden="true">
    <div className="timing-track">
      <span className="timing-range" style={{ left: at(entry.p10), width: `calc(${at(entry.p90)} - ${at(entry.p10)})` }} />
      <span className="timing-middle" style={{ left: at(entry.p25), width: `calc(${at(entry.p75)} - ${at(entry.p25)})` }} />
      <span className="timing-median" style={{ left: at(entry.p50) }} />
      <span className="timing-case" style={{ left: at(elapsed) }} />
    </div>
    <div className="timing-legend">
      <span><i className="timing-key is-case" />{t('This case')}</span>
      <span><i className="timing-key is-median" />{t('Median')}</span>
      <span><i className="timing-key is-middle" />{t('Middle half')}</span>
      <span><i className="timing-key is-range" />{t('Nine in ten')}</span>
    </div>
  </div>;
}

function Comparison({ timing }) {
  const t = useTranslation();
  const { entry, kind, month } = timing;
  const label = t(kind.short);
  if (!entry) return <p className="source-note">{t('LaborLens compares {0} cases decided from {1} to {2}. This case was decided in {3}.', label, formatMonth(timing.coverage.from, t), formatMonth(timing.coverage.to, t), formatMonth(month, t))}</p>;
  if (!timing.position) return <p className="source-note">{t('Only {0} {1} cases were decided in {2}, too few to compare.', formatNumber(entry.count, t), label, formatMonth(month, t))}</p>;
  const difference = timing.difference === 0 ? t('the same as the median') : t(timing.difference > 0 ? '{0} longer than the median' : '{0} shorter than the median', days(Math.abs(timing.difference), t));
  return <>
    <p className="timing-lead">{t('{0} from receipt to decision, {1}.', <strong>{days(timing.elapsed, t)}</strong>, difference)} {t(POSITIONS[timing.position])}</p>
    <TimingBar entry={entry} elapsed={timing.elapsed} />
    <p className="source-note">{t('{0} cases decided in {1}: median {2}, middle half {3} to {4}, nine in ten within {5}. {6} cases with usable dates.', label, formatMonth(month, t), days(entry.p50, t), formatNumber(entry.p25, t), days(entry.p75, t), days(entry.p90, t), formatNumber(entry.measured, t))}
      {entry.incomplete && (' ' + t('DOL’s files so far end partway through this month.'))}</p>
  </>;
}

// How long a decided PERM or PWD case took next to the cases decided the same month, and,
// for a certified PERM case, the priority date it can give a green card petition.
export default function CaseTiming({ program, item, elapsed }) {
  const t = useTranslation();
  const decided = program === 'perm' ? item.DECISION_DATE : item.DETERMINATION_DATE;
  const measurable = ['perm', 'pwd'].includes(program) && isDecided(program, item.CASE_STATUS) && Number.isFinite(elapsed);
  const { data } = useJSON(measurable ? PROCESSING_URL : null, 'Processing times could not load.');
  const timing = data ? caseTiming(data, { program, status: item.CASE_STATUS, visa: item.VISA_CLASS, decided, elapsed }) : null;
  const received = typeof item.RECEIVED_DATE === 'string' ? item.RECEIVED_DATE.slice(0, 10) : '';
  const priorityDate = program === 'perm' && /^CERTIFIED/i.test(String(item.CASE_STATUS ?? '').trim()) && parseDay(received) ? received : null;
  if (!timing && !priorityDate) return null;
  return <section className="case-timing" aria-labelledby="case-timing-title">
    <div className="case-timing-head">
      <h2 id="case-timing-title">{timing ? t('How long this case took') : t('Priority date')}</h2>
      {timing && <Link to={href(PROCESSING_PATH, writeProcessingState({ type: timing.kind.key }))}>{t('Processing times for all cases')}</Link>}
    </div>
    {timing && <Comparison timing={timing} />}
    {priorityDate && <div className="case-priority">
      {timing && <h3>{t('Priority date')}</h3>}
      <p>{t('{0}: if the employer filed an I-140 petition with this certification, this PERM filing date is the worker’s priority date, their place in line for a green card.', <strong>{formatDate(priorityDate, t)}</strong>)}</p>
      <p><Link to={href(BULLETIN_PATH, writeBulletinState({ pd: priorityDate }))}>{t('See where this priority date stands in the Visa Bulletin')}</Link> <span className="source-note">{t('Choose the category and country of birth there.')}</span></p>
    </div>}
  </section>;
}
