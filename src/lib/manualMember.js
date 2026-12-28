/**
 * Membro manual (negociação interna / troca após estorno).
 *
 * Dois modos de saída, escolhidos pelo admin ao adicionar:
 *  - 'manual_only' (padrão): NUNCA é removido pela sincronização nem por
 *    vencimento — só sai quando o admin clicar em remover manualmente.
 *    A validade combinada (`manual_until`) é só referência/alerta.
 *  - 'auto_remove': o admin programou a autoexclusão (`manual_auto_remove_at`);
 *    ao chegar a data, o executor inativa assinatura+membro preservando
 *    histórico, a vaga libera e a contagem cai.
 */

export const MANUAL_EXIT_MODES = [
  { id: 'manual_only', label: 'Só sai manualmente' },
  { id: 'auto_remove', label: 'Autoexcluir em…' },
];

export const MANUAL_REASONS = [
  { id: 'negociacao_interna', label: 'Negociação interna' },
  { id: 'troca_apos_estorno', label: 'Troca após estorno' },
  { id: 'cortesia', label: 'Cortesia' },
  { id: 'outro', label: 'Outro' },
];

export function manualExitMode(sub) {
  return sub?.manual_exit_mode === 'auto_remove' ? 'auto_remove' : 'manual_only';
}

export function manualBadgeLabel(sub) {
  if (manualExitMode(sub) === 'auto_remove' && sub?.manual_auto_remove_at) {
    const d = new Date(sub.manual_auto_remove_at);
    if (!Number.isNaN(d.getTime())) {
      return `Manual · autoexclui em ${d.toLocaleDateString('pt-BR')}`;
    }
  }
  return 'Manual · só sai manualmente';
}

export function isManualSubscription(sub) {
  return sub?.source === 'manual' || sub?.gateway === 'manual';
}

/** Validade combinada já passou? Só para alerta no admin. */
export function manualUntilPassed(sub, now = Date.now()) {
  if (!isManualSubscription(sub) || !sub?.manual_until) return false;
  const t = new Date(sub.manual_until).getTime();
  return !Number.isNaN(t) && t < now;
}

export function manualValidityLabel(sub) {
  if (!sub?.manual_until) return 'Sem validade combinada';
  const d = new Date(sub.manual_until);
  if (Number.isNaN(d.getTime())) return 'Sem validade combinada';
  const data = d.toLocaleDateString('pt-BR');
  return manualUntilPassed(sub)
    ? `Validade combinada vencida em ${data} — revisar`
    : `Validade combinada até ${data}`;
}

/** Payload da assinatura manual: sem cobrança, sem recorrência, sem datas. */
export function manualSubscriptionPayload({ userId, group, adminId, manualUntil, exitMode = 'manual_only', autoRemoveAt = null }) {
  const now = new Date().toISOString();
  return {
    user_id: userId,
    group_id: group.id,
    service_id: group.service_id,
    status: 'active',
    billing_cycle: group.billing_cycle || 'monthly',
    amount: 0,
    gateway: 'manual',
    gateway_subscription_id: null,
    gateway_status: null,
    payment_method: 'manual',
    billing_status: 'active',
    next_charge_at: null,
    renewal_due_at: null,
    expires_at: null,
    retry_count: 0,
    last_charge_at: null,
    started_at: now,
    source: 'manual',
    manual_until: exitMode === 'auto_remove' ? null : (manualUntil || null),
    manual_exit_mode: exitMode === 'auto_remove' ? 'auto_remove' : 'manual_only',
    manual_auto_remove_at: exitMode === 'auto_remove' ? (autoRemoveAt || null) : null,
    manual_added_by: adminId || null,
    manual_added_at: now,
    updated_at: now,
  };
}
