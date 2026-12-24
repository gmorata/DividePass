import { supabase } from './supabase';

/* Upload de mídia do grupo (vídeo demonstrativo + arquivo de download).
 * Bucket dedicado `group-media`: NUNCA credencial aqui — só vídeo/arquivo
 * que o cliente baixa/assiste. Nome sanitizado e único, sem marca de
 * fornecedor. Progresso real via XHR na API de Storage do Supabase. */

export const GROUP_MEDIA_BUCKET = 'group-media';

/* Limite REAL do servidor (plano atual do Supabase): 52.428.800 bytes
 * (50 MB) por objeto — confirmado na config do projeto em 2026-12-24;
 * elevar exige plano pago (HTTP 402). O bucket aceita 200 MB, mas o
 * teto global do projeto manda. Download acima disso é fatiado em
 * partes de 40 MB + manifesto JSON; o clique do cliente remonta. */
export const SERVER_MAX_BYTES = 50 * 1024 * 1024;
const PART_BYTES = 40 * 1024 * 1024;

export const MEDIA_LIMITS = {
  video: {
    label: 'Vídeo demonstrativo',
    maxBytes: SERVER_MAX_BYTES, // teto do servidor (plano atual)
    accept: 'video/mp4,video/webm,.mp4,.webm',
    exts: ['mp4', 'webm'],
    hint: 'MP4 ou WebM, até 50 MB (limite do servidor; maior, cole URL do vídeo)',
  },
  download: {
    label: 'Arquivo de download (Gateway)',
    maxBytes: 100 * 1024 * 1024, // 100 MB
    accept: '.zip,.rar,.7z,.tar,.gz,.tgz,.bz2,.xz,.exe,.msi,.dmg,.pkg,.apk,.ipa,.appimage,.deb,.pdf',
    exts: ['zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'xz', 'exe', 'msi', 'dmg', 'pkg', 'apk', 'ipa', 'appimage', 'deb', 'pdf'],
    hint: 'ZIP, RAR, 7Z, TAR/GZ, instalador (Windows/Mac/Android/iOS/Linux) ou PDF, até 100 MB (acima de 50 MB vai em partes, automático)',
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

/* Content-Type SEMPRE pela extensão já validada, ignorando file.type:
 * no Windows o Chrome informa tipos fora da lista do bucket para .rar
 * (ex.: application/x-compressed, application/rar) e o Storage recusa
 * com invalid_mime_type mesmo com o bucket liberado (v1.0.123). */
const MIME_BY_EXT = {
  zip: 'application/zip',
  rar: 'application/vnd.rar',
  '7z': 'application/x-7z-compressed',
  tar: 'application/x-tar',
  gz: 'application/gzip',
  tgz: 'application/gzip',
  bz2: 'application/x-bzip2',
  xz: 'application/x-xz',
  exe: 'application/x-msdownload',
  msi: 'application/x-msdownload',
  dmg: 'application/x-apple-diskimage',
  pkg: 'application/octet-stream',
  apk: 'application/vnd.android.package-archive',
  ipa: 'application/octet-stream',
  appimage: 'application/octet-stream',
  deb: 'application/x-debian-package',
  pdf: 'application/pdf',
  mp4: 'video/mp4',
  webm: 'video/webm',
};

export function validateMediaFile(kind, file) {
  const lim = MEDIA_LIMITS[kind];
  if (!file) return 'Nenhum arquivo selecionado.';
  if (!lim.exts.includes(extOf(file.name))) {
    return `Tipo não aceito: envie ${lim.hint}.`;
  }
  if (file.size > lim.maxBytes) {
    return kind === 'video'
      ? `Vídeo muito grande (${formatBytes(file.size)}). O servidor aceita até 50 MB por arquivo — comprima o vídeo ou cole a URL dele (YouTube/Vimeo/DividePass).`
      : `Arquivo muito grande (${formatBytes(file.size)}). Limite: ${lim.hint}.`;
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

/* Manifesto de download fatiado: dividepass-download-<...>.json no bucket,
 * apontando as partes. O botão do cliente baixa as partes e remonta o
 * arquivo original no navegador (DownloadsList). */
export function isManifestUrl(url) {
  return /dividepass-download-[^/]*\.json(\?|$)/i.test(String(url || ''));
}

function storageBase() {
  return import.meta.env.VITE_SUPABASE_URL
    || 'https://lasoouwboxspstqvjbsv.supabase.co';
}

async function uploadBlob(path, blob, contentType, kind, onBytes) {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData?.session?.access_token;
  if (!token) throw new Error('Sessão expirada — faça login de novo para enviar.');
  const apikey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
  await new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${storageBase()}/storage/v1/object/${GROUP_MEDIA_BUCKET}/${path}`);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    if (apikey) xhr.setRequestHeader('apikey', apikey);
    xhr.setRequestHeader('x-upsert', 'false');
    xhr.setRequestHeader('Content-Type', contentType);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onBytes) onBytes(e.loaded);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      let msg = `Falha no envio (HTTP ${xhr.status}).`;
      try {
        const body = JSON.parse(xhr.responseText || '{}');
        if (/bucket.*not found/i.test(body.message || '')) {
          msg = 'Bucket group-media ainda não criado — aplicar group-media-storage.sql.';
        } else if (/exceeded the maximum allowed size|payload too large|entity too large/i.test(body.message || '')) {
          msg = 'Arquivo acima do limite do servidor (50 MB por arquivo no plano atual). '
            + 'Download grande é fatiado automaticamente — se viu este erro, recarregue a página (versão nova) e tente de novo; '
            + 'vídeo acima de 50 MB precisa comprimir ou ir por URL.';
        } else if (/mime|invalid.*type/i.test(body.message || '')) {
          msg = `Tipo não aceito pelo servidor: envie ${MEDIA_LIMITS[kind].hint}.`;
        } else if (xhr.status === 403) {
          msg = 'Sem permissão para enviar (só admin/dono do grupo).';
        } else if (body.message) msg = body.message;
      } catch { /* mantém msg */ }
      reject(new Error(msg));
    };
    xhr.onerror = () => reject(new Error('Falha de rede durante o envio. Tente de novo.'));
    xhr.send(blob);
  });
}

/**
 * Envia com progresso (0–100). Resolve { path, url, name, size }.
 * Download acima do teto do servidor (50 MB) vai fatiado em partes de
 * 40 MB + manifesto; a URL salva é a do manifesto e o cliente remonta.
 */
export async function uploadGroupMedia(kind, file, { scopeId, onProgress } = {}) {
  const err = validateMediaFile(kind, file);
  if (err) throw new Error(err);
  const ext = extOf(file.name);
  const contentType = MIME_BY_EXT[ext] || file.type || 'application/octet-stream';

  if (kind !== 'download' || file.size <= SERVER_MAX_BYTES) {
    const path = mediaPath(kind, file, scopeId);
    await uploadBlob(path, file, contentType, kind, (loaded) => {
      if (onProgress && file.size) onProgress(Math.round((loaded / file.size) * 100));
    });
    return { path, url: publicMediaUrl(path), name: file.name, size: file.size };
  }

  // Fatiado: partes sequenciais, progresso pelo total enviado.
  const scope = String(scopeId || 'grupo').replace(/[^a-zA-Z0-9-]/g, '').slice(0, 36) || 'grupo';
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const totalParts = Math.ceil(file.size / PART_BYTES);
  const partUrls = [];
  let sentBefore = 0;
  for (let i = 0; i < totalParts; i += 1) {
    const part = file.slice(i * PART_BYTES, Math.min(file.size, (i + 1) * PART_BYTES));
    const partPath = `${scope}/dividepass-download-${stamp}.part${String(i + 1).padStart(3, '0')}`;
    // eslint-disable-next-line no-await-in-loop
    await uploadBlob(partPath, part, 'application/octet-stream', kind, (loaded) => {
      if (onProgress) onProgress(Math.min(99, Math.round(((sentBefore + loaded) / file.size) * 100)));
    });
    sentBefore += part.size;
    partUrls.push(publicMediaUrl(partPath));
  }
  const manifest = {
    dividepassManifest: 1,
    name: `dividepass-download.${ext}`,
    ext,
    size: file.size,
    parts: partUrls,
  };
  const manifestPath = `${scope}/dividepass-download-${stamp}.json`;
  await uploadBlob(
    manifestPath,
    new Blob([JSON.stringify(manifest)], { type: 'application/json' }),
    'application/json',
    kind,
    null,
  );
  if (onProgress) onProgress(100);
  return { path: manifestPath, url: publicMediaUrl(manifestPath), name: file.name, size: file.size, parts: totalParts };
}

/** Baixa um download fatiado e remonta o arquivo original no navegador. */
export async function downloadManifestFile(url, onProgress) {
  let res;
  try { res = await fetch(url); }
  catch { throw new Error('Não consegui baixar agora. Confere sua conexão e tenta de novo.'); }
  if (!res.ok) throw new Error('Não foi possível preparar o download. Tente de novo.');
  const manifest = await res.json();
  if (!manifest?.dividepassManifest || !Array.isArray(manifest.parts) || !manifest.parts.length) {
    throw new Error('Arquivo de download inválido. Fale com o suporte.');
  }
  const blobs = [];
  let got = 0;
  for (const partUrl of manifest.parts) {
    // eslint-disable-next-line no-await-in-loop
    let partRes;
    try { partRes = await fetch(partUrl); }
    catch { throw new Error('Não consegui baixar agora. Confere sua conexão e tenta de novo.'); }
    if (!partRes.ok) throw new Error('Falha ao baixar uma parte do arquivo. Tente de novo.');
    // eslint-disable-next-line no-await-in-loop
    const blob = await partRes.blob();
    blobs.push(blob);
    got += blob.size;
    if (onProgress && manifest.size) onProgress(Math.min(100, Math.round((got / manifest.size) * 100)));
  }
  const whole = new Blob(blobs, { type: MIME_BY_EXT[manifest.ext] || 'application/octet-stream' });
  const objectUrl = URL.createObjectURL(whole);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = manifest.name || `dividepass-download.${manifest.ext || 'bin'}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
}

export async function removeGroupMedia(path) {
  if (!path) return;
  const paths = [path];
  if (/dividepass-download-[^/]*\.json$/i.test(path)) {
    try {
      const res = await fetch(publicMediaUrl(path));
      if (res.ok) {
        const manifest = await res.json();
        (manifest.parts || []).forEach((u) => {
          const partPath = pathFromMediaUrl(u);
          if (partPath) paths.push(partPath);
        });
      }
    } catch { /* remove só o manifesto */ }
  }
  await supabase.storage.from(GROUP_MEDIA_BUCKET).remove(paths);
}

/* Extrai o path interno de uma URL pública do bucket (para remover/trocar). */
export function pathFromMediaUrl(url) {
  const marker = `/storage/v1/object/public/${GROUP_MEDIA_BUCKET}/`;
  const i = String(url || '').indexOf(marker);
  return i >= 0 ? decodeURIComponent(String(url).slice(i + marker.length)) : null;
}
