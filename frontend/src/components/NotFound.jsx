import { useTranslation } from '../i18n/language.js';
import { Link } from 'react-router-dom';

export default function NotFound() {
  const t = useTranslation();
  return <section className="search-state"><h1>{t("Page not found")}</h1><p>{t("Use a program search to find public DOL records by employer, job title, or case number.")}</p><div className="data-program-links"><Link to="/h1b">{t("H-1B search")}</Link><Link to="/perm">{t("PERM search")}</Link><Link to="/">{t("Prevailing wage search")}</Link></div></section>;
}
