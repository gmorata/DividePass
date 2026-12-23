import { Download, Monitor, Apple, Smartphone, Play, Terminal, FileDown } from 'lucide-react';
import { normalizeDownloads, osLabel } from '../lib/downloads';
import './DownloadsList.css';

const OS_ICONS = {
  windows: Monitor,
  macos: Apple,
  android: Play,
  ios: Smartphone,
  linux: Terminal,
  other: FileDown,
};

/** Botões de download por plataforma — um por opção configurada no admin. */
export default function DownloadsList({ downloads, legacyUrl, title = 'Baixe o aplicativo' }) {
  const items = normalizeDownloads(downloads, legacyUrl);
  if (!items.length) return null;
  return (
    <div className="dl-list">
      {title && <span className="dl-title"><Download size={14} /> {title}</span>}
      <div className="dl-buttons">
        {items.map((d, i) => {
          const Icon = OS_ICONS[d.os] || FileDown;
          return (
            <a
              key={`${d.os}-${i}`}
              className="dl-btn"
              href={d.url}
              target="_blank"
              rel="noreferrer"
              download
            >
              <Icon size={17} aria-hidden="true" />
              <span className="dl-btn-text">
                <strong>{d.label}</strong>
                <small>{osLabel(d.os)}</small>
              </span>
              <Download size={15} aria-hidden="true" />
            </a>
          );
        })}
      </div>
    </div>
  );
}
