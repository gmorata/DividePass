import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, CalendarClock, CheckCircle2, KeyRound,
  Loader2, Search, ShieldCheck, Trash2, UserPlus, Users,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../hooks/useAuth';
import AdminToast, { scrollAdminToTop } from '../../components/AdminToast';
import { credentialMode } from '../../lib/credentialMode';
import {
  isManualSubscription, manualSubscriptionPayload, manualValidityLabel,
  manualUntilPassed, manualBadgeLabel, manualExitMode, MANUAL_REASONS,
} from '../../lib/manualMember';
import './ManualMember.css';

/**
 * Adicionar membro manual (negociação interna) — página inteira do admin.
 *
 * A pessoa entra no grupo sem pagar mensalidade e sem recorrência:
 * assinatura manual ativa (valor 0, gateway 'manual', sem datas de
 * cobrança) + vínculo de membro ativo. Não gera pagamento, fatura nem
 * crédito em carteira do dono, e nenhum e-mail/WhatsApp é enviado.
 *
 * Modos de saída (admin escolhe): "Só sai manualmente" (padrão —
 * sincronização/vencimento nunca removem, validade é só alerta) ou
 * "Autoexcluir em…" (ex.: troca após estorno — na data programada o
 * executor inativa preservando histórico e a vaga libera).
 */

const PERIODS = [
  { id: '30', label: '30 dias', days: 30 },
  { id: '90', label: '90 dias', days: 90 },
  { id: 'custom', label: 'Data personalizada', days: null },
  { id: 'none', label: 'Sem validade', days: null },
];

function sanitize(value) {
  return String(value || '').replace(/[,().:*%'"\\]/g, ' ').replace(/\s+/g, ' ').trim();
}

export default function ManualMember() {
  const { groupId: groupIdParam } = useParams();
  const { user, isAdmin } = useAuth();
  const [toast, setToast] = useState(null);
  const [groups, setGroups] = useState([]);
  const [groupId, setGroupId] = useState(groupIdParam || '');
  const [groupSearch, setGroupSearch] = useState('');
  const [userSearch, setUserSearch] = useState('');
  const [userResults, setUserResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [selectedUser, setSelectedUser] = useState(null);
  const [exitMode, setExitMode] = useState('manual_only');
  const [reason, setReason] = useState('negociacao_interna');
  const [period, setPeriod] = useState('30');
  const [customDate, setCustomDate] = useState('');
  const [note, setNote] = useState('');
  const [overflowOk, setOverflowOk] = useState(false);
  const [saving, setSaving] = useState(false);
  const [manualMembers, setManualMembers] = useState([]);
  const [activeCount, setActiveCount] = useState(0);
  const [busyId, setBusyId] = useState(null);

  const group = useMemo(
    () => groups.find((g) => g.id === groupId) || null,
    [groups, groupId],
  );
  const individual = group ? credentialMode(group) === 'individual' : false;
  const maxSize = Number(group?.max_size || 0);
  const isFull = !individual && maxSize > 0 && activeCount >= maxSize;

  const manualUntil = useMemo(() => {
    const p = PERIODS.find((x) => x.id === period);
    if (p?.days) return new Date(Date.now() + p.days * 86400000).toISOString();
    if (period === 'custom' && customDate) {
      const d = new Date(`${customDate}T23:59:59`);
      return Number.isNaN(d.getTime()) ? null : d.toISOString();
    }
    return null;
  }, [period, customDate]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from('groups')
        .select('id, name, slug, service_id, credential_mode, tags, max_size, billing_cycle, status, service:service_id (id, name)')
        .order('name')
        .limit(500);
      if (cancelled) return;
      if (error) setToast({ type: 'error', text: `Erro ao carregar grupos: ${error.message}` });
      else setGroups(data || []);
    })();
    return () => { cancelled = true; };
  }, []);

  const loadManualMembers = useCallback(async () => {
    if (!groupId) { setManualMembers([]); setActiveCount(0); return; }
    const [subsRes, membersRes] = await Promise.all([
      supabase
        .from('user_subscriptions')
        .select('id, user_id, group_id, status, source, gateway, manual_until, manual_exit_mode, manual_auto_remove_at, manual_added_at, user:user_id (id, name, email)')
        .eq('group_id', groupId)
        .eq('source', 'manual')
        .eq('status', 'active')
        .order('manual_added_at', { ascending: false }),
      supabase
        .from('group_members')
        .select('id', { count: 'exact', head: true })
        .eq('group_id', groupId)
        .eq('status', 'active'),
    ]);
    if (subsRes.error) {
      setToast({ type: 'error', text: `Erro ao listar membros manuais: ${subsRes.error.message}` });
      setManualMembers([]);
    } else {
      const subs = subsRes.data || [];
      const { data: notes } = subs.length
        ? await supabase.from('manual_member_notes')
          .select('subscription_id, reason, note')
          .in('subscription_id', subs.map((x) => x.id))
        : { data: [] };
      const byId = Object.fromEntries((notes || []).map((n) => [n.subscription_id, n]));
      setManualMembers(subs.map((x) => ({
        ...x,
        manual_reason: byId[x.id]?.reason || null,
        manual_note: byId[x.id]?.note || null,
      })));
    }
    setActiveCount(membersRes.count || 0);
  }, [groupId]);

  useEffect(() => { loadManualMembers(); }, [loadManualMembers]);

  useEffect(() => {
    const term = sanitize(userSearch);
    if (term.length < 2) { setUserResults([]); return undefined; }
    const timer = setTimeout(async () => {
      setSearching(true);
      const { data, error } = await supabase
        .from('users')
        .select('id, name, email')
        .or(`name.ilike.%${term}%,email.ilike.%${term}%`)
        .limit(10);
      setSearching(false);
      if (!error) setUserResults(data || []);
    }, 350);
    return () => clearTimeout(timer);
  }, [userSearch]);

  const filteredGroups = useMemo(() => {
    const term = sanitize(groupSearch).toLowerCase();
    const list = term
      ? groups.filter((g) => `${g.name} ${g.service?.name || ''}`.toLowerCase().includes(term))
      : groups;
    return list.slice(0, 60);
  }, [groups, groupSearch]);

  async function handleAdd() {
    if (!selectedUser || !group) return;
    if (period === 'custom' && !manualUntil) {
      setToast({ type: 'error', text: exitMode === 'auto_remove' ? 'Escolha a data de autoexclusão.' : 'Escolha a data de validade combinada.' });
      return;
    }
    if (exitMode === 'auto_remove' && (!manualUntil || new Date(manualUntil) <= new Date())) {
      setToast({ type: 'error', text: 'Autoexclusão precisa de uma data futura (30/90 dias ou data personalizada).' });
      return;
    }
    if (isFull && !overflowOk) {
      setToast({ type: 'error', text: 'Grupo cheio: confirme que quer adicionar acima do limite de vagas.' });
      return;
    }
    setSaving(true);
    try {
      // Já existe assinatura desta pessoa neste grupo?
      const { data: existing, error: exErr } = await supabase
        .from('user_subscriptions')
        .select('id, status, source, gateway')
        .eq('user_id', selectedUser.id)
        .eq('group_id', group.id)
        .maybeSingle();
      if (exErr) throw exErr;
      if (existing?.status === 'active' && !isManualSubscription(existing)) {
        throw new Error('Esta pessoa já tem assinatura paga ativa neste grupo. Nada foi alterado.');
      }
      if (existing?.status === 'active' && isManualSubscription(existing)) {
        throw new Error('Esta pessoa já é membro manual ativo neste grupo.');
      }

      const payload = manualSubscriptionPayload({
        userId: selectedUser.id, group, adminId: user?.id, manualUntil,
        exitMode, autoRemoveAt: exitMode === 'auto_remove' ? manualUntil : null,
      });
      let subscriptionId = existing?.id || null;
      if (existing) {
        const { error } = await supabase
          .from('user_subscriptions').update(payload).eq('id', existing.id);
        if (error) throw error;
      } else {
        const { data, error } = await supabase
          .from('user_subscriptions').insert(payload).select('id').single();
        if (error) throw error;
        subscriptionId = data.id;
      }

      const now = new Date().toISOString();
      const { error: memberErr } = await supabase
        .from('group_members')
        .upsert({
          group_id: group.id,
          user_id: selectedUser.id,
          status: 'active',
          payment_status: 'active',
          is_manual: true,
          joined_at: now,
          left_at: null,
          subscription_deadline: null,
          updated_at: now,
        }, { onConflict: 'group_id, user_id' });
      if (memberErr) throw memberErr;

      if (subscriptionId) {
        await supabase.from('manual_member_notes').upsert({
          subscription_id: subscriptionId,
          reason,
          note: note.trim() || null,
          created_by: user?.id || null,
          updated_at: now,
        }, { onConflict: 'subscription_id' });
      }

      setToast({
        type: 'success',
        text: exitMode === 'auto_remove'
          ? `${selectedUser.name || 'Pessoa'} entrou como membro manual e autoexclui em ${new Date(manualUntil).toLocaleDateString('pt-BR')}.`
          : `${selectedUser.name || 'Pessoa'} entrou como membro manual. Sem cobrança, sem recorrência — só sai por remoção manual.`,
      });
      scrollAdminToTop();
      setSelectedUser(null);
      setUserSearch('');
      setNote('');
      setOverflowOk(false);
      await loadManualMembers();
    } catch (e) {
      setToast({ type: 'error', text: e.message || 'Não foi possível adicionar o membro manual.' });
    } finally {
      setSaving(false);
    }
  }

  async function handleExtend(sub) {
    setBusyId(sub.id);
    try {
      const isAuto = manualExitMode(sub) === 'auto_remove';
      const current = isAuto ? sub.manual_auto_remove_at : sub.manual_until;
      const base = current && new Date(current) > new Date()
        ? new Date(current)
        : new Date();
      const until = new Date(base.getTime() + 30 * 86400000).toISOString();
      const patch = isAuto
        ? { manual_auto_remove_at: until }
        : { manual_until: until };
      const { error } = await supabase
        .from('user_subscriptions')
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq('id', sub.id);
      if (error) throw error;
      setToast({
        type: 'success',
        text: isAuto
          ? `Autoexclusão prorrogada para ${new Date(until).toLocaleDateString('pt-BR')}.`
          : 'Validade combinada prorrogada em 30 dias (só referência).',
      });
      await loadManualMembers();
    } catch (e) {
      setToast({ type: 'error', text: e.message });
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleMode(sub) {
    const isAuto = manualExitMode(sub) === 'auto_remove';
    const nome = sub.user?.name || 'esta pessoa';
    const autoDate = new Date(Date.now() + 30 * 86400000);
    const ok = window.confirm(isAuto
      ? `Trocar ${nome} para "Só sai manualmente"?\n\nA autoexclusão programada é cancelada e ela só sai pelo botão remover.`
      : `Programar autoexclusão de ${nome} em ${autoDate.toLocaleDateString('pt-BR')} (30 dias)?\n\nNa data, o acesso é inativado automaticamente (histórico preservado) e a vaga libera. Dá para prorrogar ou voltar ao modo manual antes.`);
    if (!ok) return;
    setBusyId(sub.id);
    try {
      const patch = isAuto
        ? { manual_exit_mode: 'manual_only', manual_auto_remove_at: null }
        : { manual_exit_mode: 'auto_remove', manual_auto_remove_at: autoDate.toISOString(), manual_until: null };
      const { error } = await supabase
        .from('user_subscriptions')
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq('id', sub.id);
      if (error) throw error;
      setToast({ type: 'success', text: isAuto ? 'Agora só sai manualmente.' : `Autoexclusão programada para ${autoDate.toLocaleDateString('pt-BR')}.` });
      await loadManualMembers();
    } catch (e) {
      setToast({ type: 'error', text: e.message });
    } finally {
      setBusyId(null);
    }
  }

  async function handleRemove(sub) {
    const nome = sub.user?.name || 'esta pessoa';
    const ok = window.confirm(
      `Remover ${nome} agora manualmente?\n\n` +
      'O acesso encerra na hora, a vaga libera e o histórico fica ' +
      'preservado, sem cobrança.',
    );
    if (!ok) return;
    setBusyId(sub.id);
    try {
      const now = new Date().toISOString();
      const { error: subErr } = await supabase
        .from('user_subscriptions')
        .update({ status: 'cancelled', billing_status: 'cancelled', updated_at: now })
        .eq('id', sub.id);
      if (subErr) throw subErr;
      const { error: memErr } = await supabase
        .from('group_members')
        .update({ status: 'cancelled', payment_status: 'cancelled', left_at: now, updated_at: now })
        .eq('group_id', sub.group_id)
        .eq('user_id', sub.user_id);
      if (memErr) throw memErr;
      setToast({ type: 'success', text: `${nome} foi removido manualmente e perdeu o acesso ao grupo.` });
      await loadManualMembers();
    } catch (e) {
      setToast({ type: 'error', text: e.message });
    } finally {
      setBusyId(null);
    }
  }

  if (!isAdmin) {
    return (
      <div className="mm-page">
        <p className="mm-empty">Apenas administradores podem adicionar membro manual.</p>
      </div>
    );
  }

  return (
    <div className="mm-page">
      <AdminToast toast={toast} onClose={() => setToast(null)} />
      <Link to="/admin" className="mm-back"><ArrowLeft size={16} /> Voltar ao painel</Link>
      <h1 className="mm-title"><UserPlus size={24} /> Adicionar membro manual</h1>
      <p className="mm-subtitle">
        Para negociação interna: a pessoa entra no grupo sem pagar mensalidade
        e sem recorrência. Não gera cobrança, fatura nem crédito ao dono.
      </p>

      <div className="mm-rule">
        <ShieldCheck size={18} />
        <span>
          <strong>Você escolhe a saída:</strong> “Só sai manualmente” (padrão —
          sincronização e vencimento nunca removem) ou “Autoexcluir em…” para
          troca após estorno, com saída automática na data programada.
        </span>
      </div>

      <section className="mm-card">
        <h2>1. Grupo</h2>
        <label className="mm-field">
          <span>Buscar grupo ou plataforma</span>
          <input
            value={groupSearch}
            onChange={(e) => setGroupSearch(e.target.value)}
            placeholder="Ex.: Netflix, Claude, Grupo 3…"
          />
        </label>
        <label className="mm-field">
          <span>Grupo</span>
          <select value={groupId} onChange={(e) => { setGroupId(e.target.value); setOverflowOk(false); }}>
            <option value="">Selecione o grupo…</option>
            {filteredGroups.map((g) => (
              <option key={g.id} value={g.id}>
                {(g.service?.name ? `${g.service.name} · ` : '') + g.name}
                {credentialMode(g) === 'individual' ? ' (Via Parceiro)' : ''}
              </option>
            ))}
          </select>
        </label>
        {group && (
          <p className="mm-hint">
            <Users size={15} />{' '}
            {individual
              ? 'Via Parceiro — credencial individual, sem vagas. Depois de adicionar, entregue a credencial pela página de entrega.'
              : `Grupo compartilhado — ocupa 1 vaga. Agora: ${activeCount}${maxSize ? ` de ${maxSize}` : ''} membro(s) ativo(s).`}
          </p>
        )}
        {isFull && (
          <label className="mm-overflow">
            <input
              type="checkbox"
              checked={overflowOk}
              onChange={(e) => setOverflowOk(e.target.checked)}
            />
            <span>
              <AlertTriangle size={15} /> Este grupo já está cheio ({activeCount}/{maxSize}).
              Confirmo adicionar <strong>acima do limite de vagas</strong>.
            </span>
          </label>
        )}
      </section>

      <section className="mm-card">
        <h2>2. Pessoa</h2>
        {selectedUser ? (
          <div className="mm-selected">
            <CheckCircle2 size={18} />
            <div>
              <strong>{selectedUser.name || 'Sem nome'}</strong>
              <span>{selectedUser.email}</span>
            </div>
            <button type="button" className="mm-link-btn" onClick={() => setSelectedUser(null)}>
              Trocar
            </button>
          </div>
        ) : (
          <>
            <label className="mm-field">
              <span><Search size={14} /> Buscar usuário cadastrado por nome ou e-mail</span>
              <input
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Digite pelo menos 2 letras…"
              />
            </label>
            {searching && <p className="mm-hint"><Loader2 size={15} className="mm-spin" /> Buscando…</p>}
            <div className="mm-results">
              {userResults.map((u) => (
                <button key={u.id} type="button" className="mm-result" onClick={() => setSelectedUser(u)}>
                  <strong>{u.name || 'Sem nome'}</strong>
                  <span>{u.email}</span>
                </button>
              ))}
              {!searching && sanitize(userSearch).length >= 2 && userResults.length === 0 && (
                <p className="mm-hint">Ninguém encontrado. A pessoa precisa ter cadastro na DividePass primeiro.</p>
              )}
            </div>
          </>
        )}
      </section>

      <section className="mm-card">
        <h2>3. Motivo e saída</h2>
        <label className="mm-field">
          <span>Motivo interno (nunca aparece para o cliente)</span>
          <select value={reason} onChange={(e) => setReason(e.target.value)}>
            {MANUAL_REASONS.map((r) => (
              <option key={r.id} value={r.id}>{r.label}</option>
            ))}
          </select>
        </label>
        <span className="mm-field-label">Modo de saída</span>
        <div className="mm-exit-modes">
          <button
            type="button"
            className={`mm-exit-mode ${exitMode === 'manual_only' ? 'is-active' : ''}`}
            onClick={() => setExitMode('manual_only')}
          >
            <strong>Manual · só sai manualmente</strong>
            <span>Sincronização e vencimento nunca removem. Só o botão remover encerra.</span>
          </button>
          <button
            type="button"
            className={`mm-exit-mode ${exitMode === 'auto_remove' ? 'is-active' : ''}`}
            onClick={() => { setExitMode('auto_remove'); if (period === 'none') setPeriod('30'); }}
          >
            <strong>Manual · autoexcluir em…</strong>
            <span>Para troca após estorno: na data programada sai sozinho, vaga libera.</span>
          </button>
        </div>
        <span className="mm-field-label">
          {exitMode === 'auto_remove' ? 'Autoexcluir em' : 'Validade combinada (só referência)'}
        </span>
        <div className="mm-periods">
          {PERIODS.filter((p) => exitMode !== 'auto_remove' || p.id !== 'none').map((p) => (
            <button
              key={p.id}
              type="button"
              className={`mm-period ${period === p.id ? 'is-active' : ''}`}
              onClick={() => setPeriod(p.id)}
            >
              {p.label}
            </button>
          ))}
        </div>
        {period === 'custom' && (
          <label className="mm-field">
            <span>{exitMode === 'auto_remove' ? 'Data de autoexclusão' : 'Data combinada'}</span>
            <input type="date" value={customDate} onChange={(e) => setCustomDate(e.target.value)} />
          </label>
        )}
        <p className="mm-hint">
          <CalendarClock size={15} />{' '}
          {exitMode === 'auto_remove'
            ? <>Na data, assinatura e vínculo são inativados (histórico preservado), a vaga libera e a contagem cai. Dá para prorrogar, trocar o modo ou remover antes.</>
            : <>Passou da data, o acesso <strong>não</strong> cai sozinho: aparece o alerta “validade combinada vencida — revisar” e você decide prorrogar ou remover manualmente.</>}
        </p>
        <label className="mm-field">
          <span>Observação interna (opcional, nunca aparece para o cliente)</span>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            placeholder="Ex.: troca após estorno do produto anterior"
          />
        </label>
      </section>

      <section className="mm-card mm-confirm">
        <h2>Confirmação</h2>
        <ul>
          <li>{selectedUser ? <strong>{selectedUser.name || selectedUser.email}</strong> : 'Selecione a pessoa'} entra em {group ? <strong>{group.name}</strong> : 'selecione o grupo'} como <strong>{exitMode === 'auto_remove' && manualUntil ? `Manual · autoexclui em ${new Date(manualUntil).toLocaleDateString('pt-BR')}` : 'Manual · só sai manualmente'}</strong> ({MANUAL_REASONS.find((r) => r.id === reason)?.label}).</li>
          <li>Sem cobrança, sem recorrência, sem fatura e sem crédito em carteira do dono.</li>
          <li>{individual ? 'Via Parceiro: não ocupa vaga; a credencial é entregue na página de entrega.' : 'Ocupa 1 vaga e conta como membro de verdade na somatória (catálogo, vagas restantes e ocupação x/max), mesmo sem assinatura pagante. Se encher o grupo, ele fecha como Esgotado.'}</li>
          <li>{exitMode === 'auto_remove' ? 'Na data programada a autoexclusão inativa o acesso e libera a vaga; antes disso dá para prorrogar, trocar o modo ou remover agora.' : 'A sincronização nunca remove; só o botão “Remover manualmente” encerra o acesso.'}</li>
        </ul>
        <button
          type="button"
          className="mm-cta"
          disabled={!selectedUser || !group || saving || (isFull && !overflowOk)}
          onClick={handleAdd}
        >
          {saving ? <Loader2 size={18} className="mm-spin" /> : <UserPlus size={18} />}
          Adicionar membro manual
        </button>
      </section>

      {group && (
        <section className="mm-card">
          <h2>Membros manuais neste grupo ({manualMembers.length})</h2>
          {manualMembers.length === 0 ? (
            <p className="mm-hint">Nenhum membro manual ativo neste grupo.</p>
          ) : (
            <div className="mm-list">
              {manualMembers.map((sub) => (
                <article key={sub.id} className="mm-member">
                  <div className="mm-member-info">
                    <strong>{sub.user?.name || 'Sem nome'}</strong>
                    <span>{sub.user?.email}</span>
                    <span className={`mm-badge ${manualExitMode(sub) === 'auto_remove' ? 'is-auto' : ''}`}>
                      {manualBadgeLabel(sub)}
                    </span>
                    {sub.manual_reason && (
                      <span>Motivo: {MANUAL_REASONS.find((r) => r.id === sub.manual_reason)?.label || sub.manual_reason}</span>
                    )}
                    {manualExitMode(sub) !== 'auto_remove' && (
                      <span className={manualUntilPassed(sub) ? 'mm-validity is-overdue' : 'mm-validity'}>
                        {manualUntilPassed(sub) && <AlertTriangle size={13} />}
                        {manualValidityLabel(sub)}
                      </span>
                    )}
                  </div>
                  <div className="mm-member-actions">
                    {individual && (
                      <Link className="mm-action" to={`/admin/entregas/${sub.id}`}>
                        <KeyRound size={15} /> Entregar credenciais
                      </Link>
                    )}
                    <button type="button" className="mm-action" disabled={busyId === sub.id} onClick={() => handleExtend(sub)}>
                      <CalendarClock size={15} /> Prorrogar 30 dias
                    </button>
                    <button type="button" className="mm-action" disabled={busyId === sub.id} onClick={() => handleToggleMode(sub)}>
                      <ShieldCheck size={15} />
                      {manualExitMode(sub) === 'auto_remove' ? 'Trocar para só sai manualmente' : 'Autoexcluir em 30 dias'}
                    </button>
                    <button type="button" className="mm-action is-danger" disabled={busyId === sub.id} onClick={() => handleRemove(sub)}>
                      <Trash2 size={15} /> Remover agora manualmente
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
