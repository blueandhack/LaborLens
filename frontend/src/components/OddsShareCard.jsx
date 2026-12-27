import { useTranslation } from '../i18n/language.js';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { FiDownload, FiImage, FiLink, FiShare2 } from 'react-icons/fi';
import { track } from '../utils/analytics';
import { ROMAN } from '../utils/wageLevels';
import { cardFileName, oddsCardModel, shareLink, shareText } from '../utils/oddsCard';
import { canvasBlob, drawOddsCard, loadCardFonts } from '../utils/drawOddsCard';

let shareFiles;
const canShareFiles = () => {
  if (shareFiles === undefined) {
    try {
      shareFiles = typeof navigator.share === 'function' && Boolean(navigator.canShare?.({ files: [new File([''], 'card.png', { type: 'image/png' })] }));
    } catch {
      shareFiles = false;
    }
  }
  return shareFiles;
};
const subscribe = () => () => {};
const serverFalse = () => false;
// What this browser can do, read only after hydration so the server markup matches.
const useAbility = check => useSyncExternalStore(subscribe, check, serverFalse);
const canCopyImage = () => typeof window !== 'undefined' && typeof window.ClipboardItem === 'function' && typeof navigator.clipboard?.write === 'function';

// A picture of this estimate to post or send, and a link that opens the
// calculator. Neither includes the salary or employer; the occupation and area
// appear only if the reader adds them.
export default function OddsShareCard({ forecast, result, central, level, advanced, occupation, area }) {
  const t = useTranslation();
  const canvas = useRef(null);
  const [withJob, setWithJob] = useState(false);
  const [status, setStatus] = useState('');
  const abilities = { share: useAbility(canShareFiles), copy: useAbility(canCopyImage) };
  const context = withJob ? [occupation, area].filter(Boolean).join(' · ') : '';
  const model = useMemo(() => oddsCardModel({ forecast, result, central, level, advanced, context }, t), [forecast, result, central, level, advanced, context, t]);
  const link = shareLink(level, advanced);

  useEffect(() => {
    let current = true;
    loadCardFonts().then(() => { if (current && canvas.current) drawOddsCard(canvas.current, model); });
    return () => { current = false; };
  }, [model]);
  useEffect(() => {
    if (!status) return undefined;
    const timer = setTimeout(() => setStatus(''), 4000);
    return () => clearTimeout(timer);
  }, [status]);

  const report = method => track('lottery_share', { method, wage_level: ROMAN[level], degree: advanced ? 'us_masters' : 'other', with_job: withJob ? 'yes' : 'no' });
  const image = async () => new File([await canvasBlob(drawOddsCard(canvas.current, model))], cardFileName(level, advanced), { type: 'image/png' });

  const share = async () => {
    try {
      const file = await image();
      await navigator.share({ files: [file], title: model.lottery, text: `${shareText(model, t)} ${link}` });
      report('share');
    } catch (error) {
      if (error?.name !== 'AbortError') setStatus(t('Sharing did not work. Download the image instead.'));
    }
  };
  const copyImage = async () => {
    try {
      // Safari needs the promise passed straight to ClipboardItem.
      await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': canvasBlob(drawOddsCard(canvas.current, model)) })]);
      setStatus(t('Image copied. Paste it into a post or message.'));
      report('copy_image');
    } catch {
      setStatus(t('The browser blocked copying. Download the image instead.'));
    }
  };
  const download = async () => {
    try {
      const file = await image();
      const url = URL.createObjectURL(file);
      const anchor = Object.assign(document.createElement('a'), { href: url, download: file.name });
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      report('download');
    } catch {
      setStatus(t('The image could not be created.'));
    }
  };
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${shareText(model, t)} ${link}`);
      setStatus(t('Link copied.'));
      report('copy_link');
    } catch {
      setStatus(t('The browser blocked copying. Copy the link from the address shown.'));
    }
  };

  return <section className="wage-section odds-share" aria-labelledby="odds-share-title">
    <h2 id="odds-share-title">{t("Share your estimate")}</h2>
    <p className="uscis-note">{t("A card with your chance and wage level to post or send to friends going through the lottery. It never shows your salary or employer.")}</p>
    <div className="odds-share-layout">
      <canvas ref={canvas} className="odds-share-canvas" width={1200} height={630} role="img"
        aria-label={`${model.kicker}: ${model.chance} ${model.label}. ${model.profile}${model.context ? `, ${model.context}` : ''}. ${model.range}.`} />
      <div className="odds-share-actions">
        <label className="odds-share-toggle">
          <input type="checkbox" checked={withJob} onChange={event => setWithJob(event.target.checked)} />
          <span>{t("Show the occupation and area")}</span>
        </label>
        {abilities.share && <button className="btn" type="button" onClick={share}><FiShare2 aria-hidden="true" /> {t("Share image")}</button>}
        {abilities.copy && <button className={abilities.share ? 'btn btn-secondary' : 'btn'} type="button" onClick={copyImage}><FiImage aria-hidden="true" /> {t("Copy image")}</button>}
        <button className="btn btn-secondary" type="button" onClick={download}><FiDownload aria-hidden="true" /> {t("Download image")}</button>
        <button className="btn btn-secondary" type="button" onClick={copyLink}><FiLink aria-hidden="true" /> {t("Copy link")}</button>
        <p className="wage-field-hint">{t("The link opens the calculator with your level and degree marked, so friends can compare and enter their own.")} <span className="mono odds-share-url">{link.replace(/^https:\/\//, '')}</span></p>
        <p className="odds-share-status" role="status">{status}</p>
      </div>
    </div>
  </section>;
}
