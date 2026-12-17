const periods = { year: 'year', month: 'Month', 'bi-weekly': 'Bi-Weekly', week: 'Week', hour: 'Hour' };

export function payPeriod(unit, t) {
    const period = String(unit).trim().toLowerCase();
    return t.language && t.language !== 'en' && Object.hasOwn(periods, period)
        ? t(periods[period]) : unit;
}

export function formatWageRange(from, to, per, t = text => text) {
    if (from == null || from === '' || !Number.isFinite(Number(from))) return 'N/A';
    const lo = Number(from);
    const hi = to == null || to === '' ? null : Number(to);
    const range = hi !== null && Number.isFinite(hi) && hi !== lo
        ? `$${lo.toLocaleString()} – $${hi.toLocaleString()}` : `$${lo.toLocaleString()}`;
    const unit = per && !/^(?:n\/?a|unknown)$/i.test(String(per).trim()) ? per : 'pay period not reported';
    return `${range} / ${unit === 'pay period not reported' ? t(unit) : payPeriod(unit, t)}`;
}
