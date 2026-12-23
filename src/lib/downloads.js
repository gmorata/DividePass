/* Downloads dinâmicos por plataforma (Mac, Windows, Android, iOS…).
 *
 * O admin monta a lista no painel (rótulo + sistema + arquivo/URL) e o
 * cliente vê um botão por opção na página do grupo e na entrega.
 * Formato salvo (jsonb `downloads`): [{ label, os, url }]
 *
 * Regra permanente: URL sempre DividePass (upload no bucket group-media ou
 * endereço nosso) — nunca link/domínio do fornecedor parceiro.
 */

export const OS_OPTIONS = [
  { value: 'windows', label: 'Windows' },
  { value: 'macos', label: 'macOS' },
  { value: 'android', label: 'Android' },
  { value: 'ios', label: 'iOS' },
  { value: 'linux', label: 'Linux' },
  { value: 'other', label: 'Outro' },
];

export function osLabel(os) {
  return OS_OPTIONS.find((o) => o.value === os)?.label || 'Outro';
}

export function defaultDownloadLabel(os) {
  return os && os !== 'other' ? `Baixar para ${osLabel(os)}` : 'Baixar arquivo';
}

/** Normaliza qualquer formato salvo + o download_url legado (um arquivo só). */
export function normalizeDownloads(raw, legacyUrl) {
  const list = Array.isArray(raw) ? raw : [];
  const items = list
    .filter((d) => d && typeof d === 'object' && String(d.url || '').trim())
    .map((d) => ({
      label: String(d.label || '').trim() || defaultDownloadLabel(d.os),
      os: OS_OPTIONS.some((o) => o.value === d.os) ? d.os : 'other',
      url: String(d.url).trim(),
    }));
  if (!items.length && legacyUrl && String(legacyUrl).trim()) {
    items.push({ label: 'Baixar Gateway', os: 'other', url: String(legacyUrl).trim() });
  }
  return items;
}

/** Lista pronta para salvar: só itens com URL, rótulo preenchido. */
export function cleanDownloads(list) {
  return normalizeDownloads(list, null);
}

/**
 * Plataforma é a base; o grupo complementa e sobrescreve por sistema.
 * Ex.: plataforma tem Windows+macOS, grupo troca o Windows e adiciona
 * Android → cliente vê Windows (do grupo), macOS (plataforma), Android.
 */
export function mergeDownloads(platformDownloads, groupDownloads, legacyGroupUrl) {
  const base = normalizeDownloads(platformDownloads, null);
  const over = normalizeDownloads(groupDownloads, legacyGroupUrl);
  if (!over.length) return base;
  if (!base.length) return over;
  const byOs = new Map(base.map((d) => [d.os, d]));
  over.forEach((d) => byOs.set(d.os, d));
  const order = OS_OPTIONS.map((o) => o.value);
  return [...byOs.values()].sort((a, b) => order.indexOf(a.os) - order.indexOf(b.os));
}
