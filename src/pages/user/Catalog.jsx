import { useState, useMemo, useEffect, useCallback } from 'react';
import { useParams, Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronLeft, Check, BadgeCheck, Search, X, Bell, Pin, Star } from 'lucide-react';
import { useAppDataContext } from '../../contexts/AppDataContext';
import { supabase } from '../../lib/supabase';
import { attachGroupOwners, fetchAdminPublicProfile } from '../../lib/publicProfiles';
import { useAuth } from '../../hooks/useAuth';
import './Catalog.css';

const CYCLE_LABELS = {
  monthly: 'mês',
  quarterly: 'trimestre',
  semiannual: 'semestre',
  annual: 'ano',
};

const CATEGORIES = [
  { key: 'all', label: 'Todos', icon: '🔍' },
  { key: 'streaming', label: 'Streaming', icon: '📺' },
  { key: 'musica', label: 'Música', icon: '🎵' },
  { key: 'ia', label: 'IA', icon: '🤖' },
  { key: 'cursos', label: 'Cursos', icon: '🎓' },
  { key: 'produtividade', label: 'Produtividade', icon: '💼' },
  { key: 'ferramentas', label: 'Ferramentas', icon: '🛠' },
  { key: 'leitura', label: 'Leitura', icon: '📚' },
  { key: 'games', label: 'Games', icon: '🎮' },
  { key: 'saude', label: 'Saúde', icon: '🏋️' },
  { key: 'seguranca', label: 'Segurança', icon: '🔒' },
];

const CATEGORY_KEYWORDS = {
  streaming: ['filmes', 'series', 'video', 'streaming', 'tv', 'netflix', 'disney', 'max', 'prime', 'globoplay', 'paramount', 'apple tv', 'crunchyroll', 'mubi'],
  musica: ['musica', 'music', 'podcast', 'audio', 'spotify', 'deezer', 'tidal', 'audible'],
  ia: ['ia', 'ai', 'inteligencia', 'artificial', 'chatgpt', 'claude', 'gemini', 'midjourney', 'perplexity', 'cursor', 'elevenlabs', 'runway', 'gpt'],
  cursos: ['curso', 'cursos', 'educacao', 'aprender', 'estudar', 'alura', 'udemy', 'coursera', 'domestika', 'duolingo', 'rocketseat', 'aula'],
  produtividade: ['produtividade', 'trabalho', 'colaboracao', 'microsoft', 'google', 'notion', 'trello', 'clickup', 'slack', 'office'],
  ferramentas: ['design', 'edicao', 'marketing', 'canva', 'adobe', 'figma', 'semrush', 'envato', 'grammarly', 'criativo'],
  leitura: ['livro', 'leitura', 'kindle', 'scribd', 'readly', 'ebook', 'revista'],
  games: ['jogo', 'jogos', 'game', 'games', 'xbox', 'playstation', 'nintendo', 'geforce', 'gamer'],
  saude: ['saude', 'fitness', 'exercicio', 'bem estar', 'wellhub', 'strava', 'headspace', 'calm', 'academia'],
  seguranca: ['seguranca', 'vpn', 'senha', 'senhas', 'nordvpn', 'surfshark', 'bitwarden', '1password', 'protecao'],
};

const SORT_OPTIONS = [
  { key: 'popular', label: 'Mais populares' },
  { key: 'price_asc', label: 'Menor preço' },
  { key: 'price_desc', label: 'Maior preço' },
  { key: 'spots', label: 'Mais vagas' },
  { key: 'newest', label: 'Mais recentes' },
];

function Catalog() {
  const { serviceId } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const { streamingServices, getAvailableServices, isSubscribedToService } = useAppDataContext();

  const [search, setSearch] = useState('');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState(searchParams.get('categoria') || 'all');
  const [sortBy, setSortBy] = useState('popular');
  const [interestModal, setInterestModal] = useState(false);
  const [interestMsg, setInterestMsg] = useState('');
  const [interestSent, setInterestSent] = useState(false);
  const [waitlistState, setWaitlistState] = useState('idle'); // idle|sending|done
  const [extraGroups, setExtraGroups] = useState([]);
  const [adminUser, setAdminUser] = useState(null);

  const availableServices = getAvailableServices();
  const selectedService = serviceId
    ? streamingServices.find(s => s.id === serviceId || s.slug === serviceId)
    : null;

  const handleCategoryChange = (key) => {
    setSelectedCategory(key);
    if (key === 'all') {
      searchParams.delete('categoria');
    } else {
      searchParams.set('categoria', key);
    }
    setSearchParams(searchParams, { replace: true });
  };

  useEffect(() => {
    if (!selectedService || !serviceId) return;
    const serviceData = availableServices.find(s => s.id === serviceId || s.slug === serviceId);
    if (serviceData && serviceData.groups && serviceData.groups.length > 0) return;

    let cancelled = false;
    const fetchGroups = async () => {
      // Etapa 1: colunas seguras de groups; dono via public_profiles (sem e-mail).
      // Etapa 2 (hotfix): sem embed de credencial pre-compra (nao era exibido).
      const { data } = await supabase
        .from('groups')
        .select(`
          id, service_id, owner_id, name, slug, tags, status, price_per_slot,
          billing_cycle, available_cycles, max_size, has_slot_limit,
          verified, is_official, created_at,
          service:service_id (*),
          members:group_members (id, user_id, status)
        `)
        .eq('service_id', selectedService.id)
        .in('status', ['open', 'forming']);
      if (!cancelled && data) {
        const groupsWithOwners = await attachGroupOwners(data);
        if (!cancelled) setExtraGroups(groupsWithOwners);
      }
    };
    fetchGroups();
    return () => { cancelled = true; };
  }, [selectedService, serviceId, availableServices]);

  useEffect(() => {
    const allGroups = [...(selectedService?.groups || []), ...extraGroups];
    const hasNoOwner = allGroups.some(g => !g.owner);
    if (!hasNoOwner || adminUser) return;
    const fetchAdmin = async () => {
      const data = await fetchAdminPublicProfile();
      if (data) setAdminUser(data);
    };
    fetchAdmin();
  }, [extraGroups, selectedService, adminUser]);

  const getActiveMembers = (group) =>
    group.members?.filter(m => m.status === 'active').length || 0;

  const getSpots = useCallback((group, service) => {
    if (group.has_slot_limit === false) return Infinity;
    const maxSize = service?.max_group_size || group.max_size;
    return Math.max(0, maxSize - getActiveMembers(group));
  }, []);

  const isFull = (group, service) => {
    if (group.has_slot_limit === false) return false;
    return getSpots(group, service) === 0;
  };

  const formatCycleLabel = (group) => {
    const availableCycles = group.available_cycles || [group.billing_cycle || 'monthly'];
    if (availableCycles.length === 1) {
      return { label: `/${CYCLE_LABELS[availableCycles[0]] || 'mês'}`, multi: false };
    }
    return { label: availableCycles.map(c => CYCLE_LABELS[c] || c).join(' / '), multi: true };
  };

  const handleInterest = async () => {
    if (!selectedService || !user) return;
    try {
      const { error } = await supabase
        .from('group_interest')
        .upsert({
          service_id: selectedService.id,
          user_id: user.id,
          group_id: null,
          message: interestMsg || null,
        }, { onConflict: 'service_id, user_id', ignoreDuplicates: false });
      if (error && error.code !== '23505') {
        console.error(error);
      }
      setInterestSent(true);
      setTimeout(() => { setInterestModal(false); setInterestSent(false); setInterestMsg(''); }, 2000);
    } catch (err) {
      console.error(err);
    }
  };

  // Lista de espera com 1 clique (sem duplicar: unique service_id+user_id).
  const handleWaitlistOneClick = async () => {
    if (!selectedService) return;
    if (!user) {
      navigate('/register');
      return;
    }
    if (waitlistState !== 'idle') return;
    setWaitlistState('sending');
    const { error } = await supabase
      .from('group_interest')
      .upsert({
        service_id: selectedService.id,
        user_id: user.id,
        group_id: null,
        message: null,
      }, { onConflict: 'service_id, user_id', ignoreDuplicates: true });
    setWaitlistState(error && error.code !== '23505' ? 'idle' : 'done');
  };

  const serviceData = selectedService
    ? availableServices.find(s => s.id === serviceId || s.slug === serviceId)
    : null;
  const allServiceGroups = useMemo(() => {
    const fromContext = serviceData?.groups || [];
    if (fromContext.length > 0) return fromContext;
    return extraGroups;
  }, [serviceData?.groups, extraGroups]);
  const alreadySubscribed = selectedService ? isSubscribedToService(serviceId) : false;

  const filteredGroups = useMemo(() => {
    let result = allServiceGroups;
    if (search.trim()) {
      const q = search.toLowerCase();
      result = result.filter(g =>
        g.name?.toLowerCase().includes(q) ||
        g.tags?.some(t => t.toLowerCase().includes(q))
      );
    }
    if (verifiedOnly) {
      result = result.filter(g => g.verified);
    }
    // Sort: official groups first, then by created_at desc
    result = [...result].sort((a, b) => {
      if (a.is_official && !b.is_official) return -1;
      if (!a.is_official && b.is_official) return 1;
      return new Date(b.created_at) - new Date(a.created_at);
    });

    if (sortBy === 'price_asc') {
      result = [...result].sort((a, b) => a.price_per_slot - b.price_per_slot);
    } else if (sortBy === 'price_desc') {
      result = [...result].sort((a, b) => b.price_per_slot - a.price_per_slot);
    } else if (sortBy === 'spots') {
      result = [...result].sort((a, b) => getSpots(b, selectedService) - getSpots(a, selectedService));
    }
    return result;
  }, [allServiceGroups, search, verifiedOnly, sortBy, selectedService, getSpots]);

  const filteredServices = useMemo(() => {
    let result = availableServices;

    if (selectedCategory !== 'all') {
      result = result.filter(s => s.category === selectedCategory);
    }

    if (search.trim()) {
      const q = search.toLowerCase();
      result = result.filter(s => {
        if (s.name?.toLowerCase().includes(q)) return true;
        if (s.fullName?.toLowerCase().includes(q)) return true;
        if (s.category && CATEGORY_KEYWORDS[s.category]?.some(kw => kw.includes(q) || q.includes(kw))) return true;
        return false;
      });
    }

    result.sort((a, b) => {
      if (a.pinned && !b.pinned) return -1;
      if (!a.pinned && b.pinned) return 1;
      if (a.featured && !b.featured) return -1;
      if (!a.featured && b.featured) return 1;
      return 0;
    });

    return result;
  }, [availableServices, selectedCategory, search]);

  if (selectedService) {
    return (
      <div className="fade-in catalog-page">
        <button onClick={() => navigate(-1)} className="back-btn">
          <ChevronLeft size={18} />
          Voltar
        </button>

        <div className="catalog-detail-header">
          <div className="page-header">
            <h1>{selectedService.fullName || selectedService.name}</h1>
            <p>Escolha um grupo para fazer parte do rateio.</p>
          </div>
          <button className="btn-interest-header" onClick={() => setInterestModal(true)}>
            <Bell size={16} />
            Lista de Espera
          </button>
        </div>

        {alreadySubscribed && (
          <div className="info-banner">
            <Check size={18} />
            Você já possui uma assinatura ativa do {selectedService.name}.
            <Link to={`/dashboard/credentials/${selectedService?.slug || serviceId}`}>Ver credenciais</Link>
          </div>
        )}

        <div className="catalog-filters">
          <div className="search-input-wrap">
            <Search size={16} />
            <input
              type="text"
              placeholder="Buscar grupo..."
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
            {search && (
              <button className="search-clear" onClick={() => setSearch('')}>
                <X size={14} />
              </button>
            )}
          </div>
          <div className="catalog-filters-row">
            <button
              className={`filter-btn ${verifiedOnly ? 'active' : ''}`}
              onClick={() => setVerifiedOnly(!verifiedOnly)}
            >
              <BadgeCheck size={14} />
              Verificados
            </button>
            <select
              className="sort-select"
              value={sortBy}
              onChange={e => setSortBy(e.target.value)}
            >
              {SORT_OPTIONS.map(opt => (
                <option key={opt.key} value={opt.key}>{opt.label}</option>
              ))}
            </select>
          </div>
        </div>

        {!search && !filteredGroups.some(g => getSpots(g, selectedService) > 0) && (
          <div className="waitlist-cta">
            <div>
              <h3>{filteredGroups.length === 0
                ? `Ainda não há grupo aberto de ${selectedService.name}`
                : `Os grupos de ${selectedService.name} estão esgotados`}</h3>
              <p>
                Entre na lista de espera: quando juntarmos interessados suficientes,
                abrimos um novo grupo e avisamos você primeiro.
              </p>
            </div>
            {waitlistState === 'done' ? (
              <span className="waitlist-done"><Check size={18} /> Você está na lista de espera!</span>
            ) : (
              <button
                className="btn btn-primary waitlist-btn"
                onClick={handleWaitlistOneClick}
                disabled={waitlistState === 'sending'}
              >
                <Bell size={16} />
                {user ? 'Quero entrar na lista de espera' : 'Cadastre-se para entrar na lista de espera'}
              </button>
            )}
          </div>
        )}

        {filteredGroups.length === 0 && search && (
          <div className="empty-groups">
            <p>Nenhum grupo encontrado para sua busca.</p>
          </div>
        )}

        <div className="groups-grid">
          {filteredGroups.map(group => {
            const activeMembers = getActiveMembers(group);
            const spots = getSpots(group, selectedService);
            const full = isFull(group, selectedService);
            const hasSlotLimit = group.has_slot_limit !== false;
            const maxSize = hasSlotLimit ? (selectedService.max_group_size || group.max_size) : null;
            const cycleInfo = formatCycleLabel(group);

            return (
              <div
                key={group.id}
                className={`group-card ${full ? 'group-card-full' : ''}`}
                style={{ cursor: 'pointer' }}
                onClick={() => navigate(`/dashboard/groups/${group.slug || group.id}`)}
              >
                <div className="group-card-header">
                  <h3>
                    {group.name}
                    {group.verified && (
                      <span className="verified-badge" title="Grupo verificado pela DividePass">
                        <BadgeCheck size={20} />
                      </span>
                    )}
                  </h3>
                  <div className="group-card-tags">
                    {full ? (
                      <span className="tag tag-full">Esgotado</span>
                    ) : hasSlotLimit ? (
                      <span className="tag tag-open">
                        {spots} {spots === 1 ? 'vaga' : 'vagas'}
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="group-card-body">
                  {hasSlotLimit ? (
                    <div className="group-progress">
                      <div className="progress-bar">
                        <div
                          className="progress-fill"
                          style={{
                            width: `${maxSize > 0 ? (activeMembers / maxSize) * 100 : 0}%`,
                            backgroundColor: full ? '#EF4444' : 'var(--economy)'
                          }}
                        />
                      </div>
                      <span className="progress-text">
                        {activeMembers} de {maxSize} membros
                      </span>
                    </div>
                  ) : (
                    <div className="group-progress">
                      <span className="progress-text">
                        {activeMembers} {activeMembers === 1 ? 'membro' : 'membros'}
                      </span>
                    </div>
                  )}

                  <div className="group-price">
                    <span className="price-label">A partir de</span>
                    <span className="price-value">
                      R$ {Number(group.price_per_slot).toFixed(2).replace('.', ',')}
                      <small className={cycleInfo.multi ? 'price-cycle-multi' : ''}>{cycleInfo.label}</small>
                    </span>
                  </div>

                  {group.is_official ? (
                    <div className="group-card-creator official">
                      {adminUser?.avatar_url ? (
                        <img src={adminUser.avatar_url} alt="" className="group-card-creator-avatar" />
                      ) : (
                        <div className="group-card-creator-avatar-placeholder">DP</div>
                      )}
                      <span>Criado por: <strong>DividePass</strong></span>
                      <span className="group-card-official-seal">
                        <BadgeCheck size={12} /> Oficial
                      </span>
                    </div>
                  ) : group.owner ? (
                    <div className="group-card-creator">
                      {group.owner.avatar_url ? (
                        <img src={group.owner.avatar_url} alt="" className="group-card-creator-avatar" />
                      ) : (
                        <div className="group-card-creator-avatar-placeholder">
                          {(group.owner.name || 'U')[0].toUpperCase()}
                        </div>
                      )}
                      <span>Criado por: <strong>{group.owner.name || 'Admin'}</strong></span>
                    </div>
                  ) : adminUser ? (
                    <div className="group-card-creator official">
                      {adminUser.avatar_url ? (
                        <img src={adminUser.avatar_url} alt="" className="group-card-creator-avatar" />
                      ) : (
                        <div className="group-card-creator-avatar-placeholder">DP</div>
                      )}
                      <span>Criado por: <strong>DividePass</strong></span>
                      <span className="group-card-official-seal">
                        <BadgeCheck size={12} /> Oficial
                      </span>
                    </div>
                  ) : (
                    <div className="group-card-creator official">
                      <div className="group-card-creator-avatar-placeholder">DP</div>
                      <span>Criado por: <strong>DividePass</strong></span>
                      <span className="group-card-official-seal">
                        <BadgeCheck size={12} /> Oficial
                      </span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {interestModal && (
          <div className="modal-overlay" onClick={() => setInterestModal(false)}>
            <div className="modal-content" onClick={e => e.stopPropagation()}>
              <h3>Lista de Espera</h3>
              <p>Receba uma notificação quando um novo grupo de <strong>{selectedService.name}</strong> for aberto.</p>
              {interestSent ? (
                <div className="interest-success">
                  <Check size={24} />
                  <p>Inscrição na lista de espera realizada!</p>
                </div>
              ) : (
                <>
                  <textarea
                    placeholder="Mensagem opcional (ex: prefiro grupo de 6 pessoas)"
                    value={interestMsg}
                    onChange={e => setInterestMsg(e.target.value)}
                    rows={3}
                  />
                  <div className="modal-actions">
                    <button className="btn btn-outline" onClick={() => setInterestModal(false)}>Cancelar</button>
                    <button className="btn btn-primary" onClick={handleInterest}>
                      <Bell size={16} /> Quero Entrar na Lista
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="fade-in catalog-page">
      <div className="page-header">
        <h1>Catálogo de Serviços</h1>
        <p>Assine novos serviços dividindo o valor com outras pessoas.</p>
      </div>

      <div className="catalog-toolbar">
        <div className="catalog-search-wrap">
          <Search size={16} />
          <input
            type="text"
            placeholder="Buscar serviço ou categoria..."
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
          {search && (
            <button className="search-clear" onClick={() => setSearch('')}>
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      <div className="category-filter-bar">
        {CATEGORIES.map(cat => (
          <button
            key={cat.key}
            className={`category-pill ${selectedCategory === cat.key ? 'active' : ''}`}
            onClick={() => handleCategoryChange(cat.key)}
          >
            <span className="category-pill-icon">{cat.icon}</span>
            <span className="category-pill-label">{cat.label}</span>
          </button>
        ))}
      </div>

      {filteredServices.length === 0 ? (
        <div className="empty-groups">
          <p>Nenhum serviço encontrado para "{search || CATEGORIES.find(c => c.key === selectedCategory)?.label}".</p>
          <button className="btn btn-primary" style={{ marginTop: '1rem' }} onClick={() => { setSelectedCategory('all'); setSearch(''); }}>
            Ver Todos os Serviços
          </button>
        </div>
      ) : (
        <div className="catalog-grid">
          {filteredServices.map((service, index) => {
            const subscribed = isSubscribedToService(service.id);
            const catInfo = CATEGORIES.find(c => c.key === service.category);

            return (
              <div
                className={`catalog-card ${subscribed ? 'subscribed' : ''} ${service.pinned ? 'catalog-card-pinned' : ''} ${service.featured ? 'catalog-card-featured' : ''}`}
                key={service.id}
                style={{ animationDelay: `${index * 0.06}s` }}
              >
                <div className="catalog-header" style={{ backgroundColor: service.color }}>
                  {service.icon_url ? (
                    <img src={service.icon_url} alt={service.name} className="catalog-logo" />
                  ) : (
                    <div className="catalog-icon-text">{service.icon || service.name[0]}</div>
                  )}
                  {service.pinned && (
                    <div className="catalog-badge-pin" title="Fixado no topo">
                      <Pin size={12} />
                    </div>
                  )}
                  {service.featured && (
                    <div className="catalog-badge-star" title="Destaque">
                      <Star size={12} />
                    </div>
                  )}
                </div>
                <div className="catalog-body">
                  <h3>{service.name}</h3>
                  {catInfo && (
                    <span className="category-badge">
                      {catInfo.icon} {catInfo.label}
                    </span>
                  )}
                  <Link
                    to={`/dashboard/catalog/${service.slug || service.id}`}
                    className={`catalog-btn ${subscribed ? 'catalog-btn-subscribed' : 'catalog-btn-primary'}`}
                  >
                    {subscribed ? 'Já Assinado' : 'Assinar Agora'}
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default Catalog;
