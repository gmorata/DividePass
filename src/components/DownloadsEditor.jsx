import { MonitorSmartphone, Plus, Trash2 } from 'lucide-react';
import MediaUploadField from './MediaUploadField';
import { OS_OPTIONS, defaultDownloadLabel, normalizeDownloads } from '../lib/downloads';
import './DownloadsEditor.css';

/**
 * Editor dinâmico de downloads multiplataforma (admin) — Gabriel 26/12/2026:
 * lista tipo array com botão Adicionar, um item por sistema
 * (Windows/macOS/Android/iOS/Linux/Outro), cada item com seletor de
 * arquivo para upload na DividePass (bucket group-media, chunking >50 MB)
 * ou URL DividePass, e remover item. Nunca link/nome do fornecedor.
 *
 * value = [{label, os, url}] (pode vir vazio/legado); onChange(lista).
 */
export default function DownloadsEditor({ value, onChange, scopeId, legacyUrl }) {
  const items = Array.isArray(value) && value.length
    ? value
    : normalizeDownloads(value, legacyUrl);

  const update = (idx, patch) =>
    onChange(items.map((d, i) => (i === idx ? { ...d, ...patch } : d)));
  const remove = (idx) => onChange(items.filter((_, i) => i !== idx));
  const add = (os) =>
    onChange([...items, { label: defaultDownloadLabel(os), os, url: '' }]);

  const usedOs = new Set(items.map((d) => d.os));

  return (
    <div className="form-group downloads-editor">
      <label>
        <MonitorSmartphone size={16} aria-hidden /> Downloads por sistema
        {items.length > 0 && <span className="de-count">{items.length}</span>}
      </label>
      <p className="de-hint">
        Adicione um download para cada sistema. Em cada item, selecione o
        arquivo para subir para a DividePass ou cole uma URL DividePass —
        nunca link do fornecedor. O cliente vê um botão por sistema.
      </p>

      {items.length === 0 && (
        <p className="de-empty">
          Nenhum download adicionado ainda. Toque em um sistema abaixo para
          adicionar o primeiro.
        </p>
      )}

      {items.map((d, i) => (
        <div key={i} className="de-row">
          <div className="de-row-head">
            <span className="de-index" aria-hidden>{i + 1}</span>
            <select
              value={d.os || 'other'}
              aria-label={`Sistema do download ${i + 1}`}
              onChange={(e) => {
                const os = e.target.value;
                const label = !d.label || d.label === defaultDownloadLabel(d.os)
                  ? defaultDownloadLabel(os)
                  : d.label;
                update(i, { os, label });
              }}
            >
              {OS_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
            <input
              value={d.label || ''}
              aria-label={`Rótulo do botão do download ${i + 1}`}
              placeholder="Rótulo do botão (ex.: Baixar para Windows)"
              onChange={(e) => update(i, { label: e.target.value })}
            />
            <button
              type="button"
              className="de-remove"
              onClick={() => remove(i)}
              aria-label={`Remover download ${i + 1}`}
              title="Remover este download"
            >
              <Trash2 size={16} aria-hidden /> Remover
            </button>
          </div>
          <MediaUploadField
            kind="download"
            label="Arquivo — selecionar e subir para a DividePass, ou URL DividePass"
            value={d.url || ''}
            onChange={(url) => update(i, { url })}
            scopeId={scopeId}
            urlPlaceholder="…ou cole uma URL DividePass (nunca domínio do fornecedor)"
          />
        </div>
      ))}

      <div className="de-add" role="group" aria-label="Adicionar download por sistema">
        <span className="de-add-label"><Plus size={15} aria-hidden /> Adicionar download:</span>
        {OS_OPTIONS.map((o) => {
          const already = o.value !== 'other' && usedOs.has(o.value);
          return (
            <button
              key={o.value}
              type="button"
              className="de-add-btn"
              disabled={already}
              title={already ? `${o.label} já adicionado` : `Adicionar download para ${o.label}`}
              onClick={() => add(o.value)}
            >
              <Plus size={14} aria-hidden /> {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
