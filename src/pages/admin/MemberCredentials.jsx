import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import MediaUploadField from '../../components/MediaUploadField';
import DownloadsEditor from '../../components/DownloadsEditor';
import { cleanDownloads } from '../../lib/downloads';

/* Credencial individual por membro (modo individual / via parceiro).
 * Cada pessoa vê só a própria (RLS em member_credentials); aqui o admin/dono
 * cadastra, edita e marca entregue/pendente. Se a tabela ainda não existe
 * (migration não aplicada), mostra aviso em vez de quebrar a tela. */
export default function MemberCredentials({ groupId, members }) {
  const [rows, setRows] = useState({});
  const [missingTable, setMissingTable] = useState(false);
  const [saving, setSaving] = useState('');

  useEffect(() => {
    if (!groupId) return;
    supabase.from('member_credentials').select('*').eq('group_id', groupId)
      .then(({ data, error }) => {
        if (error) { setMissingTable(true); return; }
        setRows(Object.fromEntries((data || []).map((r) => [r.user_id, r])));
      });
  }, [groupId]);

  if (!groupId) return <p>Salve o grupo primeiro para cadastrar credenciais individuais.</p>;
  if (missingTable) {
    return <p>⚠️ Tabela <code>member_credentials</code> ainda não existe — aplicar a migration
      <code> credential-mode-migration.sql</code> para liberar o cadastro por pessoa.</p>;
  }

  const save = async (member) => {
    const row = rows[member.user_id] || {};
    setSaving(member.user_id);
    const payload = {
      group_id: groupId,
      user_id: member.user_id,
      credential_type: row.credential_type || 'api_key',
      credential_value: row.credential_value || null,
      instructions: row.instructions || null,
      gateway_url: row.gateway_url || null,
      base_url: row.base_url || null,
      video_url: row.video_url || null,
      downloads: cleanDownloads(row.downloads),
      download_url: cleanDownloads(row.downloads)[0]?.url || row.download_url || null,
      steps: row.steps_text ? row.steps_text.split('\n').map((x) => x.trim()).filter(Boolean) : (row.steps || null),
      status: row.status || 'pending',
      delivered_at: row.status === 'delivered' ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    };
    let { data, error } = await supabase.from('member_credentials')
      .upsert(payload, { onConflict: 'group_id,user_id' }).select().single();
    if (error && /downloads/.test(error.message || '')) {
      // migration de downloads ainda não aplicada: salva sem a coluna nova
      const { downloads: _omit, ...semDownloads } = payload;
      ({ data, error } = await supabase.from('member_credentials')
        .upsert(semDownloads, { onConflict: 'group_id,user_id' }).select().single());
    }
    setSaving('');
    if (error) { alert('Erro ao salvar: ' + error.message); return; }
    setRows((prev) => ({ ...prev, [member.user_id]: data }));
  };

  const set = (userId, field, value) =>
    setRows((prev) => ({ ...prev, [userId]: { ...(prev[userId] || {}), [field]: value } }));

  return (
    <div>
      <p className="section-desc">
        Modo individual: cada assinante recebe a própria credencial e vê só a dele em
        Minhas Credenciais. Status <strong>pendente</strong> = ainda não liberada;
        <strong> entregue</strong> = visível para a pessoa.
      </p>
      {(members || []).map((m) => {
        const row = rows[m.user_id] || {};
        return (
          <div key={m.user_id} className="form-grid" style={{ alignItems: 'end', marginBottom: '0.75rem' }}>
            <div className="form-group">
              <label>{m.user?.name || m.user?.email || m.user_id}</label>
              <select value={row.credential_type || 'api_key'}
                onChange={(e) => set(m.user_id, 'credential_type', e.target.value)}>
                <option value="api_key">Chave de API</option>
                <option value="token">Token</option>
                <option value="login">Login individual</option>
                <option value="link">Link</option>
                <option value="code">Código</option>
              </select>
            </div>
            <div className="form-group">
              <label>Credencial da pessoa</label>
              <input value={row.credential_value || ''} autoComplete="off"
                onChange={(e) => set(m.user_id, 'credential_value', e.target.value)}
                placeholder="token / chave / login só desta pessoa" />
            </div>
            <div className="form-group">
              <label>Instruções (opcional)</label>
              <input value={row.instructions || ''}
                onChange={(e) => set(m.user_id, 'instructions', e.target.value)}
                placeholder="como usar, cota, validade…" />
            </div>
            <div className="form-group"><label>URL do gateway</label>
              <input value={row.gateway_url || ''} onChange={(e) => set(m.user_id, 'gateway_url', e.target.value)} placeholder="https://…" /></div>
            <div className="form-group"><label>Base URL</label>
              <input value={row.base_url || ''} onChange={(e) => set(m.user_id, 'base_url', e.target.value)} placeholder="https://…/v1" /></div>
            <MediaUploadField kind="video" label="Vídeo — subir ou URL DividePass"
              value={row.video_url || ''} onChange={(v) => set(m.user_id, 'video_url', v)} scopeId={groupId} />
            <DownloadsEditor value={row.downloads} legacyUrl={row.download_url}
              onChange={(v) => set(m.user_id, 'downloads', v)} scopeId={groupId} />
            <div className="form-group"><label>Passos (um por linha)</label>
              <textarea rows={3} value={row.steps_text ?? (row.steps || []).join('\n')}
                onChange={(e) => set(m.user_id, 'steps_text', e.target.value)} /></div>
            <div className="form-group">
              <label>Status</label>
              <select value={row.status || 'pending'}
                onChange={(e) => set(m.user_id, 'status', e.target.value)}>
                <option value="pending">Pendente</option>
                <option value="delivered">Entregue</option>
                <option value="revoked">Revogada</option>
              </select>
            </div>
            <button type="button" className="btn btn-sm btn-primary"
              disabled={saving === m.user_id} onClick={() => save(m)}>
              {saving === m.user_id ? 'Salvando…' : 'Salvar'}
            </button>
          </div>
        );
      })}
      {(!members || members.length === 0) && <p>Nenhum membro ainda neste grupo.</p>}
    </div>
  );
}
