import { useTranslation } from '../i18n/language.js';
// A combobox shared by the wage level checker and the H-1B lottery odds estimator.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { FiChevronDown } from 'react-icons/fi';

// A text box with a list of choices under it (the WAI-ARIA combobox pattern). With
// `browse`, the list opens on focus or with the arrow button even before typing, and
// `sections` can group the choices under headings.
export function Combobox({ id, label, value, onChange, sections, onSelect, status, hint, placeholder, render, browse = false, current, keyOf }) {
  const t = useTranslation();
  const listId = useId();
  const input = useRef(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const items = useMemo(() => sections.flatMap(section => section.items), [sections]);
  const visible = open && (browse || value.trim().length > 0) && (items.length > 0 || Boolean(status));
  const optionId = index => `${listId}-${index}`;
  const show = () => {
    setOpen(true);
    // Opening the full list starts at the current choice.
    const index = current ? items.findIndex(item => keyOf(item) === current) : -1;
    setActive(index);
  };
  useEffect(() => {
    if (visible && active >= 0) document.getElementById(optionId(active))?.scrollIntoView({ block: 'nearest' });
  });
  const choose = item => { onSelect(item); setOpen(false); setActive(-1); };
  // Each section's first option number, so every option has a stable position.
  const starts = sections.reduce((list, section, at) => [...list, at ? list[at - 1] + sections[at - 1].items.length : 0], []);
  const option = (item, position) => <li role="presentation" key={keyOf(item)}><button type="button" role="option" id={optionId(position)} tabIndex={-1}
    aria-selected={position === active} className={current && keyOf(item) === current ? 'is-current' : undefined}
    onMouseDown={event => event.preventDefault()} onClick={() => choose(item)}>{render(item)}</button></li>;
  return <div className={`employer-autocomplete wage-combobox${browse ? ' is-dropdown' : ''}`}>
    <label htmlFor={id}>{label}</label>
    <div className="wage-combobox-field">
      <input ref={input} id={id} className="search-input" value={value} placeholder={placeholder} autoComplete="off" maxLength={120} spellCheck={false}
        role="combobox" aria-autocomplete="list" aria-expanded={visible} aria-controls={listId}
        aria-activedescendant={visible && active >= 0 && items[active] ? optionId(active) : undefined}
        onFocus={event => { if (browse) event.target.select(); show(); }} onBlur={() => setOpen(false)}
        onClick={() => { if (!open) show(); }}
        onChange={event => { onChange(event.target.value); setActive(-1); setOpen(true); }}
        onKeyDown={event => {
          if (event.key === 'Escape') { setOpen(false); return; }
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (!open) { show(); return; }
            setActive(position => items.length ? (position + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length : -1);
          } else if (event.key === 'Enter' && visible && items.length) { event.preventDefault(); choose(items[Math.max(0, active)]); }
        }} />
      {browse && <button type="button" className="wage-combobox-toggle" tabIndex={-1} aria-label={visible ? t("Close {0} list", label.toLowerCase()) : t("Show all {0}s", label.toLowerCase())}
        onMouseDown={event => event.preventDefault()} onClick={() => { if (visible) setOpen(false); else { input.current?.focus(); show(); } }}>
        <FiChevronDown aria-hidden="true" />
      </button>}
    </div>
    {hint && <small className="wage-field-hint">{hint}</small>}
    {visible && <div className="employer-suggestions">
      <ul id={listId} role="listbox" aria-label={label}>
        {sections.map((section, sectionIndex) => section.label
          ? <li role="group" key={section.label} aria-labelledby={`${listId}-g${sectionIndex}`}>
            <span className="wage-combobox-group" id={`${listId}-g${sectionIndex}`}>{t(section.label)}</span>
            <ul role="presentation">{section.items.map((item, at) => option(item, starts[sectionIndex] + at))}</ul>
          </li>
          : section.items.map((item, at) => option(item, starts[sectionIndex] + at)))}
      </ul>
      {!items.length && status && <p role="status">{status}</p>}
    </div>}
  </div>;
}
