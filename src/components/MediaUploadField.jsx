import { useRef, useState } from 'react';
import { Upload, Trash2, FileDown, PlayCircle, Loader2 } from 'lucide-react';
import {
  MEDIA_LIMITS, formatBytes, uploadGroupMedia, removeGroupMedia, pathFromMediaUrl,
} from '../lib/groupMediaUpload';
import './MediaUploadField.css';

/**
 * Campo de mídia do grupo: SUBIR arquivo (vídeo/download) OU colar URL
 * externa (YouTube/Vimeo/URL DividePass). Preview, progresso, trocar/remover.
 * value = URL final salva no grupo/membro; onChange(url).
 */
export default function MediaUploadField({
  kind = 'video', label, value, onChange, scopeId, urlPlaceholder,
}) {
  const lim = MEDIA_LIMITS[kind];
  const inputRef = useRef(null);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState('');
  const [fileInfo, setFileInfo] = useState(null); // {name,size} do último upload

  const uploading = progress !== null;
  const isUploaded = !!pathFromMediaUrl(value);
  const isVideoFile = kind === 'video' && /\.(mp4|webm)(\?|$)/i.test(value || '');

  const handleFile = async (file) => {
    if (!file) return;
    setError('');
    setProgress(0);
    try {
      const oldPath = pathFromMediaUrl(value);
      const res = await uploadGroupMedia(kind, file, {
        scopeId, onProgress: setProgress,
      });
      if (oldPath && oldPath !== res.path) removeGroupMedia(oldPath).catch(() => {});
      setFileInfo({ name: res.name, size: res.size });
      onChange(res.url);
    } catch (e) {
      setError(e.message || 'Falha no envio.');
    } finally {
      setProgress(null);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const handleRemove = async () => {
    const path = pathFromMediaUrl(value);
    if (path) removeGroupMedia(path).catch(() => {});
    setFileInfo(null);
    onChange('');
  };

  return (
    <div className="form-group media-upload-field">
      <label>{label || lim.label}</label>

      <div className="muf-row">
        <button
          type="button"
          className="btn btn-outline btn-sm muf-select"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
        >
          {uploading
            ? <><Loader2 size={15} className="spin" /> Enviando para a DividePass… {progress}%</>
            : <><Upload size={15} /> {value ? 'Trocar arquivo' : 'Selecionar arquivo e subir'}</>}
        </button>
        <span className="muf-hint">{lim.hint}</span>
        <input
          ref={inputRef}
          type="file"
          accept={lim.accept}
          hidden
          onChange={(e) => handleFile(e.target.files?.[0])}
        />
      </div>

      {uploading && (
        <div className="muf-progress" role="progressbar" aria-valuenow={progress} aria-valuemin="0" aria-valuemax="100">
          <div className="muf-progress-bar" style={{ width: `${progress}%` }} />
        </div>
      )}
      {error && <p className="muf-error">{error}</p>}

      {value && !uploading && (
        <div className="muf-current">
          {isVideoFile ? (
            <video className="muf-video" src={value} controls preload="metadata" />
          ) : kind === 'video' ? (
            <span className="muf-file"><PlayCircle size={16} /> Vídeo por URL externa</span>
          ) : (
            <span className="muf-file">
              <FileDown size={16} />
              {fileInfo?.name || decodeURIComponent(String(value).split('/').pop() || 'arquivo')}
              {fileInfo?.size ? ` · ${formatBytes(fileInfo.size)}` : ''}
            </span>
          )}
          <button type="button" className="btn btn-outline btn-sm muf-remove" onClick={handleRemove}>
            <Trash2 size={14} /> Remover
          </button>
        </div>
      )}

      <input
        value={isUploaded ? '' : (value || '')}
        onChange={(e) => { setFileInfo(null); onChange(e.target.value); }}
        placeholder={urlPlaceholder || '…ou cole uma URL (YouTube/Vimeo/DividePass)'}
        disabled={uploading}
      />
      {isUploaded && <small className="field-hint">Arquivo enviado para a DividePass — o link acima fica vazio de propósito.</small>}
    </div>
  );
}
