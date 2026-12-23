/* Link de entrega no endereço DividePass (23/12/2026).
 *
 * O cliente nunca vê/copia o link cru da entrega (domínio do fornecedor).
 * Ele vê dividepass.com/acesso/<fonte>/<id>; a página dessa rota, logada,
 * pede a resolução à Edge Function delivery-redirect, que só entrega o
 * destino ao dono da entrega (ou admin). Sem parâmetro de URL: não é
 * open redirect e não dá para enumerar entrega alheia (404 genérico).
 *
 * Fontes: 'entrega' = pulse_entregas.credential_url (delivery_link da
 * integração parceira ou link manual); 'membro' = member_credentials
 * com credential_type='link' e status='delivered'. */

export function deliveryRedirectPath(source, id) {
  if (!id || (source !== 'entrega' && source !== 'membro')) return null;
  return `/acesso/${source}/${id}`;
}

/** Endereço completo para exibir/copiar (origem atual = DividePass). */
export function deliveryRedirectUrl(source, id) {
  const path = deliveryRedirectPath(source, id);
  if (!path) return null;
  return `${window.location.origin}${path}`;
}
