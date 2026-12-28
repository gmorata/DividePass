import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, CalendarClock, CheckCircle2, KeyRound,
  Loader2, Search, ShieldCheck, Trash2, UserPlus, Users,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../hooks/useAuth';
import AdminToast from '../../components/AdminToast';
import { credentialMode } from '../../lib/credentialMode';
import {
  isManualSubscription, manualSubscriptionPayload, manualValidityLabel,
  manualUntilPassed, manualBadgeLabel, manualExitMode, MANUAL_REASONS,
} from '../../lib/manualMember';
import UserSearchAutocomplete, { maskEmail } from '../../components/UserSearchAutocomplete';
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
  { id: 'custom', label: 'Data…', days: null },
  { id: 'none', label: 'Sem data', days: null },
];

function sanitize(value) {
  return String(value || '').replace(/[,().:*%'"\\]/g, ' ').replace(/\s+/g, ' ').trim();
}

export default function ManualMember() {
  const { groupId: groupIdParam } = useParams();
  const [searchParams] = useSearchParams();
  const { user, isAdmin } = useAuth();
  const [toast, setToast] = useState(null);
  const [groups, setGroups] = useState([]);
  const [groupId, setGroupId] = useState(groupIdParam || '');
  const [groupSearch, setGroupSearch] = useState('');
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
  const [missing, setMissing] = useState(null); // 'group' | 'user' | 'date' | 'overflow'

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
      if (error) setToast({ type: 'error', message: 'Erro ao carregar grupos.' });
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
      setToast({ type: 'error', message: 'Erro ao listar manuais.' });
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

  // Pessoa pré-selecionada vinda da busca do gerenciar grupo (?usuario=id).
  useEffect(() => {
    const userId = searchParams.get('usuario');
    if (!userId) return undefined;
    let cancelled = false;
    supabase.from('users')
      .select('id, name, nickname, email, avatar_url')
      .eq('id', userId)
      .maybeSingle()
      .then(({ data }) => { if (!cancelled && data) setSelectedUser(data); });
    return () => { cancelled = true; };
  }, [searchParams]);

  const filteredGroups = useMemo(() => {
    const term = sanitize(groupSearch).toLowerCase();
    const list = term
      ? groups.filter((g) => `${g.name} ${g.service?.name || ''}`.toLowerCase().includes(term))
      : groups;
    return list.slice(0, 60);
  }, [groups, groupSearch]);

  function flagMissing(field, message) {
    setMissing(field);
    setToast({ type: 'error', message });
    document.getElementById(`mm-step-${field}`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  async function handleAdd() {
    if (saving) return;
    if (!group) { flagMissing('group', 'Escolha o grupo.'); return; }
    if (!selectedUser) { flagMissing('user', 'Escolha a pessoa.'); return; }
    setMissing(null);
    if (period === 'custom' && !manualUntil) { flagMissing('date', 'Escolha a data.'); return; }
    if (exitMode === 'auto_remove' && (!manualUntil || new Date(manualUntil) <= new Date())) {
      flagMissing('date', 'Autoexclusão precisa de data futura.'); return;
    }
    if (isFull && !overflowOk) { flagMissing('overflow', 'Grupo cheio: confirme acima do limite.'); return; }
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
        throw new Error('Já tem assinatura paga neste grupo.');
      }
      if (existing?.status === 'active' && isManualSubscription(existing)) {
        throw new Error('Já é membro manual aqui.');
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

      setToast({ type: 'success', message: 'Membro adicionado.' });
      setSelectedUser(null);
      setNote('');
      setOverflowOk(false);
      await loadManualMembers();
      document.getElementById('mm-manual-list')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) {
      setToast({ type: 'error', message: e.message || 'Não deu para adicionar.' });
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
        message: isAuto
          ? `Autoexclui ${new Date(until).toLocaleDateString('pt-BR')}.`
          : 'Validade +30 dias.',
      });
      await loadManualMembers();
    } catch (e) {
      setToast({ type: 'error', message: e.message });
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleMode(sub) {
    const isAuto = manualExitMode(sub) === 'auto_remove';
    const nome = sub.user?.name || 'esta pessoa';
    const autoDate = new Date(Date.now() + 30 * 86400000);
    const ok = window.confirm(isAuto
      ? `${nome}: só sai manualmente?`
      : `${nome}: autoexcluir em ${autoDate.toLocaleDateString('pt-BR')}?`);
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
      setToast({ type: 'success', message: isAuto ? 'Só sai manualmente.' : `Autoexclui ${autoDate.toLocaleDateString('pt-BR')}.` });
      await loadManualMembers();
    } catch (e) {
      setToast({ type: 'error', message: e.message });
    } finally {
      setBusyId(null);
    }
  }

  async function handleRemove(sub) {
    const nome = sub.user?.name || 'esta pessoa';
    const ok = window.confirm(`Remover ${nome} agora?`);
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
      setToast({ type: 'success', message: `${nome} removido.` });
      await loadManualMembers();
    } catch (e) {
      setToast({ type: 'error', message: e.message });
    } finally {
      setBusyId(null);
    }
  }

  if (!isAdmin) {
    return (
      <div className="mm-page">
        <p className="mm-empty">Só admin.</p>
      </div>
    );
  }

  return (
    <div className="mm-page">
      <AdminToast toast={toast} onClose={() => setToast(null)} />
      <Link to="/admin" className="mm-back"><ArrowLeft size={16} /> Painel</Link>
      <h1 className="mm-title"><UserPlus size={22} /> Membro manual</h1>

      <section id="mm-step-group" className={`mm-card ${missing === 'group' || missing === 'overflow' ? 'is-missing' : ''}`}>
        <h2>1. Grupo</h2>
        <label className="mm-field">
          <span>Buscar</span>
          <input
            value={groupSearch}
            onChange={(e) => setGroupSearch(e.target.value)}
            placeholder="Netflix, Claude, Grupo 3…"
          />
        </label>
        <label className="mm-field">
          <span>Grupo</span>
          <select value={groupId} onChange={(e) => { setGroupId(e.target.value); setOverflowOk(false); setMissing(null); }}>
            <option value="">Selecione…</option>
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
              ? 'Via Parceiro · sem vagas'
              : `Compartilhado · ${activeCount}${maxSize ? `/${maxSize}` : ''} · ocupa 1 vaga`}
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
              <AlertTriangle size={15} /> Cheio ({activeCount}/{maxSize}). Adicionar <strong>acima do limite</strong>.
            </span>
          </label>
        )}
      </section>

      <section id="mm-step-user" className={`mm-card ${missing === 'user' ? 'is-missing' : ''}`}>
        <h2>2. Pessoa</h2>
        {selectedUser ? (
          <div className="mm-selected">
            <CheckCircle2 size={18} />
            <div>
              <strong>{selectedUser.name || selectedUser.nickname || 'Sem nome'}</strong>
              <span>{[selectedUser.nickname ? `@${selectedUser.nickname}` : null, maskEmail(selectedUser.email)].filter(Boolean).join(' · ')}</span>
            </div>
            <button type="button" className="mm-link-btn" onClick={() => setSelectedUser(null)}>
              Trocar
            </button>
          </div>
        ) : (
          <>
            <span className="mm-field-label"><Search size={14} /> Nome, apelido ou e-mail</span>
            <UserSearchAutocomplete
              id="manual-member-user-search"
              onSelect={(u) => { setSelectedUser(u); setMissing(null); }}
              placeholder="Digite 2+ letras…"
            />
          </>
        )}
      </section>

      <section id="mm-step-date" className={`mm-card ${missing === 'date' ? 'is-missing' : ''}`}>
        <h2>3. Saída</h2>
        <label className="mm-field">
          <span>Motivo (só admin)</span>
          <select value={reason} onChange={(e) => setReason(e.target.value)}>
            {MANUAL_REASONS.map((r) => (
              <option key={r.id} value={r.id}>{r.label}</option>
            ))}
          </select>
        </label>
        <span className="mm-field-label">Saída</span>
        <div className="mm-exit-modes">
          <button
            type="button"
            className={`mm-exit-mode ${exitMode === 'manual_only' ? 'is-active' : ''}`}
            onClick={() => setExitMode('manual_only')}
          >
            <strong>Só sai manualmente</strong>
            <span>Você remove</span>
          </button>
          <button
            type="button"
            className={`mm-exit-mode ${exitMode === 'auto_remove' ? 'is-active' : ''}`}
            onClick={() => { setExitMode('auto_remove'); if (period === 'none') setPeriod('30'); }}
          >
            <strong>Autoexcluir</strong>
            <span>Sai na data</span>
          </button>
        </div>
        <span className="mm-field-label">
          {exitMode === 'auto_remove' ? 'Data de saída' : 'Validade (referência)'}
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
            <span>Data</span>
            <input type="date" value={customDate} onChange={(e) => setCustomDate(e.target.value)} />
          </label>
        )}
        <label className="mm-field">
          <span>Nota interna (opcional)</span>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            placeholder="Ex.: troca após estorno"
          />
        </label>
      </section>

      <section className="mm-card mm-confirm">
        <h2>Confirmação</h2>
        <p className="mm-confirm-line">
          <strong>{selectedUser ? (selectedUser.name || selectedUser.email) : 'Pessoa'}</strong>
          <span aria-hidden="true"> → </span>
          <strong>{group ? group.name : 'Grupo'}</strong>
        </p>
        <div className="mm-chips">
          <span className="mm-chip">Manual</span>
          <span className="mm-chip">{exitMode === 'auto_remove' && manualUntil ? `Autoexclui ${new Date(manualUntil).toLocaleDateString('pt-BR')}` : 'Só sai manualmente'}</span>
          <span className="mm-chip">Sem cobrança</span>
          {!individual && <span className="mm-chip">Ocupa 1 vaga</span>}
        </div>
        <details className="mm-details">
          <summary>Ver detalhes</summary>
          <ul>
            <li>Motivo: {MANUAL_REASONS.find((r) => r.id === reason)?.label} (só admin).</li>
            <li>Sem recorrência, fatura ou crédito ao dono.</li>
            <li>{individual ? 'Via Parceiro: entregue a credencial depois.' : 'Conta na somatória; se encher, fecha como Esgotado.'}</li>
            <li>{exitMode === 'auto_remove' ? 'Na data, acesso inativa e vaga libera.' : 'Sincronização não remove.'}</li>
          </ul>
        </details>
        <button
          type="button"
          className="mm-cta"
          disabled={saving}
          onClick={handleAdd}
        >
          {saving ? <Loader2 size={18} className="mm-spin" /> : <UserPlus size={18} />}
          {saving ? 'Adicionando...' : 'Adicionar'}
        </button>
      </section>

      {group && (
        <section id="mm-manual-list" className="mm-card">
          <h2>Manuais ({manualMembers.length})</h2>
          {manualMembers.length === 0 ? (
            <p className="mm-hint">Nenhum manual aqui.</p>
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
                      <span>{MANUAL_REASONS.find((r) => r.id === sub.manual_reason)?.label || sub.manual_reason}</span>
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
                        <KeyRound size={15} /> Entregar
                      </Link>
                    )}
                    <button type="button" className="mm-action" disabled={busyId === sub.id} onClick={() => handleExtend(sub)}>
                      <CalendarClock size={15} /> +30 dias
                    </button>
                    <button type="button" className="mm-action" disabled={busyId === sub.id} onClick={() => handleToggleMode(sub)}>
                      <ShieldCheck size={15} />
                      {manualExitMode(sub) === 'auto_remove' ? 'Só manual' : 'Autoexcluir 30d'}
                    </button>
                    <button type="button" className="mm-action is-danger" disabled={busyId === sub.id} onClick={() => handleRemove(sub)}>
                      <Trash2 size={15} /> Remover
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
