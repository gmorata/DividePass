/**
 * Grupos em destaque do dashboard — escolha MANUAL do admin.
 *
 * Só entra quem o admin ligou em `groups.featured_in_slide`
 * (Admin > Grupos > Destacar). Nada de automático: grupo desconhecido
 * não aparece nos slides nem na seção "Grupos em destaque".
 * Ordem: `featured_order` (menor primeiro); sem ordem, alfabética.
 */
export function featuredGroups(groups = []) {
  return (groups || [])
    .filter((g) => g?.featured_in_slide === true)
    .filter((g) => g.approval_status !== 'pending' && g.approval_status !== 'rejected')
    .filter((g) => !g.status || ['open', 'forming'].includes(g.status))
    .slice()
    .sort((a, b) => {
      const oa = Number.isFinite(Number(a.featured_order)) && a.featured_order != null ? Number(a.featured_order) : 9999;
      const ob = Number.isFinite(Number(b.featured_order)) && b.featured_order != null ? Number(b.featured_order) : 9999;
      if (oa !== ob) return oa - ob;
      return String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR');
    });
}
