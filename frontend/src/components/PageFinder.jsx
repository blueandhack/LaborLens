import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { FiArrowRight, FiHash, FiSearch, FiX } from 'react-icons/fi';
import { useTranslation } from '../i18n/language.js';
import { FINDER_PAGES } from '../utils/navigation';
import { textMatcher } from '../utils/textSearch';
import './PageFinder.css';

// Snapshot the headings when the dialog opens, after the page has loaded.
// Only offer named targets that are currently visible.
function currentSections() {
  return Array.from(document.querySelectorAll('main h2[id], main .detail-section[id] > h3'))
    .filter(node => node.getClientRects().length && node.innerText.trim())
    .map(node => ({ label: node.innerText.trim(), to: '#' + (node.id || node.parentElement.id) }));
}

export default function PageFinder({ onDismiss }) {
  const t = useTranslation();
  const dialog = useRef(null);
  const input = useRef(null);
  const [query, setQuery] = useState('');
  const [sections] = useState(currentSections);
  const matches = textMatcher(query);
  const local = sections.filter(item => matches(item.label));
  const destinations = FINDER_PAGES.filter(item => matches(item.label, t(item.label),
    item.description && t(item.description), item.to));

  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    input.current.focus();
    return () => node.close();
  }, []);

  const close = () => {
    dialog.current.close();
    onDismiss();
  };

  const onKeyDown = event => {
    if (event.nativeEvent.isComposing) return;
    const links = Array.from(dialog.current.querySelectorAll('a'));
    if (event.key === 'Enter' && event.target === input.current) {
      event.preventDefault();
      links[0]?.click();
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const choices = [input.current, ...links];
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      choices[(choices.indexOf(event.target) + direction + choices.length) % choices.length].focus();
    }
  };

  const follow = event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    close();
    if (!event.currentTarget.getAttribute('href').startsWith('#')) window.scrollTo(0, 0);
  };

  return (
    <dialog ref={dialog} aria-label={t("Find a page or section")} className="page-finder"
      onCancel={event => { event.preventDefault(); close(); }} onKeyDown={onKeyDown}
      onClick={event => { if (event.target === dialog.current) close(); }}>
      <div className="finder-input">
        <FiSearch aria-hidden="true" />
        <input ref={input} type="text" autoComplete="off" value={query} onChange={event => setQuery(event.target.value)}
          placeholder={t("Find a page or section")} aria-label={t("Find a page or section")} />
        <button type="button" aria-label={t("Close")} onClick={close}><FiX aria-hidden="true" /></button>
      </div>
      <div className="finder-results">
        {local.length > 0 && <h2>{t("On this page")}</h2>}
        {local.map(item => <a href={item.to} key={item.to} onClick={follow}>
          <FiHash aria-hidden="true" />{item.label}
        </a>)}
        {destinations.length > 0 && <h2>{t("Pages")}</h2>}
        {destinations.map(item => <Link key={item.to} to={item.to} reloadDocument={item.reloadDocument} onClick={follow}>
          <FiArrowRight aria-hidden="true" />
          <span>{t(item.label)}{item.description && <small>{t(item.description)}</small>}</span>
        </Link>)}
        {!local.length && !destinations.length && <p role="status">{t("No matches")}</p>}
      </div>
    </dialog>
  );
}
