import LanguageProvider from './i18n/LanguageProvider';
import { LanguageContext, useTranslation } from './i18n/language.js';
import { Component, lazy, Suspense, useRef, useState, useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, Link, Navigate, useLocation, useNavigationType } from 'react-router-dom';
import { FiGithub } from 'react-icons/fi';
import SearchView from './components/SearchView';
import PermSearchView from './components/PermSearchView';
import H1bSearchView from './components/H1bSearchView';
import DataGuide from './components/DataGuide';
import EmployerProfile from './components/EmployerProfile';
import EmployersView from './components/EmployersView';
import TopSponsorsView from './components/TopSponsorsView';
import NotFound from './components/NotFound';
import PageSEO from './components/PageSEO';
import SiteHeader from './components/SiteHeader';
import { LoadingBar, PageSkeleton } from './components/Loading';
import { APP_VERSION, APP_VERSION_SHORT, APP_VERSION_URL } from './utils/appVersion';
import { researchLoaders } from './researchRoutes';
import './components/ResearchHeader.css';
import './index.css';

// renderToString needs resolved components. In the browser, fetch only the
// selected report and keep each report's charts and calculations off search.
const reports = Object.entries(researchLoaders);
const researchRoutes = import.meta.env.SSR
  ? await Promise.all(reports.map(async ([path, load]) => [path, (await load()).default]))
  : reports.map(([path, load]) => [path, lazy(load)]);

const ImportView = lazy(() => import('./components/ImportView'));
const CaseDetailsView = lazy(() => import('./components/CaseDetailsView'));

class PageBoundary extends Component {
  static contextType = LanguageContext;
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    const { t } = this.context;
    if (this.state.failed) return (
      <div className="search-state" role="alert">
        <h2>{t("This page couldn’t load")}</h2>
        <p>{t("Reload to get the latest version and try again.")}</p>
        <button className="btn" onClick={() => window.location.reload()}>{t("Reload page")}</button>
      </div>
    );
    return this.props.children;
  }
}

function PageContent({ children }) {
  const { pathname, hash } = useLocation();
  const navigation = useNavigationType();
  const previous = useRef(pathname);
  useEffect(() => {
    if (previous.current !== pathname && navigation !== 'POP' && !hash) {
      window.scrollTo(0, 0);
      document.getElementById('main-content')?.focus({ preventScroll: true });
    }
    previous.current = pathname;
  }, [pathname, navigation, hash]);

  return <PageBoundary key={pathname}>{children}</PageBoundary>;
}

function App(props) {
  return <LanguageProvider><Application {...props} /></LanguageProvider>;
}

function Application(props) {
  const t = useTranslation();
  const { RouterComponent = Router, routerProps = {} } = props;
  const [theme, setTheme] = useState(() => typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark');

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem('theme', theme); } catch { /* Theme still works without browser storage. */ }
  }, [theme]);

  const toggleTheme = () => setTheme(t => t === 'dark' ? 'light' : 'dark');

  return (
    <RouterComponent {...routerProps}>
      <PageSEO />
      <div className="app-container">
        <a className="skip-link" href="#main-content">{t("Skip to content")}</a>
        <LoadingBar />
        <SiteHeader theme={theme} onToggleTheme={toggleTheme} />

        <main id="main-content" className="glass-panel app-main" tabIndex={-1}>
          <PageContent>
            <Suspense fallback={<PageSkeleton label={t("Loading page…")} controls={0} chart={false} />}>
              <Routes>
                <Route path="/" element={<SearchView />} />
                <Route path="/perm" element={<PermSearchView />} />
                <Route path="/h1b" element={<H1bSearchView />} />
                {researchRoutes.map(([path, View]) => <Route key={path} path={path} element={<View />} />)}
                <Route path="/data" element={<DataGuide />} />
                <Route path="/employers" element={<EmployersView initialEmployers={props.initialEmployers} />} />
                <Route path="/employers/top-h1b-sponsors" element={<TopSponsorsView initialSponsors={props.initialSponsors} />} />
                <Route path="/employers/:slug" element={<EmployerProfile initialProfile={props.initialEmployer} />} />
                <Route path="/admin/data" element={<div lang="en"><ImportView /></div>} />
                <Route path="/import" element={<Navigate to="/admin/data" replace />} />
                <Route path="/cases/:id" element={<CaseDetailsView />} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
          </PageContent>
        </main>

        <footer className="site-footer">
          <p className="site-footer-about">{t("LaborLens is a free, open-source search of public U.S. Department of Labor and USCIS records on H-1B, PERM, and prevailing wages.")}</p>
          <nav className="footer-nav" aria-label={t("Footer")}>
            <Link to="/data" className="footer-link">{t("Data sources")}</Link>
            <a href="/privacy/" className="footer-link">{t("Privacy")}</a>
            <a href="/terms/" className="footer-link">{t("Terms")}</a>
            <a href="https://github.com/blueandhack/LaborLens" target="_blank" rel="noopener noreferrer" className="footer-link">
              <FiGithub size={15} aria-hidden="true" />
              <span>GitHub</span>
            </a>
          </nav>
          {/* Operator-only tools stay linked (Google's OAuth review needs the backups page reachable) but sit apart from reader links. */}
          <nav className="footer-nav footer-nav-operator" aria-label={t("Site operator")}>
            <span className="footer-nav-label">{t("Operator")}</span>
            <Link to="/admin/data" className="footer-link">{t("Administration")}</Link>
            <a href="/backups/" className="footer-link">{t("Backups")}</a>
            {APP_VERSION && (APP_VERSION_URL ? (
              <a href={APP_VERSION_URL} target="_blank" rel="noopener noreferrer" className="footer-link footer-version" title={t("Deployed commit {0}", APP_VERSION)}>{t("Version {0}", APP_VERSION_SHORT)}
              </a>
            ) : (
              <span className="footer-link footer-version">{t("Version {0}", APP_VERSION_SHORT)}</span>
            ))}
          </nav>
        </footer>
      </div>
    </RouterComponent>
  );
}

export default App;
