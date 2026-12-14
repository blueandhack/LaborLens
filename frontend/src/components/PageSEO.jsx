import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { applyPageSEO, getPageSEO } from '../utils/seo.js';
import { setAnalyticsPath } from '../utils/analytics';

export default function PageSEO() {
  const { pathname, search } = useLocation();
  useEffect(() => { setAnalyticsPath(pathname); }, [pathname]);
  useEffect(() => { applyPageSEO(getPageSEO(pathname, search)); }, [pathname, search]);
  return null;
}
