import { Link } from 'react-router-dom';
import { FiArrowRight } from 'react-icons/fi';
import { useTranslation } from '../i18n/language.js';
import { NAV_ITEMS } from '../utils/navigation.js';
import './NotFound.css';

const searches = NAV_ITEMS.filter(item => item.group === 'cases');

export default function NotFound() {
  const t = useTranslation();
  return (
    <section className="missing-page">
      <p className="section-kicker">404</p>
      <h1>{t("Page not found")}</h1>
      <p>{t("Use a program search to find public DOL records by employer, job title, or case number.")}</p>
      <nav aria-label={t("Search DOL records")}>
        {searches.map(item => (
          <Link to={item.to} key={item.to}>
            <strong>{t(item.label)}<FiArrowRight aria-hidden="true" /></strong>
            {t(item.description)}
          </Link>
        ))}
      </nav>
    </section>
  );
}
