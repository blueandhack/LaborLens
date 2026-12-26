import { useId, useState } from 'react';
import { FiChevronDown, FiInfo } from 'react-icons/fi';
import { useTranslation } from '../i18n/language.js';

export default function ResearchHeader({ source, title, children }) {
  const t = useTranslation();
  const description = useId();
  const [expanded, setExpanded] = useState(false);

  return (
    <header className="research-header">
      <div>
        <p className="section-kicker">{source}</p>
        <h1>{title}</h1>
      </div>
      <button type="button" aria-expanded={expanded} aria-controls={description}
        onClick={() => setExpanded(value => !value)}>
        <FiInfo aria-hidden="true" /> {t("About this data")} <FiChevronDown aria-hidden="true" />
      </button>
      <p hidden={!expanded} id={description}>{children}</p>
    </header>
  );
}
