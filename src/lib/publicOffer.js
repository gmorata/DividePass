/**
 * OFERTA PÚBLICA — o que a vitrine sem login pode afirmar.
 *
 * Diagnóstico 31/12/2026: a home pública mostrava "Lista de espera" em
 * tudo porque a query de grupos pedia `credential_mode`, coluna sem
 * GRANT para o papel `anon` — o PostgREST devolve 42501 para a query
 * INTEIRA, `groups` ficava [] e todo cartão caía no estado de espera,
 * mesmo com dezenas de grupos abertos/aprovados/públicos no banco.
 *
 * Regras daqui:
 *  - só colunas com grant anon entram no select público (conferido
 *    coluna a coluna contra o banco real em 31/12/2026);
 *  - Via Parceiro é detectado pela tag legada, como em
 *    `lib/credentialMode.js` quando `credential_mode` não vem;
 *  - preço do cartão = menor `price_per_slot` entre grupos VENDÁVEIS
 *    (aberto/formando, aprovado, público, sem tag Esgotado e — no
 *    compartilhado — com vaga livre descontando active E pending);
 *  - vaga nunca é inventada: sem teto conhecido, não mostra número.
 */

/** Colunas de `groups` legíveis sem login (grant anon). Não adicionar
 *  `credential_mode`, `featured_order` nem `photo_url`: sem grant, um
 *  campo desses derruba a query pública inteira (42501). */
export const PUBLIC_GROUP_SELECT =
  'id, service_id, status, approval_status, max_size, has_slot_limit, ' +
  'price_per_slot, entrance_fee, has_entrance_fee, billing_cycle, tags, ' +
  'members:group_members(status)';

const temTag = (group, tag) =>
  (Array.isArray(group?.tags) ? group.tags : []).some(
    (t) => String(t || '').trim().toLowerCase() === tag
  );

/** Acesso individual Via Parceiro (tag legada; `credential_mode` não é
 *  legível sem login). Grupo logado pode trazer o campo — ele manda. */
export function isIndividualPublic(group) {
  if (group?.credential_mode === 'individual') return true;
  if (group?.credential_mode === 'shared') return false;
  return temTag(group, 'via parceiro');
}

/** Sem estoque: aparece como Esgotado, não vende. */
export function isEsgotadoPublic(group) {
  return temTag(group, 'esgotado');
}

/**
 * Vagas livres de um grupo compartilhado, ou null quando não dá para
 * afirmar número (Via Parceiro, sem limite de vagas ou sem teto).
 * Pending segura a vaga: quem está pagando não pode ver a última vaga
 * anunciada para outra pessoa.
 */
export function vagasLivresPublicas(group, service) {
  if (!group || isIndividualPublic(group)) return null;
  if (group.has_slot_limit === false) return null;
  const maxSize = group.max_size || service?.max_group_size;
  if (!maxSize) return null;
  const ocupadas = (group.members || []).filter(
    (m) => m.status === 'active' || m.status === 'pending'
  ).length;
  return Math.max(0, maxSize - ocupadas);
}

/** Grupo que a vitrine pode vender agora. */
export function grupoVendavelPublico(group, service) {
  if (!group) return false;
  if (!['open', 'forming'].includes(group.status)) return false;
  if (group.approval_status && group.approval_status !== 'approved') return false;
  if (group.visibility && group.visibility !== 'public') return false;
  if (isEsgotadoPublic(group)) return false;
  if (!(Number(group.price_per_slot) > 0)) return false;
  const vagas = vagasLivresPublicas(group, service);
  return vagas === null || vagas > 0;
}

/**
 * Resumo da oferta de uma plataforma para cartão/carrossel/página —
 * a MESMA conta nos três lugares, para o preço não divergir.
 *
 * @returns {null | {
 *   preco: number,            // menor preço entre os vendáveis
 *   vagas: number,            // vagas livres somadas (compartilhados)
 *   parceiro: boolean,        // o grupo mais barato é Via Parceiro
 *   entrada: number,          // taxa de entrada do grupo mais barato
 *   ciclo: string,            // billing_cycle do grupo mais barato
 *   vendaveis: number,        // quantos grupos vendáveis
 * }}
 * null = nenhum grupo vendável (quem chama decide Esgotado × espera).
 */
export function ofertaPublica(groups, service) {
  const vendaveis = (groups || []).filter((g) => grupoVendavelPublico(g, service));
  if (!vendaveis.length) return null;

  const maisBarato = vendaveis.reduce((a, b) =>
    Number(b.price_per_slot) < Number(a.price_per_slot) ? b : a
  );

  const vagas = vendaveis.reduce((acc, g) => {
    const v = vagasLivresPublicas(g, service);
    return acc + (v === null ? 0 : v);
  }, 0);

  return {
    preco: Number(maisBarato.price_per_slot),
    vagas,
    parceiro: isIndividualPublic(maisBarato),
    entrada: maisBarato.has_entrance_fee ? Number(maisBarato.entrance_fee) || 0 : 0,
    ciclo: maisBarato.billing_cycle || 'monthly',
    vendaveis: vendaveis.length,
  };
}
