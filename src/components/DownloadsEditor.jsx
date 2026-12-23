import { Plus, Trash2 } from 'lucide-react';
import MediaUploadField from './MediaUploadField';
import { OS_OPTIONS, defaultDownloadLabel, normalizeDownloads } from '../lib/downloads';
import './DownloadsEditor.css';

/**
 * Editor dinâmico de downloads por plataforma (admin).
 * Adicionar/remover opções; cada uma tem rótulo, sistema e arquivo
 * (upload no bucket DividePass) ou URL nossa. Nunca link do fornecedor.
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

  return (
    <div className="form-group downloads-editor">
      <label>Downloads por plataforma (Mac, Windows, Android, iOS…)</label>
      <p className="de-hint">
        Um botão para cada opção, na página do grupo e na entrega do cliente.
        Suba o arquivo aqui ou cole uma URL DividePass — nunca link do fornecedor.
      </p>

      {items.map((d, i) => (
        <div key={i} className="de-row">
          <div className="de-row-head">
            <select
              value={d.os || 'other'}
              aria-label="Sistema"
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
              aria-label="Rótulo do botão"
              placeholder="Rótulo do botão (ex.: Baixar para Windows)"
              onChange={(e) => update(i, { label: e.target.value })}
            />
            <button
              type="button"
              className="btn btn-outline btn-sm de-remove"
              onClick={() => remove(i)}
              aria-label="Remover esta opção de download"
              title="Remover"
            >
              <Trash2 size={14} />
            </button>
          </div>
          <MediaUploadField
            kind="download"
            label="Arquivo — subir ou URL DividePass"
            value={d.url || ''}
            onChange={(url) => update(i, { url })}
            scopeId={scopeId}
            urlPlaceholder="nunca domínio do fornecedor"
          />
        </div>
      ))}

      <div className="de-add">
        {OS_OPTIONS.filter((o) => o.value !== 'other').map((o) => (
          <button key={o.value} type="button" className="btn btn-outline btn-sm" onClick={() => add(o.value)}>
            <Plus size={14} /> {o.label}
          </button>
        ))}
        <button type="button" className="btn btn-outline btn-sm" onClick={() => add('other')}>
          <Plus size={14} /> Outro
        </button>
      </div>
    </div>
  );
}
