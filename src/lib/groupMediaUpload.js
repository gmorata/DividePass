import { supabase } from './supabase';

/* Upload de mídia do grupo (vídeo demonstrativo + arquivo de download).
 * Bucket dedicado `group-media`: NUNCA credencial aqui — só vídeo/arquivo
 * que o cliente baixa/assiste. Nome sanitizado e único, sem marca de
 * fornecedor. Progresso real via XHR na API de Storage do Supabase. */

export const GROUP_MEDIA_BUCKET = 'group-media';

export const MEDIA_LIMITS = {
  video: {
    label: 'Vídeo demonstrativo',
    maxBytes: 200 * 1024 * 1024, // 200 MB
    accept: 'video/mp4,video/webm,.mp4,.webm',
    exts: ['mp4', 'webm'],
    hint: 'MP4 ou WebM, até 200 MB',
  },
  download: {
    label: 'Arquivo de download (Gateway)',
    maxBytes: 100 * 1024 * 1024, // 100 MB
    accept: '.zip,.exe,.msi,.dmg,.pkg,.apk,.ipa,.appimage,.deb,.pdf,.tar,.gz',
    exts: ['zip', 'exe', 'msi', 'dmg', 'pkg', 'apk', 'ipa', 'appimage', 'deb', 'pdf', 'tar', 'gz'],
    hint: 'ZIP, instalador (Windows/Mac/Android/iOS/Linux) ou PDF, até 100 MB',
  },
};

export function formatBytes(bytes) {
  if (!bytes && bytes !== 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function extOf(name) {
  return String(name || '').split('.').pop().toLowerCase();
}

export function validateMediaFile(kind, file) {
  const lim = MEDIA_LIMITS[kind];
  if (!file) return 'Nenhum arquivo selecionado.';
  if (!lim.exts.includes(extOf(file.name))) {
    return `Tipo não aceito: envie ${lim.hint}.`;
  }
  if (file.size > lim.maxBytes) {
    return `Arquivo muito grande (${formatBytes(file.size)}). Limite: ${lim.hint}.`;
  }
  if (file.size === 0) return 'Arquivo vazio.';
  return null;
}

/* Nome único e limpo: dividepass-<kind>-<timestamp>-<aleatório>.<ext>
 * Não preserva o nome original (evita marca de fornecedor no link). */
export function mediaPath(kind, file, scopeId) {
  const ext = extOf(file.name);
  const rand = Math.random().toString(36).slice(2, 10);
  const scope = String(scopeId || 'grupo').replace(/[^a-zA-Z0-9-]/g, '').slice(0, 36) || 'grupo';
  return `${scope}/dividepass-${kind}-${Date.now()}-${rand}.${ext}`;
}

export function publicMediaUrl(path) {
  const { data } = supabase.storage.from(GROUP_MEDIA_BUCKET).getPublicUrl(path);
  return data?.publicUrl || '';
}

/**
 * Envia com progresso (0–100). Resolve { path, url, name, size }.
 * Rejeita com mensagem clara (bucket ausente, sem permissão, rede).
 */
export async function uploadGroupMedia(kind, file, { scopeId, onProgress } = {}) {
  const err = validateMediaFile(kind, file);
  if (err) throw new Error(err);

  const path = mediaPath(kind, file, scopeId);
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData?.session?.access_token;
  if (!token) throw new Error('Sessão expirada — faça login de novo para enviar.');

  const base = import.meta.env.VITE_SUPABASE_URL
    || 'https://lasoouwboxspstqvjbsv.supabase.co';
  const apikey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

  await new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${base}/storage/v1/object/${GROUP_MEDIA_BUCKET}/${path}`);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    if (apikey) xhr.setRequestHeader('apikey', apikey);
    xhr.setRequestHeader('x-upsert', 'false');
    if (file.type) xhr.setRequestHeader('Content-Type', file.type);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) {
        onProgress(Math.round((e.loaded / e.total) * 100));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      let msg = `Falha no envio (HTTP ${xhr.status}).`;
      try {
        const body = JSON.parse(xhr.responseText || '{}');
        if (/bucket.*not found/i.test(body.message || '')) {
          msg = 'Bucket group-media ainda não criado — aplicar group-media-storage.sql.';
        } else if (xhr.status === 403) {
          msg = 'Sem permissão para enviar (só admin/dono do grupo).';
        } else if (body.message) msg = body.message;
      } catch { /* mantém msg */ }
      reject(new Error(msg));
    };
    xhr.onerror = () => reject(new Error('Falha de rede durante o envio. Tente de novo.'));
    xhr.send(file);
  });

  return { path, url: publicMediaUrl(path), name: file.name, size: file.size };
}

export async function removeGroupMedia(path) {
  if (!path) return;
  await supabase.storage.from(GROUP_MEDIA_BUCKET).remove([path]);
}

/* Extrai o path interno de uma URL pública do bucket (para remover/trocar). */
export function pathFromMediaUrl(url) {
  const marker = `/storage/v1/object/public/${GROUP_MEDIA_BUCKET}/`;
  const i = String(url || '').indexOf(marker);
  return i >= 0 ? decodeURIComponent(String(url).slice(i + marker.length)) : null;
}
