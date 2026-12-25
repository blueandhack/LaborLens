import { useTranslation } from '../i18n/language.js';
import { Link } from 'react-router-dom';
import { PROCESSING_PATH, employerTimingRows, formatMonth, formatNumber, formatShare } from '../utils/processingTimes';
import './Timing.css';

const days = (value, t) => Number.isFinite(value) ? t(value === 1 ? '{0} day' : '{0} days', formatNumber(value, t)) : null;
const range = (summary, t) => Number.isFinite(summary?.p25) ? t('{0} to {1}', formatNumber(summary.p25, t), days(summary.p75, t)) : null;

// An employer's PERM decisions over the last whole year next to every employer's.
function PermTable({ row, minCases }) {
  const t = useTranslation();
  const { own, national } = row;
  const enough = own.measured >= minCases;
  const tooFew = t('Too few to measure');
  return <table className="timing-table">
    <thead><tr><td /><th scope="col">{t('This employer')}</th><th scope="col">{t('All employers')}</th></tr></thead>
    <tbody>
      <tr><th scope="row">{t('Decided cases')}</th><td>{formatNumber(own.count, t)}</td><td>{formatNumber(national?.count, t)}</td></tr>
      <tr><th scope="row">{t('Median, receipt to decision')}</th><td>{days(own.p50, t) || tooFew}</td><td>{days(national?.p50, t) || '—'}</td></tr>
      <tr><th scope="row">{t('Middle half')}</th><td>{range(own, t) || tooFew}</td><td>{range(national, t) || '—'}</td></tr>
      <tr><th scope="row">{t('Denied')}</th>
        <td>{enough ? t('{0} ({1} of {2})', formatShare(own.denied, own.count, t), formatNumber(own.denied, t), formatNumber(own.count, t)) : t('{0} of {1}', formatNumber(own.denied, t), formatNumber(own.count, t))}</td>
        <td>{national?.count ? formatShare(national.denied, national.count, t) : '—'}</td></tr>
    </tbody>
  </table>;
}

// An employer's prevailing wage requests by FLAG queue (PERM, H-1B, H-2B, CW-1).
function PwdTable({ rows }) {
  const t = useTranslation();
  return <table className="timing-table">
    <thead><tr><th scope="col">{t('Requests for')}</th><th scope="col">{t('Decided requests')}</th><th scope="col">{t('This employer’s median')}</th><th scope="col">{t('All employers’ median')}</th></tr></thead>
    <tbody>{rows.map(row => <tr key={row.queue}>
      <th scope="row">{row.queue}</th><td>{formatNumber(row.own.count, t)}</td>
      <td>{days(row.own.p50, t) || t('Too few to measure')}</td><td>{days(row.national?.p50, t) || '—'}</td>
    </tr>)}</tbody>
  </table>;
}

export default function EmployerTiming({ program, processing }) {
  const t = useTranslation();
  if (!processing || !['perm', 'pwd'].includes(program)) return null;
  const rows = employerTimingRows(processing, program);
  const period = t('{0} to {1}', formatMonth(processing.from, t), formatMonth(processing.to, t));
  const perm = program === 'perm';
  return <section className="employer-timing" aria-labelledby={`employer-timing-${program}`}>
    <h3 id={`employer-timing-${program}`}>{perm ? t('Time to decision and denials') : t('Time to determination')}</h3>
    <p>{perm ? t('PERM cases for these filing names that DOL decided from {0}, next to every employer’s.', period) : t('Prevailing wage requests for these filing names that DOL decided from {0}, next to every employer’s.', period)}</p>
    {rows.length ? <div className="timing-scroll">{perm ? <PermTable row={rows[0]} minCases={processing.minCases} /> : <PwdTable rows={rows} />}</div>
      : <p className="source-note">{perm ? t('DOL decided none of these PERM cases in that period.') : t('DOL decided none of these prevailing wage requests in that period.')}</p>}
    <p className="source-note">{perm ? t('Days from DOL’s receipt to its decision. Withdrawn cases are left out, and a median needs at least {0} cases. Audits, supervised recruitment and the kind of job can lengthen a case, so a difference does not by itself show how an employer files. {1}', formatNumber(processing.minCases, t), <Link to={PROCESSING_PATH}>{t('Processing times for all cases')}</Link>)
      : t('Days from DOL’s receipt to its determination. Withdrawn requests and redeterminations are left out, and a median needs at least {0} requests. {1}', formatNumber(processing.minCases, t), <Link to={PROCESSING_PATH}>{t('Processing times for all cases')}</Link>)}</p>
  </section>;
}
