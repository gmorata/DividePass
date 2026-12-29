import { credentialMode } from './credentialMode';
import { groupPriceSuffix } from './subscriptionCycles';

/* Compartilhar grupo (pedido do dono, 24/12/2026).
 *
 * O link é PÚBLICO (/grupo/:slug): quem recebe vê logo, preço e vagas e
 * decide sem precisar logar; o login só é pedido no checkout. Nunca entra
 * no texto/link: credencial, e-mail do dono, chave Pix ou nome de
 * fornecedor — só plataforma, preço e vagas/prazo. "Compra definitiva,
 * sem garantia/reembolso" NÃO entra no texto compartilhado (pedido do
 * Gabriel, 29/12/2026): isso se explica na página e no checkout. */

export function groupShareUrl(group, siteUrl) {
  const base = String(siteUrl || 'https://dividepass.com').replace(/\/$/, '');
  return `${base}/grupo/${group?.slug || group?.id}`;
}

export function buildGroupShare({ group, service, spots, siteUrl }) {
  const platform = service?.full_name || service?.name || group?.name || 'DividePass';
  const price = Number(group?.price_per_slot) || 0;
  const mode = credentialMode(group);
  // Individual não é "por perfil": credencial só da pessoa.
  const suffix = mode === 'individual'
    ? groupPriceSuffix(group).replace(' por perfil', '')
    : groupPriceSuffix(group);
  const priceLabel = `R$ ${price.toFixed(2).replace('.', ',')}${suffix}`;

  let detail;
  if (mode === 'individual') {
    detail = 'Via Parceiro: credencial só sua, entregue em até 48h úteis (não é imediato)';
  } else if (spots === Infinity) {
    detail = 'grupo compartilhado com vagas abertas';
  } else if (spots > 0) {
    detail = spots === 1
      ? 'só 1 vaga neste grupo compartilhado'
      : `só ${spots} vagas neste grupo compartilhado`;
  } else {
    detail = 'grupo compartilhado esgotado no momento';
  }

  return {
    title: `${platform} na DividePass`,
    text: `${platform} na DividePass por ${priceLabel} — ${detail}.`,
    url: groupShareUrl(group, siteUrl),
  };
}

/* Web Share nativo do celular; sem suporte (ou se a pessoa fechar a folha
 * de compartilhamento), copia o link. Retorna 'shared' | 'copied' | 'error'
 * para a tela mostrar o toast "Link copiado" só quando copiou mesmo. */
export async function shareGroupLink(payload) {
  if (typeof navigator !== 'undefined' && navigator.share) {
    try {
      await navigator.share(payload);
      return 'shared';
    } catch (err) {
      if (err?.name === 'AbortError') return 'cancelled';
      // Cai para copiar o link abaixo.
    }
  }
  try {
    await navigator.clipboard.writeText(payload.url);
    return 'copied';
  } catch {
    return 'error';
  }
}
