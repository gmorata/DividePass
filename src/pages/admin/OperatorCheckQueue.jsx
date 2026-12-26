import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  BadgeCheck,
  CheckCircle2,
  Clock3,
  KeyRound,
  RefreshCw,
  Undo2,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { credentialMode } from '../../lib/credentialMode';
import './OperatorCheckQueue.css';

/* Fila "Pagamentos / novos ingressos para conferir".
 *
 * O item mais importante do painel para o operador: cliente pagou e
 * ingressou no grupo — ele precisa VER isso, saber qual grupo/plataforma,
 * conferir se a credencial/entrega está certa e dar o OK. O OK persiste em
 * payments.operator_checked_at/by (migration operator-check-migration.sql);
 * sem a migration a fila aparece, mas o botão avisa em vez de fingir que
 * salvou. Janela de 30 dias: ingresso novo não some da fila no dia
 * seguinte, e histórico antigo não inunda o painel. */

const WINDOW_DAYS = 30;
const PAGE = 5;

function formatCurrency(value) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
    .format(Number(value) || 0);
}

function formatRelativeTime(dateStr) {
  if (!dateStr) return '';
  const diff = Math.floor((Date.now() - new Date(dateStr)) / 1000);
  if (diff < 60) return 'agora mesmo';
  if (diff < 3600) return `há ${Math.floor(diff / 60)}min`;
  if (diff < 86400) return `há ${Math.floor(diff / 3600)}h`;
  if (diff < 604800) return `há ${Math.floor(diff / 86400)}d`;
  return new Date(dateStr).toLocaleDateString('pt-BR');
}

function formatDateTime(dateStr) {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleString('pt-BR', {
    day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
  });
}

const BASE_SELECT = `
  id, amount, method, gateway, paid_at, created_at, payment_type,
  user_id, group_id, subscription_id,
  user:user_id (id, name, email),
  group:group_id (id, name, credential_mode, tags, is_official,
    service:service_id (id, name))
`;

async function loadPayments(sinceIso) {
  const query = (select) => supabase
    .from('payments')
    .select(select)
    .eq('status', 'paid')
    .gte('created_at', sinceIso)
    .order('created_at', { ascending: false })
    .limit(100);

  // 1) Completo, com quem conferiu. 2) Sem o embed do conferente (FK ainda
  //    não aplicada). 3) Sem as colunas: migration pendente.
  let res = await query(`${BASE_SELECT},
    operator_checked_at, operator_checked_by,
    checker:operator_checked_by (id, name, email)`);
  if (!res.error) return { rows: res.data || [], migrationPending: false };

  res = await query(`${BASE_SELECT}, operator_checked_at, operator_checked_by`);
  if (!res.error) return { rows: res.data || [], migrationPending: false };

  res = await query(BASE_SELECT);
  if (res.error) throw new Error(res.error.message);
  return { rows: res.data || [], migrationPending: true };
}

/* Status da credencial/entrega SEM ler valor de credencial: só existência
 * e status. Via Parceiro: member_credentials/pulse_entregas. Compartilhado:
 * vínculo ativo no grupo = acesso liberado. */
function deliveryStatus(payment, ctx) {
  const mode = credentialMode(payment.group);
  const key = `${payment.group_id}:${payment.user_id}`;
  if (mode === 'individual') {
    const cred = ctx.memberCreds.get(key);
    if (cred?.status === 'delivered' || ctx.deliveries.has(key)) {
      const when = cred?.delivered_at ? ` em ${formatDateTime(cred.delivered_at)}` : '';
      const who = cred?.delivered_by_name ? ` por ${cred.delivered_by_name}` : '';
      return { tone: 'success', state: 'delivered', label: `Entregue${when}${who}` };
    }
    if (cred?.status === 'revoked') return { tone: 'error', state: 'revoked', label: 'Credencial revogada' };
    return { tone: 'warning', state: 'awaiting', label: 'Aguardando entrega (até 48h úteis)' };
  }
  const member = ctx.members.get(key);
  if (member?.status === 'active') return { tone: 'success', label: 'Membro ativo — acesso liberado' };
  if (member) return { tone: 'warning', label: `Vínculo no grupo: ${member.status}` };
  return { tone: 'error', label: 'Sem vínculo no grupo — conferir' };
}

export default function OperatorCheckQueue({ onPendingChange, onAwaitingChange }) {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [rows, setRows] = useState([]);
  const [ctx, setCtx] = useState({ memberCreds: new Map(), deliveries: new Set(), members: new Map() });
  const [migrationPending, setMigrationPending] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [acting, setActing] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const since = new Date(Date.now() - WINDOW_DAYS * 864e5).toISOString();
      const { rows: payments, migrationPending: pending } = await loadPayments(since);
      setMigrationPending(pending);
      setRows(payments);

      const groupIds = [...new Set(payments.map((p) => p.group_id).filter(Boolean))];
      if (groupIds.length) {
        const loadCreds = async () => {
          // delivered_by só existe se a migration da entrega foi aplicada.
          let res = await supabase.from('member_credentials')
            .select('group_id, user_id, status, delivered_at, deliverer:delivered_by (name)')
            .in('group_id', groupIds);
          if (!res.error) {
            return (res.data || []).map((c) => ({ ...c, delivered_by_name: c.deliverer?.name || null }));
          }
          res = await supabase.from('member_credentials')
            .select('group_id, user_id, status, delivered_at')
            .in('group_id', groupIds);
          return res.data || [];
        };
        const [creds, deliveriesRes, membersRes] = await Promise.all([
          loadCreds(),
          // Só existência da entrega — nunca campos de credencial.
          supabase.from('pulse_entregas')
            .select('id, group_id, user_id, created_at')
            .in('group_id', groupIds),
          supabase.from('group_members')
            .select('group_id, user_id, status, payment_status')
            .in('group_id', groupIds),
        ]);
        setCtx({
          memberCreds: new Map(creds.map((c) => [`${c.group_id}:${c.user_id}`, c])),
          deliveries: new Set((deliveriesRes.data || []).map((d) => `${d.group_id}:${d.user_id}`)),
          members: new Map((membersRes.data || []).map((m) => [`${m.group_id}:${m.user_id}`, m])),
        });
      }
    } catch (err) {
      console.error('OperatorCheckQueue load error:', err);
      setError('Não foi possível carregar os pagamentos para conferir.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Quem aguarda entrega Via Parceiro sobe para o topo da fila: é o que
  // trava o cliente que já pagou (prazo de 48h úteis correndo).
  /* Aguardando entrega fica na fila principal mesmo já conferido: conferir
   * o pagamento não entrega a credencial, e o botão de entregar não pode
   * sumir para o histórico colapsado. */
  const pendingRows = useMemo(() => rows
    .filter((p) => !p.operator_checked_at || deliveryStatus(p, ctx).state === 'awaiting')
    .sort((a, b) => {
      const awaiting = (p) => (deliveryStatus(p, ctx).state === 'awaiting' ? 0 : 1);
      return awaiting(a) - awaiting(b);
    }), [rows, ctx]);
  // Todas as entregas pendentes (mesmo já conferidas): quem pagou Via
  // Parceiro e ainda não tem credencial não pode sumir do alerta.
  const awaitingCount = useMemo(
    () => rows.filter((p) => deliveryStatus(p, ctx).state === 'awaiting').length,
    [rows, ctx],
  );
  const checkedRows = useMemo(
    () => rows.filter((p) => p.operator_checked_at && deliveryStatus(p, ctx).state !== 'awaiting'),
    [rows, ctx],
  );

  useEffect(() => { onPendingChange?.(loading ? null : pendingRows.length); }, [loading, pendingRows.length, onPendingChange]);
  useEffect(() => { onAwaitingChange?.(loading ? null : awaitingCount); }, [loading, awaitingCount, onAwaitingChange]);

  const setChecked = async (payment, checked) => {
    if (migrationPending) {
      setError('Falta aplicar a migration da fila de conferência para o OK ficar salvo.');
      return;
    }
    setActing(payment.id);
    setError('');
    const previous = rows;
    const nowIso = new Date().toISOString();
    setRows((prev) => prev.map((p) => (p.id === payment.id
      ? { ...p, operator_checked_at: checked ? nowIso : null }
      : p)));
    try {
      const adminId = (await supabase.auth.getUser()).data.user?.id || null;
      const { error: updateError } = await supabase
        .from('payments')
        .update({
          operator_checked_at: checked ? nowIso : null,
          operator_checked_by: checked ? adminId : null,
        })
        .eq('id', payment.id);
      if (updateError) throw updateError;
      if (checked) {
        setRows((prev) => prev.map((p) => (p.id === payment.id
          ? { ...p, operator_checked_by: adminId }
          : p)));
      }
    } catch (err) {
      console.error('OperatorCheckQueue check error:', err);
      setRows(previous);
      setError('Não foi possível salvar o OK. Tente de novo.');
    } finally {
      setActing(null);
    }
  };

  const renderRow = (payment, checked) => {
    const mode = credentialMode(payment.group);
    const delivery = deliveryStatus(payment, ctx);
    return (
      <li key={payment.id} className={`check-row${checked ? ' is-checked' : ''}`}>
        <div className="check-row-main">
          <span className="check-row-title">
            {payment.user?.name || payment.user?.email || 'Cliente'}
            <span className="check-row-amount">{formatCurrency(payment.amount)}</span>
          </span>
          <span className="check-row-meta">
            {payment.group?.service?.name || 'Plataforma'}
            {' · '}
            {payment.group?.name || 'Grupo removido'}
            {' · pagou '}
            {formatRelativeTime(payment.paid_at || payment.created_at)}
            {payment.method ? ` · ${payment.method}` : ''}
          </span>
          <span className="check-row-badges">
            <span className={`check-badge ${mode === 'individual' ? 'partner' : 'shared'}`}>
              {mode === 'individual' ? 'Via Parceiro' : 'Compartilhado'}
            </span>
            <span className={`check-badge ${delivery.tone}`}>
              {delivery.tone === 'error' && <AlertTriangle size={11} aria-hidden />}
              {delivery.tone === 'warning' && <Clock3 size={11} aria-hidden />}
              {delivery.label}
            </span>
            {checked && (
              <span className="check-badge success">
                <BadgeCheck size={11} aria-hidden />
                Conferido {formatDateTime(payment.operator_checked_at)}
                {payment.checker?.name ? ` por ${payment.checker.name}` : ''}
              </span>
            )}
          </span>
        </div>
        <div className="check-row-actions">
          {payment.user?.id && (
            <button type="button" className="check-link" onClick={() => navigate(`/admin/users/${payment.user.id}`)}>
              Cliente
            </button>
          )}
          {payment.group?.id && (
            <button type="button" className="check-link" onClick={() => navigate(`/admin/groups/${payment.group.id}/manage`)}>
              Grupo
            </button>
          )}
          {payment.subscription_id && (
            <button type="button" className="check-link" onClick={() => navigate(`/admin/subscriptions/${payment.subscription_id}`)}>
              Assinatura
            </button>
          )}
          {/* Botão de entrega SEM exigir subscription_id no pagamento:
              pagamento Via Parceiro pode vir sem esse vínculo (print do
              Gabriel 26/12/2026) e o cliente continua aguardando. Sem
              assinatura no pagamento, a página resolve por grupo+cliente. */}
          {mode === 'individual' && delivery.state !== 'delivered' && (
            <button
              type="button"
              className="check-deliver"
              onClick={() => navigate(payment.subscription_id
                ? `/admin/entregas/${payment.subscription_id}`
                : `/admin/entregas/grupo/${payment.group_id}/usuario/${payment.user_id}`)}
              title="Abrir a página para cadastrar e entregar as credenciais deste cliente"
            >
              <KeyRound size={14} aria-hidden /> Entregar credenciais
            </button>
          )}
          {mode === 'individual' && delivery.state === 'delivered' && (
            <button
              type="button"
              className="check-link"
              onClick={() => navigate(payment.subscription_id
                ? `/admin/entregas/${payment.subscription_id}`
                : `/admin/entregas/grupo/${payment.group_id}/usuario/${payment.user_id}`)}
              title="Ver ou corrigir a credencial entregue"
            >
              Ver entrega
            </button>
          )}
          {checked ? (
            <button
              type="button"
              className="check-undo"
              disabled={acting === payment.id}
              onClick={() => setChecked(payment, false)}
              title="Voltar para a fila de conferência"
            >
              <Undo2 size={13} aria-hidden /> Desfazer
            </button>
          ) : (
            <button
              type="button"
              className="check-ok"
              disabled={acting === payment.id}
              onClick={() => setChecked(payment, true)}
              title="Vi o pagamento, o ingresso no grupo e a credencial está ok"
            >
              <CheckCircle2 size={14} aria-hidden />
              {acting === payment.id ? 'Salvando…' : 'Conferido ✓'}
            </button>
          )}
        </div>
      </li>
    );
  };

  return (
    <div className="check-queue">
      <div className="check-queue-head">
        <span className="check-queue-title">
          <BadgeCheck size={15} aria-hidden />
          Pagamentos / novos ingressos para conferir
          {!loading && pendingRows.length > 0 && (
            <span className="check-queue-count">{pendingRows.length}</span>
          )}
        </span>
        <button type="button" className="check-refresh" onClick={load} disabled={loading} title="Atualizar fila">
          <RefreshCw size={13} className={loading ? 'spin' : ''} aria-hidden />
        </button>
      </div>
      <p className="check-queue-hint">
        Cliente pagou e ingressou no grupo: confira grupo, credencial e atividade, depois dê o OK.
        {awaitingCount > 0 && (
          <strong className="check-awaiting-note">
            {' '}{awaitingCount} Via Parceiro aguardando entrega de credenciais.
          </strong>
        )}
      </p>

      {error && <p className="check-queue-error" role="alert">{error}</p>}
      {migrationPending && !error && (
        <p className="check-queue-error" role="alert">
          Migration da conferência ainda não aplicada — o OK só fica salvo depois dela.
        </p>
      )}

      {loading ? (
        <p className="check-queue-empty">Carregando pagamentos recentes…</p>
      ) : pendingRows.length === 0 ? (
        <p className="check-queue-empty">
          <CheckCircle2 size={15} aria-hidden /> Tudo conferido nos últimos {WINDOW_DAYS} dias.
        </p>
      ) : (
        <>
          <ul className="check-queue-list">
            {(showAll ? pendingRows : pendingRows.slice(0, PAGE)).map((p) => renderRow(p, Boolean(p.operator_checked_at)))}
          </ul>
          {pendingRows.length > PAGE && (
            <button type="button" className="queue-show-more" onClick={() => setShowAll((v) => !v)}>
              {showAll ? 'Mostrar menos' : `Mostrar mais ${pendingRows.length - PAGE} para conferir`}
            </button>
          )}
        </>
      )}

      {!loading && checkedRows.length > 0 && (
        <details className="check-history">
          <summary>Histórico de conferidos ({checkedRows.length})</summary>
          <ul className="check-queue-list">
            {checkedRows.slice(0, 20).map((p) => renderRow(p, true))}
          </ul>
        </details>
      )}
    </div>
  );
}
