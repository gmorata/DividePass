import { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  Loader2, ChevronDown, ChevronUp, Mail, Phone, Calendar,
  Search, Copy, Check, Users, Sparkles,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import './InterestList.css';

const VIABLE_MIN = 4;

const KIND_LABELS = {
  interested: 'Quer participar',
  join: 'Quer entrar em grupo',
  current: 'Já tem a assinatura',
  share: 'Quer compartilhar a dele',
};

function normalizeName(name) {
  return (name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim();
}

function InterestList() {
  const [platforms, setPlatforms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState(null);
  const [search, setSearch] = useState('');
  const [onlyViable, setOnlyViable] = useState(false);
  const [messageFor, setMessageFor] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        setLoading(true);
        const [interestRes, onboardingRes, servicesRes] = await Promise.all([
          supabase
            .from('group_interest')
            .select('id, user_id, service_id, message, created_at, user:user_id (id, name, email, phone), service:service_id (id, name, full_name, color, icon, icon_url)')
            .order('created_at', { ascending: false }),
          supabase
            .from('user_onboarding_interests')
            .select('id, user_id, platform_id, platform_name, kind, is_custom, created_at, user:user_id (id, name, email, phone)')
            .order('created_at', { ascending: false })
            .limit(2000),
          supabase
            .from('streaming_services')
            .select('id, name, full_name, color, icon, icon_url'),
        ]);
        if (interestRes.error) throw interestRes.error;
        if (onboardingRes.error) throw onboardingRes.error;

        const serviceById = new Map((servicesRes.data || []).map(s => [s.id, s]));
        const serviceByName = new Map(
          (servicesRes.data || []).flatMap(s => [
            [normalizeName(s.name), s],
            [normalizeName(s.full_name), s],
          ])
        );

        const byPlatform = new Map();
        const ensure = (key, service, fallbackName) => {
          if (!byPlatform.has(key)) {
            byPlatform.set(key, {
              key,
              service: service || null,
              name: service?.full_name || service?.name || fallbackName || 'Plataforma',
              people: new Map(),
            });
          }
          return byPlatform.get(key);
        };
        const addPerson = (platform, entry) => {
          const existing = platform.people.get(entry.userId);
          if (!existing) {
            platform.people.set(entry.userId, { ...entry, origins: [entry.origin] });
          } else {
            if (!existing.origins.includes(entry.origin)) existing.origins.push(entry.origin);
            if (entry.message && !existing.message) existing.message = entry.message;
            if (entry.createdAt > existing.createdAt) existing.createdAt = entry.createdAt;
            existing.wantsGroup = existing.wantsGroup || entry.wantsGroup;
          }
        };

        (interestRes.data || []).forEach(e => {
          const service = e.service || serviceById.get(e.service_id);
          const platform = ensure(service?.id || `svc-${e.service_id}`, service);
          addPerson(platform, {
            userId: e.user_id,
            user: e.user,
            origin: 'Lista de espera',
            message: e.message,
            createdAt: e.created_at,
            wantsGroup: true,
          });
        });

        (onboardingRes.data || []).forEach(e => {
          const service = serviceById.get(e.platform_id)
            || serviceByName.get(normalizeName(e.platform_name));
          const key = service?.id || `name-${normalizeName(e.platform_name)}`;
          const platform = ensure(key, service, e.platform_name);
          addPerson(platform, {
            userId: e.user_id,
            user: e.user,
            origin: `Onboarding · ${KIND_LABELS[e.kind] || e.kind}`,
            message: null,
            createdAt: e.created_at,
            wantsGroup: e.kind === 'interested' || e.kind === 'join',
          });
        });

        const list = [...byPlatform.values()]
          .map(p => {
            const people = [...p.people.values()]
              .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
            const waiting = people.filter(person => person.wantsGroup).length;
            return { ...p, people, waiting, viable: waiting >= VIABLE_MIN };
          })
          .sort((a, b) => b.waiting - a.waiting || b.people.length - a.people.length);

        setPlatforms(list);
        setExpanded(list[0]?.key || null);
        setError('');
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const filtered = useMemo(() => {
    const q = normalizeName(search);
    return platforms.filter(p => {
      if (onlyViable && !p.viable) return false;
      if (!q) return true;
      if (normalizeName(p.name).includes(q)) return true;
      return p.people.some(person =>
        normalizeName(person.user?.name).includes(q)
        || normalizeName(person.user?.email).includes(q));
    });
  }, [platforms, search, onlyViable]);

  const totalWaiting = platforms.reduce((sum, p) => sum + p.waiting, 0);
  const viableCount = platforms.filter(p => p.viable).length;

  const buildMessage = (platform) => {
    const firstNames = platform.people
      .filter(p => p.wantsGroup)
      .map(p => (p.user?.name || '').split(' ')[0])
      .filter(Boolean);
    return `Olá! Aqui é da DividePass 💜\n\n`
      + `Vocês demonstraram interesse em dividir a assinatura de ${platform.name} e já temos ${platform.waiting} pessoas na lista de espera — gente suficiente para formar um novo grupo!\n\n`
      + `Vamos abrir o grupo de ${platform.name} e as vagas são limitadas. Para garantir a sua, é só entrar na plataforma e assinar o grupo assim que ele estiver disponível: https://dividepass.com\n\n`
      + `Qualquer dúvida, responde aqui que a gente ajuda. Obrigado pela paciência!`
      + (firstNames.length ? `\n\n(Interessados: ${firstNames.join(', ')})` : '');
  };

  const copyMessage = async (platform) => {
    try {
      await navigator.clipboard.writeText(buildMessage(platform));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setMessageFor(platform.key);
    }
  };

  const formatDate = (dateStr) => (dateStr
    ? new Date(dateStr).toLocaleDateString('pt-BR')
    : '');

  return (
    <div className="fade-in interest-list-page">
      <div className="admin-header">
        <div>
          <h1>Lista de Espera por Plataforma</h1>
          <p className="page-subtitle">
            {totalWaiting} interessados em formar grupo · {platforms.length} plataformas ·{' '}
            {viableCount} {viableCount === 1 ? 'pronta' : 'prontas'} para formar grupo
          </p>
        </div>
        <Link to="/admin/groups" className="btn btn-outline btn-sm">
          Voltar para Grupos
        </Link>
      </div>

      <div className="interest-toolbar">
        <div className="search-input-wrap">
          <Search size={16} />
          <input
            type="text"
            placeholder="Buscar plataforma ou pessoa..."
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
        <button
          type="button"
          className={`filter-btn ${onlyViable ? 'active' : ''}`}
          onClick={() => setOnlyViable(v => !v)}
        >
          <Sparkles size={14} /> Só prontas para formar grupo ({VIABLE_MIN}+)
        </button>
      </div>

      {error && <div className="error-banner">{error}</div>}

      {loading ? (
        <div className="loading-state">
          <Loader2 size={32} className="spin" />
          <p>Carregando lista de espera...</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          <p>Nenhuma plataforma encontrada{search ? ' para sua busca' : ''}.</p>
        </div>
      ) : (
        <div className="interest-accordion">
          {filtered.map((platform) => {
            const isExpanded = expanded === platform.key;
            const service = platform.service;
            return (
              <div
                key={platform.key}
                className={`service-section ${isExpanded ? 'expanded' : ''} ${platform.viable ? 'viable' : ''}`}
              >
                <button
                  className="service-header"
                  onClick={() => setExpanded(isExpanded ? null : platform.key)}
                >
                  <div className="service-info">
                    <div
                      className="service-icon"
                      style={{ backgroundColor: service?.color || '#6B7280' }}
                    >
                      {service?.icon_url ? (
                        <img src={service.icon_url} alt="" />
                      ) : (
                        service?.icon || platform.name?.[0] || '?'
                      )}
                    </div>
                    <div>
                      <h3>{platform.name}</h3>
                      <span className="service-meta">
                        <Users size={13} /> {platform.waiting}{' '}
                        {platform.waiting === 1 ? 'interessado' : 'interessados'} em formar grupo
                        {platform.people.length > platform.waiting
                          && ` · ${platform.people.length} no total`}
                      </span>
                    </div>
                    {platform.viable && (
                      <span className="viable-badge">
                        <Sparkles size={13} /> Pronto para formar grupo
                      </span>
                    )}
                  </div>
                  <div className="service-actions">
                    {isExpanded ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
                  </div>
                </button>

                {isExpanded && (
                  <div className="interest-entries">
                    <div className="platform-actions">
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => { setMessageFor(platform.key); setCopied(false); }}
                      >
                        Preparar mensagem para os {platform.waiting} interessados
                      </button>
                      <span className="platform-actions-hint">
                        Gera o texto pronto para copiar — nada é enviado automaticamente.
                      </span>
                    </div>

                    {messageFor === platform.key && (
                      <div className="message-preview">
                        <textarea readOnly rows={9} value={buildMessage(platform)} />
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => copyMessage(platform)}
                        >
                          {copied ? <Check size={14} /> : <Copy size={14} />}
                          {copied ? 'Copiado!' : 'Copiar mensagem'}
                        </button>
                      </div>
                    )}

                    {platform.people.map((person) => (
                      <div key={person.userId} className="interest-entry-card">
                        <div className="entry-user">
                          <div className="entry-avatar">
                            {person.user?.name?.[0]?.toUpperCase() || '?'}
                          </div>
                          <div className="entry-details">
                            <Link to={`/admin/users/${person.userId}`} className="entry-name-link">
                              <strong>{person.user?.name || 'Usuário'}</strong>
                            </Link>
                            <div className="entry-contact">
                              {person.user?.phone && (
                                <span className="contact-item">
                                  <Phone size={14} /> {person.user.phone}
                                </span>
                              )}
                              {person.user?.email && (
                                <span className="contact-item">
                                  <Mail size={14} /> {person.user.email}
                                </span>
                              )}
                            </div>
                            <div className="entry-origins">
                              {person.origins.map(origin => (
                                <span key={origin} className="origin-badge">{origin}</span>
                              ))}
                            </div>
                          </div>
                        </div>
                        <div className="entry-meta">
                          <span className="entry-date">
                            <Calendar size={14} /> {formatDate(person.createdAt)}
                          </span>
                          {person.message && (
                            <p className="entry-message">{person.message}</p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default InterestList;
