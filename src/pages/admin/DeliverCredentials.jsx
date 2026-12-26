import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft, BadgeCheck, CheckCircle2, ChevronDown, Clock3, Eye, EyeOff, Globe, KeyRound, Layers, PackageCheck, Plus, Save, Trash2, UserRound,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { credentialMode, resolveGroupContent } from '../../lib/credentialMode';
import { cleanDownloads } from '../../lib/downloads';
import MediaUploadField from '../../components/MediaUploadField';
import DownloadsEditor from '../../components/DownloadsEditor';
import AdminToast, { scrollAdminToTop } from '../../components/AdminToast';
import './DeliverCredentials.css';

/* Página inteira de entrega Via Parceiro (/admin/entregas/:subscriptionId).
 *
 * Gabriel pediu (26/12/2026): cliente pagou grupo individual e aguarda as
 * credenciais — na fila do operador precisa de botão que abra PÁGINA
 * (viewer, não pop-up) para cadastrar a credencial daquela pessoa.
 * Salva em member_credentials (mesma tabela do MemberCredentials do grupo)
 * com status delivered; o cliente vê em Minhas Credenciais. Conferido da
 * fila continua separado: entregar não marca conferido, e vice-versa. */

function fmtDateTime(v) {
  if (!v) return '—';
  return new Date(v).toLocaleString('pt-BR', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

/* Prazo de 48h úteis a partir do pagamento (seg–sex, sem feriado). */
function businessDeadline(startIso, hours = 48) {
  if (!startIso) return null;
  const d = new Date(startIso);
  let left = hours;
  while (left > 0) {
    d.setHours(d.getHours() + 1);
    const day = d.getDay();
    if (day !== 0 && day !== 6) left -= 1;
  }
  return d;
}


/* Gabriel (26/12/2026): tipo de credencial define campos SEPARADOS, nunca
 * um input só — login = E-mail + Senha (bolinhas + olho); API/token =
 * Token + Endpoint; demais tipos têm campo próprio rotulado. Dá para
 * adicionar mais campos (e-mail/senha/token/endpoint/texto/código). */
const FIELD_KINDS = {
  email: { label: 'E-mail', input: 'email', placeholder: 'perfil.cliente@dividepass.com' },
  password: { label: 'Senha', input: 'password', placeholder: 'Senha só desta pessoa' },
  token: { label: 'Token / API key', input: 'text', placeholder: 'Token ou chave de API só desta pessoa' },
  endpoint: { label: 'Endpoint', input: 'url', placeholder: 'https://…' },
  url: { label: 'URL de acesso', input: 'url', placeholder: 'https://…' },
  code: { label: 'Código', input: 'text', placeholder: 'Código de acesso' },
  text: { label: 'Texto', input: 'text', placeholder: 'Valor do campo' },
};
function presetFields(type, value = '') {
  if (type === 'login') return [
    { kind: 'email', label: 'E-mail', value: '' },
    { kind: 'password', label: 'Senha', value: '' },
  ];
  if (type === 'api_key' || type === 'token') return [
    { kind: 'token', label: 'Token / API key', value },
    { kind: 'endpoint', label: 'Endpoint', value: '' },
  ];
  if (type === 'link') return [{ kind: 'url', label: 'Link de acesso', value }];
  if (type === 'code') return [{ kind: 'code', label: 'Código', value }];
  return [{ kind: 'text', label: 'Credencial', value }];
}
function normalizeLevel(c) {
  const type = c?.type || 'login';
  const fields = Array.isArray(c?.fields) && c.fields.length
    ? c.fields.map((f) => ({ kind: f.kind || 'text', label: f.label || FIELD_KINDS[f.kind]?.label || 'Campo', value: f.value || '' }))
    : presetFields(type, type === 'login' ? '' : (c?.value || ''));
  return { label: c?.label || 'Principal', type, value: c?.value || '', fields };
}

export default function DeliverCredentials() {
  const { subscriptionId, groupId, userId } = useParams();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState(null);
  const [sub, setSub] = useState(null);
  const [payment, setPayment] = useState(null);
  const [saving, setSaving] = useState(false);
  /* Só o principal aberto ao abrir; demais itens/seções colapsados. */
  const [openCred, setOpenCred] = useState(0);
  const [openEndpoints, setOpenEndpoints] = useState(false);
  const [showPass, setShowPass] = useState({});
  const [form, setForm] = useState({
    credential_type: 'login', credential_value: '', instructions: '',
    gateway_url: '', base_url: '', endpoints: [{ label: 'Principal', url: '' }],
    credential_levels: [normalizeLevel({ label: 'Principal', type: 'login' })],
    video_url: '', downloads: [],
    download_url: '', steps_text: '', status: 'pending', delivered_at: null,
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      /* Pagamento Via Parceiro pode não ter subscription_id: nesse caso a
       * fila abre por grupo+cliente e aqui resolvemos a assinatura mais
       * recente do par (ou montamos a entrega só com grupo+cliente). */
      const SUB_SELECT = `id, status, created_at, user_id, group_id, service_id,
          user:user_id (id, name, email),
          group:group_id (id, name, credential_mode, tags, video_url, downloads, download_url, how_it_works,
            service:service_id (id, name, video_url, downloads, how_it_works))`;
      let subscription = null;
      if (subscriptionId) {
        const { data, error: subError } = await supabase
          .from('user_subscriptions').select(SUB_SELECT).eq('id', subscriptionId).single();
        if (subError) throw subError;
        subscription = data;
      } else {
        const { data } = await supabase
          .from('user_subscriptions').select(SUB_SELECT)
          .eq('group_id', groupId).eq('user_id', userId)
          .order('created_at', { ascending: false }).limit(1);
        subscription = data?.[0] || null;
        if (!subscription) {
          const [groupRes, userRes] = await Promise.all([
            supabase.from('groups')
              .select(`id, name, credential_mode, tags, video_url, downloads, download_url, how_it_works,
                service:service_id (id, name, video_url, downloads, how_it_works)`)
              .eq('id', groupId).single(),
            supabase.from('users').select('id, name, email').eq('id', userId).single(),
          ]);
          if (groupRes.error) throw groupRes.error;
          subscription = {
            id: null, status: 'active', created_at: null,
            user_id: userId, group_id: groupId,
            user: userRes.data || null, group: groupRes.data,
          };
        }
      }
      setSub(subscription);

      const [payRes, credRes] = await Promise.all([
        supabase.from('payments')
          .select('id, amount, method, paid_at, created_at, status')
          .eq('group_id', subscription.group_id).eq('user_id', subscription.user_id)
          .eq('status', 'paid')
          .order('created_at', { ascending: false }).limit(1),
        supabase.from('member_credentials').select('*')
          .eq('group_id', subscription.group_id).eq('user_id', subscription.user_id)
          .maybeSingle(),
      ]);
      setPayment(payRes.data?.[0] || null);
      const cred = credRes.data;
      if (cred) {
        setForm({
          credential_type: cred.credential_type || 'login',
          credential_value: cred.credential_value || '',
          instructions: cred.instructions || '',
          gateway_url: cred.gateway_url || '',
          base_url: cred.base_url || '',
          endpoints: cred.endpoints?.length ? cred.endpoints
            : [{ label: 'Principal', url: cred.gateway_url || '' },
               ...(cred.base_url ? [{ label: 'Alternativo', url: cred.base_url }] : [])],
          credential_levels: cred.credential_levels?.length ? cred.credential_levels.map(normalizeLevel)
            : [normalizeLevel({ label: 'Principal', type: cred.credential_type || 'login', value: cred.credential_value || '' })],
          video_url: cred.video_url || '',
          downloads: cred.downloads || [],
          download_url: cred.download_url || '',
          steps_text: (cred.steps || []).join('\n'),
          status: cred.status || 'pending',
          delivered_at: cred.delivered_at || null,
        });
      }
    } catch (err) {
      console.error('DeliverCredentials load error:', err);
      setError('Não foi possível carregar esta entrega. Confira o link ou volte para a fila.');
    } finally {
      setLoading(false);
    }
  }, [subscriptionId, groupId, userId]);

  useEffect(() => { load(); }, [load]);

  const set = (field, value) => setForm((prev) => ({ ...prev, [field]: value }));
  const listOps = (field) => ({
    update: (i, patch) => set(field, form[field].map((x, j) => (j === i ? { ...x, ...patch } : x))),
    remove: (i) => set(field, form[field].filter((_, j) => j !== i)),
    add: (item) => set(field, [...form[field], item]),
  });
  const credOps = listOps('credential_levels');
  const epOps = listOps('endpoints');

  const save = async (deliver) => {
    if (!sub) return;
    if (deliver && !form.credential_levels.some((c) => (c.fields || []).some((f) => f.value?.trim())) && !form.credential_value.trim()) {
      setToast({ type: 'error', message: 'Preencha a credencial do cliente antes de marcar entregue.' });
      scrollAdminToTop();
      return;
    }
    setSaving(true);
    setError('');
    const nowIso = new Date().toISOString();
    const downloads = cleanDownloads(form.downloads);
    const endpoints = form.endpoints
      .map((e) => ({ label: e.label?.trim() || 'Endpoint', url: e.url?.trim() || '' }))
      .filter((e) => e.url);
    const credentialLevels = form.credential_levels
      .map((c) => {
        const fields = (c.fields || [])
          .map((f) => ({ kind: f.kind || 'text', label: f.label?.trim() || FIELD_KINDS[f.kind]?.label || 'Campo', value: f.value?.trim() || '' }))
          .filter((f) => f.value);
        return {
          label: c.label?.trim() || 'Credencial', type: c.type || 'login', fields,
          value: fields.map((f) => `${f.label}: ${f.value}`).join(' · '),
        };
      })
      .filter((c) => c.fields.length);
    const principal = credentialLevels[0];
    const payload = {
      group_id: sub.group_id,
      user_id: sub.user_id,
      subscription_id: sub.id,
      credential_type: principal?.type || form.credential_type,
      credential_value: principal?.value || form.credential_value.trim() || null,
      credential_levels: credentialLevels,
      endpoints,
      instructions: form.instructions.trim() || null,
      gateway_url: endpoints[0]?.url || credentialLevels[0]?.fields.find((f) => f.kind === 'endpoint')?.value || form.gateway_url.trim() || null,
      base_url: endpoints[1]?.url || form.base_url.trim() || null,
      video_url: form.video_url || null,
      downloads,
      download_url: downloads[0]?.url || form.download_url || null,
      steps: form.steps_text.split('\n').map((x) => x.trim()).filter(Boolean),
      status: deliver ? 'delivered' : 'pending',
      delivered_at: deliver ? (form.delivered_at || nowIso) : null,
      updated_at: nowIso,
    };
    try {
      // delivered_by só entra se a coluna existir; sem ela, salva sem.
      const adminId = (await supabase.auth.getUser()).data.user?.id || null;
      let res = await supabase.from('member_credentials')
        .upsert(deliver ? { ...payload, delivered_by: adminId } : payload,
          { onConflict: 'group_id,user_id' })
        .select('id, status, delivered_at').single();
      if (res.error && /delivered_by|downloads|endpoints|credential_levels/.test(res.error.message || '')) {
        const { downloads: _d, endpoints: _e, credential_levels: _c, ...semNovos } = payload;
        res = await supabase.from('member_credentials')
          .upsert(semNovos, { onConflict: 'group_id,user_id' })
          .select('id, status, delivered_at').single();
      }
      if (res.error) throw res.error;
      setForm((prev) => ({
        ...prev,
        status: res.data.status,
        delivered_at: res.data.delivered_at,
      }));
      setToast(deliver
        ? 'Credenciais entregues — o cliente já vê em Minhas Credenciais.'
        : 'Rascunho salvo como pendente (cliente ainda não vê).');
      scrollAdminToTop();
    } catch (err) {
      console.error('DeliverCredentials save error:', err);
      setToast({ type: 'error', message: 'Não foi possível salvar. Tente de novo.' });
      scrollAdminToTop();
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <p className="deliver-empty">Carregando entrega…</p>;
  if (error || !sub) {
    return (
      <div className="deliver-page">
        <p className="deliver-error" role="alert">{error || 'Entrega não encontrada.'}</p>
        <button type="button" className="deliver-back" onClick={() => navigate('/admin')}>
          <ArrowLeft size={15} aria-hidden /> Voltar para a fila do operador
        </button>
      </div>
    );
  }

  const mode = credentialMode(sub.group);
  const paidAt = payment?.paid_at || payment?.created_at || sub.created_at;
  const deadline = businessDeadline(paidAt);
  const delivered = form.status === 'delivered';

  /* Gabriel (26/12/2026): se plataforma/grupo já têm vídeo, downloads ou
   * passo a passo cadastrados, a entrega NÃO pede de novo — oculta o campo
   * e o cliente já recebe direto pelo cadastro da plataforma/grupo
   * (ServiceCredentials resolve grupo -> plataforma). Só pede o que falta.
   * Na entrega fica sempre só a credencial do cliente, URL de acesso/
   * endpoint e login/senha. */
  const registered = resolveGroupContent(sub.group, sub.group?.service);
  const hasVideo = Boolean(registered.videoUrl);
  const hasDownloads = registered.downloads.length > 0;
  const hasSteps = Boolean(registered.howItWorks);
  const alreadyRegistered = [
    hasVideo && 'Vídeo tutorial',
    hasDownloads && 'downloads',
    hasSteps && 'passo a passo',
  ].filter(Boolean);

  return (
    <div className="deliver-page">
      <AdminToast toast={toast} onClose={() => setToast(null)} />
      <button type="button" className="deliver-back" onClick={() => navigate('/admin')}>
        <ArrowLeft size={15} aria-hidden /> Voltar para a fila do operador
      </button>

      <h1 className="deliver-title">
        <KeyRound size={22} aria-hidden /> Entregar credenciais
      </h1>

      <section className="deliver-card deliver-summary">
        <p className="deliver-client">
          <UserRound size={16} aria-hidden />
          {sub.user?.name || sub.user?.email || 'Cliente'}
          {sub.user?.email && sub.user?.name ? <span> · {sub.user.email}</span> : null}
        </p>
        <p className="deliver-meta">
          {sub.group?.service?.name || 'Plataforma'} · {sub.group?.name || 'Grupo'}
          {' · '}{mode === 'individual' ? 'Via Parceiro — credencial individual' : 'Grupo compartilhado'}
        </p>
        <p className="deliver-meta">
          Pagou em {fmtDateTime(paidAt)}
          {mode === 'individual' && deadline
            ? ` · prazo de entrega (48h úteis): até ${fmtDateTime(deadline)}`
            : ''}
        </p>
        <span className={`deliver-badge ${delivered ? 'is-delivered' : 'is-pending'}`}>
          {delivered
            ? <><BadgeCheck size={13} aria-hidden /> Entregue em {fmtDateTime(form.delivered_at)}</>
            : <><Clock3 size={13} aria-hidden /> Aguardando entrega</>}
        </span>
        <p className="deliver-links">
          <Link to={`/admin/subscriptions/${sub.id}`}>Ver assinatura</Link>
          {sub.user?.id && <Link to={`/admin/users/${sub.user.id}`}>Ver cliente</Link>}
          {sub.group_id && <Link to={`/admin/groups/${sub.group_id}/manage`}>Ver grupo</Link>}
        </p>
      </section>

      <section className="deliver-card">
        <div className="form-grid">
          <div className="form-group deliver-wide deliver-list">
            <label><Layers size={16} aria-hidden /> Credenciais por nível
              <span className="de-count">{form.credential_levels.length}</span></label>
            <p className="de-hint">Uma credencial por nível (principal, outro nível, reserva…). A primeira é a principal que o cliente vê em destaque.</p>
            {form.credential_levels.map((c, i) => {
              const open = openCred === i;
              const setFields = (fields) => credOps.update(i, { fields });
              const setField = (j, patch) => setFields(c.fields.map((f, k) => (k === j ? { ...f, ...patch } : f)));
              return (
              <div key={i} className={`de-row${open ? '' : ' is-collapsed'}`}>
                <div className="de-row-head">
                  <span className="de-index" aria-hidden>{i + 1}</span>
                  <button type="button" className="de-toggle" aria-expanded={open}
                    onClick={() => setOpenCred(open ? -1 : i)}>
                    {c.label || `Credencial ${i + 1}`}
                    <ChevronDown size={16} aria-hidden className={open ? 'is-open' : ''} />
                  </button>
                  {open && (<>
                  <input value={c.label} aria-label={`Rótulo da credencial ${i + 1}`}
                    placeholder="Rótulo (ex.: Principal, Nível 2)"
                    onChange={(e) => credOps.update(i, { label: e.target.value })} />
                  <select value={c.type} aria-label={`Tipo da credencial ${i + 1}`}
                    onChange={(e) => {
                      const type = e.target.value;
                      const keep = Object.fromEntries(c.fields.map((f) => [f.kind, f.value]));
                      const fields = presetFields(type).map((f) => ({ ...f, value: keep[f.kind] || '' }));
                      credOps.update(i, { type, fields });
                    }}>
                    <option value="login">Perfil individual (e-mail + senha)</option>
                    <option value="api_key">API (token + endpoint)</option>
                    <option value="token">Token (token + endpoint)</option>
                    <option value="link">Link de acesso</option>
                    <option value="code">Código</option>
                    <option value="custom">Outro</option>
                  </select>
                  {form.credential_levels.length > 1 && (
                    <button type="button" className="de-remove" onClick={() => credOps.remove(i)}
                      aria-label={`Remover credencial ${i + 1}`}><Trash2 size={16} aria-hidden /> Remover</button>
                  )}
                  </>)}
                </div>
                {open && (<>
                {c.fields.map((f, j) => {
                  const meta = FIELD_KINDS[f.kind] || FIELD_KINDS.text;
                  const passKey = `${i}-${j}`;
                  const isPass = f.kind === 'password';
                  return (
                    <div key={j} className="de-field">
                      <label htmlFor={`cred-${i}-${j}`}>{f.label || meta.label}</label>
                      <div className="de-field-row">
                        <input id={`cred-${i}-${j}`} autoComplete="off" spellCheck={false}
                          type={isPass && !showPass[passKey] ? 'password' : meta.input === 'password' ? 'text' : meta.input}
                          value={f.value} placeholder={meta.placeholder}
                          onChange={(e) => setField(j, { value: e.target.value })} />
                        {isPass && (
                          <button type="button" className="de-eye"
                            aria-label={showPass[passKey] ? 'Ocultar senha' : 'Mostrar senha'}
                            title={showPass[passKey] ? 'Ocultar senha' : 'Mostrar senha'}
                            onClick={() => setShowPass((prev) => ({ ...prev, [passKey]: !prev[passKey] }))}>
                            {showPass[passKey] ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
                          </button>
                        )}
                        {c.fields.length > 1 && (
                          <button type="button" className="de-remove de-remove-field"
                            aria-label={`Remover campo ${f.label || meta.label}`}
                            onClick={() => setFields(c.fields.filter((_, k) => k !== j))}>
                            <Trash2 size={15} aria-hidden />
                          </button>
                        )}
                      </div>
                      <input className="de-field-label" value={f.label}
                        aria-label={`Rótulo do campo ${j + 1} da credencial ${i + 1}`}
                        placeholder="Rótulo do campo"
                        onChange={(e) => setField(j, { label: e.target.value })} />
                    </div>
                  );
                })}
                <div className="de-add-field">
                  <span>Adicionar campo:</span>
                  {Object.entries(FIELD_KINDS).map(([kind, meta]) => (
                    <button key={kind} type="button" className="de-add-btn"
                      onClick={() => setFields([...c.fields, { kind, label: meta.label, value: '' }])}>
                      <Plus size={13} aria-hidden /> {meta.label}
                    </button>
                  ))}
                </div>
                </>)}
              </div>
              );
            })}
            <div className="de-add">
              <button type="button" className="de-add-btn"
                onClick={() => { credOps.add(normalizeLevel({ label: `Nível ${form.credential_levels.length + 1}`, type: 'login' })); setOpenCred(form.credential_levels.length); }}>
                <Plus size={14} aria-hidden /> Adicionar credencial
              </button>
            </div>
          </div>
          <div className="form-group deliver-wide">
            <label htmlFor="deliver-instructions">Observações para o cliente (opcional)</label>
            <textarea id="deliver-instructions" rows={2}
              value={form.instructions}
              onChange={(e) => set('instructions', e.target.value)}
              placeholder="como usar, cota, validade…" />
          </div>
          <div className="form-group deliver-wide deliver-list">
            <label><Globe size={16} aria-hidden /> Endpoints / URLs de acesso
              <span className="de-count">{form.endpoints.length}</span>
              <button type="button" className="de-toggle de-toggle-inline" aria-expanded={openEndpoints}
                onClick={() => setOpenEndpoints(!openEndpoints)}>
                {openEndpoints ? 'Fechar' : 'Abrir'}
                <ChevronDown size={16} aria-hidden className={openEndpoints ? 'is-open' : ''} />
              </button></label>
            <p className="de-hint">Pode ter 2 ou 3 endpoints (principal, alternativo…). URLs DividePass — nunca domínio do fornecedor.</p>
            {openEndpoints && (<>
            {form.endpoints.map((e, i) => (
              <div key={i} className="de-row">
                <div className="de-row-head">
                  <span className="de-index" aria-hidden>{i + 1}</span>
                  <input value={e.label} aria-label={`Rótulo do endpoint ${i + 1}`}
                    placeholder="Rótulo (ex.: Principal, Alternativo)"
                    onChange={(ev) => epOps.update(i, { label: ev.target.value })} />
                  {form.endpoints.length > 1 && (
                    <button type="button" className="de-remove" onClick={() => epOps.remove(i)}
                      aria-label={`Remover endpoint ${i + 1}`}><Trash2 size={16} aria-hidden /> Remover</button>
                  )}
                </div>
                <input value={e.url} autoComplete="off" aria-label={`URL do endpoint ${i + 1}`}
                  placeholder="https://…"
                  onChange={(ev) => epOps.update(i, { url: ev.target.value })} />
              </div>
            ))}
            <div className="de-add">
              <button type="button" className="de-add-btn"
                onClick={() => { epOps.add({ label: form.endpoints.length === 1 ? 'Alternativo' : `Endpoint ${form.endpoints.length + 1}`, url: '' }); setOpenEndpoints(true); }}>
                <Plus size={14} aria-hidden /> Adicionar endpoint
              </button>
            </div>
                      </>)}
          </div>
          {alreadyRegistered.length > 0 && (
            <p className="deliver-registered deliver-wide">
              <CheckCircle2 size={16} aria-hidden />
              <span>
                {alreadyRegistered.length > 1
                  ? `${alreadyRegistered.slice(0, -1).join(', ')} e ${alreadyRegistered.at(-1)}`
                  : alreadyRegistered[0]} já cadastrado
                {alreadyRegistered.length > 1 ? 's' : ''} na plataforma/grupo —
                vai direto para o cliente, sem pedir de novo aqui.
              </span>
            </p>
          )}
          {!hasVideo && (
            <MediaUploadField kind="video" label="Vídeo tutorial — subir ou URL DividePass"
              value={form.video_url} onChange={(v) => set('video_url', v)} scopeId={sub.group_id} />
          )}
          {!hasDownloads && (
            <DownloadsEditor value={form.downloads} legacyUrl={form.download_url}
              onChange={(v) => set('downloads', v)} scopeId={sub.group_id} />
          )}
          {!hasSteps && (
            <div className="form-group deliver-wide">
              <label htmlFor="deliver-steps">Passo a passo (um por linha)</label>
              <textarea id="deliver-steps" rows={3}
                value={form.steps_text}
                onChange={(e) => set('steps_text', e.target.value)}
                placeholder={'Baixe o aplicativo\nEntre com o acesso acima\nPronto'} />
            </div>
          )}
        </div>

        <div className="deliver-actions">
          <button type="button" className="deliver-draft" disabled={saving}
            onClick={() => save(false)}>
            <Save size={15} aria-hidden /> Salvar pendente
          </button>
          <button type="button" className="deliver-submit" disabled={saving}
            onClick={() => save(true)}>
            <PackageCheck size={16} aria-hidden />
            {saving ? 'Salvando…' : delivered ? 'Salvar e manter entregue' : 'Salvar e marcar entregue'}
          </button>
        </div>
        <p className="deliver-hint">
          Ao marcar entregue, o cliente vê a credencial em Minhas Credenciais.
          Compra definitiva, sem garantia/reembolso — o suporte segue pelo ticket.
        </p>
      </section>
    </div>
  );
}
