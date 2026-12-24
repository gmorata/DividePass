import { useState } from 'react';
import { Download, Monitor, Apple, Smartphone, Play, Terminal, FileDown, Loader2 } from 'lucide-react';
import { normalizeDownloads, osLabel } from '../lib/downloads';
import { isManifestUrl, downloadManifestFile } from '../lib/groupMediaUpload';
import './DownloadsList.css';

const OS_ICONS = {
  windows: Monitor,
  macos: Apple,
  android: Play,
  ios: Smartphone,
  linux: Terminal,
  other: FileDown,
};

/** Botões de download por plataforma — um por opção configurada no admin.
 * Arquivo grande (acima do teto do servidor) é salvo fatiado: o clique
 * baixa as partes e remonta o arquivo original aqui no navegador. */
export default function DownloadsList({ downloads, legacyUrl, title = 'Baixe o aplicativo' }) {
  const items = normalizeDownloads(downloads, legacyUrl);
  const [busy, setBusy] = useState(null); // índice baixando
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  if (!items.length) return null;

  const handleManifest = async (idx, url) => {
    if (busy !== null) return;
    setBusy(idx);
    setProgress(0);
    setError('');
    try {
      await downloadManifestFile(url, setProgress);
    } catch (e) {
      console.error('[download]', e);
      setError('Não consegui baixar agora. Confere sua conexão e toca de novo — se continuar, chama o suporte que a gente resolve. 💜');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="dl-list">
      {title && <span className="dl-title"><Download size={14} /> {title}</span>}
      <div className="dl-buttons">
        {items.map((d, i) => {
          const Icon = OS_ICONS[d.os] || FileDown;
          const inner = (
            <>
              <span className="dl-btn-icon"><Icon size={20} aria-hidden="true" /></span>
              <span className="dl-btn-text">
                <strong>{d.label}</strong>
                <small>{busy === i ? `Baixando… ${progress}%` : osLabel(d.os)}</small>
              </span>
              <span className="dl-btn-arrow">
                {busy === i
                  ? <Loader2 size={17} className="spin" aria-hidden="true" />
                  : <Download size={17} aria-hidden="true" />}
              </span>
            </>
          );
          return isManifestUrl(d.url) ? (
            <button
              key={`${d.os}-${i}`}
              type="button"
              className="dl-btn"
              disabled={busy !== null}
              onClick={() => handleManifest(i, d.url)}
            >
              {inner}
            </button>
          ) : (
            <a
              key={`${d.os}-${i}`}
              className="dl-btn"
              href={d.url}
              target="_blank"
              rel="noreferrer"
              download
            >
              {inner}
            </a>
          );
        })}
      </div>
      {error && <p className="dl-error">{error}</p>}
    </div>
  );
}
