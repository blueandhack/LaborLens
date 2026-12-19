import { languages, LanguageContext } from '../i18n/language.js';
import { useContext, useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { FiGlobe, FiAward, FiBriefcase, FiCheckCircle, FiClipboard, FiDollarSign, FiFileText, FiMap, FiMenu, FiMoon, FiSun, FiTrendingUp, FiX, FiShuffle, FiPercent, FiClock, FiCalendar } from 'react-icons/fi';
import { NAV_GROUPS, MENU_LINKS, activeNavItem, currentPageLabel } from '../utils/navigation.js';
import './SiteHeader.css';
import { prefetchRoute } from '../utils/prefetch';

const ICONS = { '/': FiDollarSign, '/perm': FiFileText, '/h1b': FiClipboard, '/processing-times': FiClock, '/visa-bulletin': FiCalendar, '/h1b-lottery': FiShuffle, '/h1b-lottery-odds': FiPercent, '/h1b-approvals': FiCheckCircle, '/i140': FiAward, '/employers': FiBriefcase, '/map': FiMap, '/wages': FiTrendingUp };
// Must match the small-screen breakpoint in SiteHeader.css.
const COMPACT_QUERY = '(max-width: 720px)';

export default function SiteHeader({ theme, onToggleTheme }) {
  const { t, requested, changeLanguage } = useContext(LanguageContext);
  const { pathname } = useLocation();
  // The menu belongs to the page it was opened on, so any navigation closes it.
  const [openOn, setOpenOn] = useState(null);
  const open = openOn === pathname;
  const header = useRef(null);
  const button = useRef(null);
  const menuId = useId();
  const active = activeNavItem(pathname);
  const close = () => setOpenOn(null);

  useEffect(() => {
    if (!open) return undefined;
    const media = window.matchMedia(COMPACT_QUERY);
    const onKey = event => { if (event.key === 'Escape') { setOpenOn(null); button.current?.focus(); } };
    const onMedia = () => { if (!media.matches) setOpenOn(null); };
    document.addEventListener('keydown', onKey);
    media.addEventListener('change', onMedia);
    document.body.classList.add('site-menu-open');
    header.current?.querySelector('.site-nav [aria-current="page"]')?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener('keydown', onKey);
      media.removeEventListener('change', onMedia);
      document.body.classList.remove('site-menu-open');
    };
  }, [open]);

  // Keyboard users who tab past the menu leave it closed behind them.
  const onBlur = event => { if (open && event.relatedTarget && !header.current?.contains(event.relatedTarget)) close(); };

  return (
    <header ref={header} className={`site-header${open ? ' is-open' : ''}`} onBlur={onBlur}>
      <div className="site-bar">
        <div className="site-brand">
          <Link to={{ pathname: '/', search: '' }} className="site-brand-link" aria-label={t("LaborLens home")}>
            <span className="brand-seal" aria-hidden="true">LL</span>
            <span className="brand-name">LaborLens</span>
          </Link>
          <p className="brand-subtitle">{t("U.S. Department of Labor and USCIS disclosure records")}</p>
        </div>
        <button ref={button} type="button" className="menu-button" aria-expanded={open} aria-controls={menuId}
          onClick={() => setOpenOn(open ? null : pathname)}>
          <span className="sr-only">{t("Menu,")} </span>
          <span className="menu-button-label">{t(currentPageLabel(pathname))}</span>
          {open ? <FiX size={18} aria-hidden="true" /> : <FiMenu size={18} aria-hidden="true" />}
        </button>
      </div>

      <div className="site-menu" id={menuId}>
        <nav className="site-nav" aria-label={t("Main navigation")}>
          {NAV_GROUPS.map(group => (
            <div key={group.id} className={`nav-group nav-group-${group.id}`} role="group" aria-labelledby={`${menuId}-${group.id}`}>
              <span className="nav-group-label" id={`${menuId}-${group.id}`}>{t(group.label)}</span>
              <ul className="nav-group-items">
                {group.items.map(item => {
                  const Icon = ICONS[item.to];
                  const current = active?.to === item.to;
                  return (
                    <li key={item.to}>
                      <Link to={item.to} className="nav-link" title={t(item.description)} aria-current={current ? 'page' : undefined} onClick={close}
                        onPointerEnter={() => prefetchRoute(item.to)} onFocus={() => prefetchRoute(item.to)} onTouchStart={() => prefetchRoute(item.to)}>
                        <Icon className="nav-link-icon" aria-hidden="true" />
                        <span className="nav-link-label">{t(item.label)}</span>
                        <span className="nav-link-description">{t(item.description)}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
        <div className="site-menu-footer">
          {MENU_LINKS.map(link => (
            <Link key={link.to} to={link.to} className="menu-extra-link" aria-current={pathname === link.to ? 'page' : undefined} onClick={close}>{t(link.label)}</Link>
          ))}
          <button type="button" className="theme-toggle" onClick={onToggleTheme} aria-label={theme === 'dark' ? t("Switch to light theme") : t("Switch to dark theme")}>
            {theme === 'dark' ? <FiSun size={17} aria-hidden="true" /> : <FiMoon size={17} aria-hidden="true" />}
            <span className="theme-toggle-text">{theme === 'dark' ? t("Light theme") : t("Dark theme")}</span>
          </button>
        </div>
      </div>
      <label className="language-picker">
        <FiGlobe aria-hidden="true" />
        <span className="sr-only">{t("Language")}</span>
        <select value={requested} onChange={event => changeLanguage(event.target.value)}>
          {Object.entries(languages).map(([code, name]) => <option key={code} lang={code} value={code}>{name}</option>)}
        </select>
      </label>
      <div className="site-menu-backdrop" aria-hidden="true" onClick={close} />
    </header>
  );
}
