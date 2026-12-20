import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { UserRoundX, Eye } from 'lucide-react';
import { supabase } from '../../lib/supabase';

// Pagina propria por URL (/admin/onboarding): quem comecou o onboarding e
// parou no meio. Substitui o pop-up fora de centro que exigia scroll.
function OnboardingAdmin() {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  useEffect(() => {
    (async () => {
      setLoading(true);
      const { data } = await supabase
        .from('users')
        .select('id, name, email, onboarding_started_at, onboarding_step, onboarding_completed_at, created_at')
        .not('onboarding_started_at', 'is', null)
        .is('onboarding_completed_at', null)
        .order('onboarding_started_at', { ascending: false });
      setUsers(data || []);
      setLoading(false);
    })();
  }, []);

  const filtered = users.filter((u) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      (u.name || '').toLowerCase().includes(q) ||
      (u.email || '').toLowerCase().includes(q) ||
      (u.onboarding_step || '').toLowerCase().includes(q)
    );
  });

  const formatDate = (value) =>
    value
      ? `${new Date(value).toLocaleDateString('pt-BR')} às ${new Date(value).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
      : '—';

  return (
    <div className="fade-in">
      <div className="admin-header" style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem' }}>
        <h1>Onboarding incompleto</h1>
        <input
          type="text"
          placeholder="Buscar..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ padding: '0.5rem 0.75rem', borderRadius: '0.5rem', border: '1px solid var(--border)', background: 'var(--background)', color: 'var(--text-main)', minWidth: '200px' }}
        />
      </div>
      <p style={{ color: 'var(--text-muted)', marginBottom: '1.25rem' }}>
        {loading
          ? 'Carregando...'
          : `${filtered.length} pessoa(s) começaram o onboarding e ainda não concluíram.`}
      </p>

      {loading ? (
        <div className="loading-state">
          <div className="loading-spinner" />
          <span>Carregando dados...</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          <UserRoundX size={32} />
          <p>Ninguém parado no meio do onboarding. 🎉</p>
        </div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table className="admin-table" style={{ width: '100%' }}>
            <thead>
              <tr>
                <th>Usuário</th>
                <th>Parou em</th>
                <th>Começou em</th>
                <th>Cadastro</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((u) => (
                <tr key={u.id}>
                  <td>
                    <strong>{u.name || 'Sem nome'}</strong>
                    <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{u.email}</div>
                  </td>
                  <td>{u.onboarding_step || '—'}</td>
                  <td>{formatDate(u.onboarding_started_at)}</td>
                  <td>{formatDate(u.created_at)}</td>
                  <td>
                    <Link to={`/admin/users/${u.id}`} className="btn btn-primary btn-sm" style={{ fontSize: '0.85rem' }}>
                      <Eye size={14} /> Ver usuário
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default OnboardingAdmin;
