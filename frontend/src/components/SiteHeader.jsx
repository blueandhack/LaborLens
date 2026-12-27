import { languages, LanguageContext } from '../i18n/language.js';
import { useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import PageFinder from './PageFinder';
import { FiSearch, FiChevronDown, FiGlobe, FiAward, FiBriefcase, FiCheckCircle, FiClipboard, FiDollarSign, FiFileText, FiMap, FiMenu, FiMoon, FiSun, FiTrendingUp, FiX, FiShuffle, FiPercent, FiClock, FiCalendar, FiBarChart2 } from 'react-icons/fi';
import { NAV_GROUPS, MENU_LINKS, activeNavItem, currentPageLabel } from '../utils/navigation.js';
import './SiteHeader.css';
import { prefetchRoute } from '../utils/prefetch';

const ICONS = { '/': FiDollarSign, '/perm': FiFileText, '/h1b': FiClipboard, '/processing-times': FiClock, '/visa-bulletin': FiCalendar, '/h1b-lottery': FiShuffle, '/h1b-lottery-odds': FiPercent, '/h1b-approvals': FiCheckCircle, '/i140': FiAward, '/employers': FiBriefcase, '/employers/top-h1b-sponsors': FiBarChart2, '/map': FiMap, '/wages': FiTrendingUp };
// Must match the small-screen breakpoint in SiteHeader.css.
const COMPACT_QUERY = '(max-width: 959px)';

export default function SiteHeader({ theme, onToggleTheme }) {
  const { t, requested, changeLanguage } = useContext(LanguageContext);
  const location = useLocation();
  const { pathname } = location;
  const [openOn, setOpenOn] = useState(null);
  const expanded = openOn?.location === location ? openOn.id : null;
  const menu = useRef(null);
  const trigger = useRef(null);
  const menuId = useId();
  const active = activeNavItem(pathname);
  const mobileOpen = expanded === 'menu';
  const close = () => setOpenOn(null);
  const showFinder = useCallback(() => {
    if (expanded) trigger.current?.focus();
    setOpenOn({ id: 'finder', location });
  }, [expanded, location]);

  useEffect(() => {
    const shortcut = event => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k' || event.altKey || event.isComposing) return;
      event.preventDefault();
      if (document.querySelector('dialog[open]')) return;
      showFinder();
    };
    document.addEventListener('keydown', shortcut);
    return () => document.removeEventListener('keydown', shortcut);
  }, [showFinder]);

  const followLink = event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    close();
    // A link in the sticky menu can be opened far down a results page.
    window.scrollTo(0, 0);
  };
  const toggle = (event, id) => {
    trigger.current = event.currentTarget;
    setOpenOn(expanded === id ? null : { id, location });
  };

  useEffect(() => {
    if (!expanded || expanded === 'finder') return;
    const media = window.matchMedia(COMPACT_QUERY);
    const onKey = event => {
      if (event.key === 'Escape') {
        close();
        trigger.current?.focus();
      }
    };
    const panel = mobileOpen ? menu.current : trigger.current.closest('.nav-group');
    const outside = event => {
      if (!panel.contains(event.target) && !trigger.current.contains(event.target)) close();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    media.addEventListener('change', close);
    if (mobileOpen) document.body.classList.add('site-menu-open');
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      media.removeEventListener('change', close);
      document.body.classList.remove('site-menu-open');
    };
  }, [expanded, mobileOpen]);

  return (
    <>
      <header className={`site-header${mobileOpen ? ' is-open' : ''}`}>
        <Link to="/" className="site-brand-link" aria-label={t("LaborLens home")} onClick={followLink}>
          <span className="brand-seal" aria-hidden="true">LL</span>
          <span className="brand-name">LaborLens</span>
        </Link>
        <button type="button" className="menu-button" aria-expanded={mobileOpen} aria-controls={menuId}
          onClick={event => toggle(event, 'menu')}>
          <span className="sr-only">{t("Menu,")} </span>
          <span className="menu-button-label">{t(currentPageLabel(pathname))}</span>
          {mobileOpen ? <FiX size={18} aria-hidden="true" /> : <FiMenu size={18} aria-hidden="true" />}
        </button>

        <div className="site-menu" id={menuId} ref={menu}>
          <button type="button" className="finder-trigger" aria-haspopup="dialog" aria-keyshortcuts="Meta+k Control+k"
            aria-label={t("Find a page or section")} title={t("Find a page or section")} onClick={showFinder}>
            <FiSearch aria-hidden="true" />
            <span>{t("Find a page or section")}</span>
            <kbd aria-hidden="true">{typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'}</kbd>
          </button>
          <nav className="site-nav" aria-label={t("Main navigation")}>
            {NAV_GROUPS.map(group => (
              <div key={group.id} className={`nav-group nav-group-${group.id}`} role="group" aria-labelledby={`${menuId}-${group.id}`}>
                <span className="nav-group-label" id={`${menuId}-${group.id}`}>{t(group.label)}</span>
                <button type="button" className={`nav-trigger${active?.group === group.id ? ' is-current' : ''}`}
                  aria-expanded={expanded === group.id} aria-controls={`${menuId}-${group.id}-links`}
                  onClick={event => toggle(event, group.id)}>
                  {t(group.label)}
                  <FiChevronDown aria-hidden="true" />
                </button>
                <ul className="nav-group-items" id={`${menuId}-${group.id}-links`}>
                  {group.items.map(item => {
                    const Icon = ICONS[item.to];
                    const current = active?.to === item.to;
                    return (
                      <li key={item.to}>
                        <Link to={item.to} className="nav-link" aria-current={current ? 'page' : undefined} onClick={followLink}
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
              <Link key={link.to} to={link.to} className="menu-extra-link" aria-current={pathname === link.to ? 'page' : undefined} onClick={followLink}>{t(link.label)}</Link>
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
        <div className="site-menu-backdrop" aria-hidden="true" />
      </header>
      {expanded === 'finder' && <PageFinder onDismiss={close} />}
    </>
  );
}
