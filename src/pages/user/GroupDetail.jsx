import { useState, useEffect } from 'react';
import { useParams, Link, useNavigate, useLocation } from 'react-router-dom';
import { ArrowLeft, Loader2, Shield, Users, ChevronDown, ChevronUp, Star, AlertCircle, CheckCircle2, Clock, CreditCard, Share2, Check, PackageX, PlayCircle } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../hooks/useAuth';
import { logPlatformEvent } from '../../lib/platformEventLogger';
import GroupTags from '../../components/GroupTags';
import ServiceLogo from '../../components/ServiceLogo';
import GroupRules from '../../components/GroupRules';
import { groupPeriodLabel, groupPriceSuffix } from '../../lib/subscriptionCycles';
import { grupoEsgotado, grupoDesativado, grupoIndisponivel, statusGrupoLabel } from '../../lib/groupEstado';
import { resolveGroupContent, videoEmbed } from '../../lib/credentialMode';
import DownloadsList from '../../components/DownloadsList';
import { buildGroupShare, shareGroupLink } from '../../lib/shareGroup';
import './GroupDetail.css';


function GroupDetail() {
  const { groupSlug } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { user, loading: authLoading } = useAuth();
  // Link compartilhado (/grupo/:slug) abre para visitante: logo, preço e
  // vagas públicos para decidir; login só no checkout. Logado, a mesma
  // tela continua completa (membro ativo vê o próprio grupo fechado).
  const isPublicRoute = location.pathname.startsWith('/grupo/');
  const [group, setGroup] = useState(null);
  const [service, setService] = useState(null);
  const [members, setMembers] = useState([]);
  const [owner, setOwner] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [shareCopied, setShareCopied] = useState(false);
  const [shareToast, setShareToast] = useState(false);
  // Mobile: sem textão — seções longas nascem colapsadas ("Ver mais
  // detalhes"); desktop mantém tudo aberto. Primeira tela mobile fica
  // nítida: preço, selos, resumo curto e CTA fixo.
  const [openSections, setOpenSections] = useState(() => {
    const mobile = typeof window !== 'undefined' && window.matchMedia('(max-width: 1023px)').matches;
    return { how: !mobile, about: !mobile, loyalty: false, members: !mobile, faq: !mobile };
  });

  useEffect(() => {
    if (authLoading) return;
    const load = async () => {
      // Visitante (link compartilhado): só colunas públicas liberadas para
      // anon — nada de membros, dono, e-mail ou credencial. O modo Via
      // Parceiro é inferido da tag pública; vídeo/FAQ do grupo continuam
      // só para logado até liberarem essas colunas para anon.
      const PUBLIC_QUERY = `
        id, service_id, name, slug, description, rules, price_per_slot,
        max_size, has_slot_limit, status, verified, approval_status, tags,
        billing_cycle, custom_cycle_days, custom_cycle_label,
        custom_cycle_months, cover_url,
        service:service_id (id, name, full_name, slug, icon, icon_url, color, description, official_price, category, status)
      `;
      const QUERY = `
        *,
        service:service_id (*),
        members:group_members (*, user:user_id (id, name, avatar_url, created_at)),
        owner:owner_id (id, name, avatar_url, created_at, role)
      `;
      const query = user ? QUERY : PUBLIC_QUERY;

      // Erro de rede/API NÃO é "grupo não encontrado": sem isso, uma
      // falha transitória virava 404 para visitante em grupo válido
      // (caso Crunchyroll 222222, 31/12/2026). Tenta de novo antes de
      // concluir, e erro persistente mostra mensagem própria.
      const fetchGroup = async () => {
        const bySlug = await supabase
          .from('groups')
          .select(query)
          .eq('slug', groupSlug)
          .maybeSingle();
        if (bySlug.data || bySlug.error) return bySlug;
        return supabase
          .from('groups')
          .select(query)
          .eq('id', groupSlug)
          .maybeSingle();
      };

      let result = await fetchGroup();
      for (let attempt = 0; result.error && attempt < 2; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 800 * (attempt + 1)));
        result = await fetchGroup();
      }
      const data0 = result.data;

      if (result.error) {
        setError('Não conseguimos carregar este grupo agora. Confira sua conexão e tente de novo.');
        setLoading(false);
        return;
      }
      if (!data0) {
        setError('Grupo não encontrado.');
        setLoading(false);
        return;
      }
      let data = data0;

      if (!user) {
        // Vagas públicas: visitante conta membros por status, sem user_id.
        const { data: memberRows } = await supabase
          .from('group_members')
          .select('id, status')
          .eq('group_id', data.id);
        data = { ...data, members: memberRows || [] };
      }

      setGroup(data);
      setService(data.service);
      setMembers(data.members?.filter(m => m.status === 'active') || []);
      setOwner(data.owner || null);
      setLoading(false);
    };

    load();
  }, [groupSlug, user, authLoading]);

  useEffect(() => {
    if (owner || !group || !user) return;
    const fetchAdmin = async () => {
      const { data } = await supabase
        .from('users')
        .select('id, name, avatar_url, role')
        .limit(1)
        .maybeSingle();
      if (data) setOwner(data);
    };
    fetchAdmin();
  }, [group, owner, user]);

  const toggleSection = (key) => {
    setOpenSections(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const activeMembers = members.length;
  const allOccupants = (group?.members || []).filter(m => m.status === 'active' || m.status === 'pending').length;
  const maxMembers = group?.has_slot_limit === false ? Infinity : (group?.max_size || service?.max_group_size || 4);
  const spots = maxMembers === Infinity ? Infinity : Math.max(0, maxMembers - allOccupants);
  const isFull = spots === 0;
  // Sem estoque no fornecedor: o grupo existe, mas não aceita mais gente.
  // "Indisponível" (desativado pela sincronização com a fornecedor) também conta.
  const esgotado = grupoIndisponivel(group);
  // Esgotado, fechado ou lotado: a vitrine do grupo fica mais transparente.
  const indisponivel = esgotado || isFull;
  const isMember = user && members.some(m => m.user?.id === user.id);
  const hasActiveSubscription = user && members.some(m => m.user?.id === user.id && (m.payment_status === 'active' || m.payment_status === 'awaiting_subscription'));

  if (loading) {
    return (
      <div className="loading-state">
        <Loader2 size={32} className="spin" />
        <p>Carregando detalhes do grupo...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="fade-in group-detail-page">
        <button onClick={() => navigate(-1)} className="back-btn gd-back-btn">
          <ArrowLeft size={18} /> Voltar
        </button>
        <div className="empty-state">
          <AlertCircle size={48} style={{ color: 'var(--text-soft)', margin: '0 auto 1rem' }} />
          <p>{isPublicRoute && !user && error === 'Grupo não encontrado.'
            ? 'Este grupo está esgotado ou não está mais disponível.'
            : error}</p>
          {error !== 'Grupo não encontrado.' && (
            <button type="button" className="btn btn-primary" style={{ marginTop: '1rem' }} onClick={() => window.location.reload()}>
              Tentar de novo
            </button>
          )}
          <Link to={user ? '/dashboard/catalog' : '/'} className="btn btn-primary" style={{ marginTop: '1rem' }}>
            {user ? 'Ver Catálogo' : 'Ver a DividePass'}
          </Link>
        </div>
      </div>
    );
  }

  const price = Number(group?.price_per_slot) || 0;
  const content = resolveGroupContent(group, service);
  const embed = videoEmbed(content.videoUrl);
  // Grupo criado por usuário que a equipe ainda não aprovou: aparece no
  // catálogo, mas não aceita pagamento.
  const awaitingApproval = group?.approval_status === 'pending';
  const siteUrl = (import.meta.env.VITE_SITE_URL || 'https://dividepass.com').replace(/\/$/, '');

  const handleCheckoutClick = () => {
    if (user?.id && group?.id) {
      void logPlatformEvent({
        event_type: 'checkout_opened',
        title: 'Checkout aberto',
        message: `${user.user_metadata?.name || user.email || 'Usuário'} abriu o checkout do grupo ${group.name}.`,
        metadata: { user_id: user.id, group_id: group.id, service_id: service?.id, billing_cycle: group?.billing_cycle || null },
        created_by: user.id,
      });
    }
    navigate(user ? `/dashboard/checkout/${group?.slug || group?.id}` : `/checkout/${group?.slug || group?.id}`);
  };

  const handleShareGroup = async () => {
    const payload = buildGroupShare({ group, service, spots, siteUrl });
    const result = await shareGroupLink(payload);
    if (result === 'copied') {
      setShareCopied(true);
      setShareToast(true);
      setTimeout(() => { setShareCopied(false); setShareToast(false); }, 2500);
    }
  };

  const ctaButton = hasActiveSubscription ? (
    <Link to={`/dashboard/credentials/${service?.slug || service?.id}`} className="btn btn-primary gd-cta-btn">
      <CheckCircle2 size={18} /> Acessar Credenciais
    </Link>
  ) : isMember ? (
    <button type="button" onClick={handleCheckoutClick} className="btn btn-primary gd-cta-btn">
      <CreditCard size={18} /> Continuar Assinatura
    </button>
  ) : esgotado ? (
    <button className="btn btn-outline gd-cta-btn" disabled>
      <PackageX size={18} /> {grupoDesativado(group) ? 'Esgotado — indisponível' : 'Esgotado — sem estoque'}
    </button>
  ) : isFull ? (
    <button className="btn btn-outline gd-cta-btn" disabled>Esgotado</button>
  ) : awaitingApproval ? (
    <button className="btn btn-outline gd-cta-btn" disabled>Aguardando aprovação</button>
  ) : (
    <button type="button" onClick={handleCheckoutClick} className="btn btn-primary gd-cta-btn">
      Entrar neste grupo
    </button>
  );

  return (
    <div className="fade-in group-detail-page">
      <button onClick={() => navigate(-1)} className="back-btn gd-back-btn">
        <ArrowLeft size={18} /> Voltar
      </button>

      {/* Header */}
      <div className={`gd-header ${indisponivel ? 'gd-header-indisponivel' : ''}`}>
        {/* Logo real da plataforma (icon_url do serviço); inicial só como
            fallback elegante se não houver logo ou a imagem falhar. */}
        <ServiceLogo service={service} className="gd-header-service" />
        <div className="gd-header-info">
          <h1>{group?.name || service?.name}</h1>
          <p className="gd-header-sub">{service?.full_name || service?.name}</p>
          {/* Todos os selos numa faixa só: no mobile, uma linha sem
              quebrar (scroll horizontal discreto se não couber). */}
          <div className="gd-tags-row">
          <div className="gd-header-tags">
            {group?.verified && (
              <span className="gd-badge verified" title="A equipe DividePass conferiu este grupo. Compra mais segura.">
                <span className="gd-verified-seal" aria-hidden="true"><Check size={10} strokeWidth={4} /></span> <span className="gd-badge-full">Verificado pela DividePass</span><span className="gd-badge-short">Verificado</span>
              </span>
            )}
            {group?.approval_status === 'pending' && (
              <span className="gd-badge awaiting" title="Aguardando aprovação da equipe DividePass">
                <Clock size={12} /> Aguardando aprovação
              </span>
            )}
            {/* Status no mesmo tom do painel da fornecedor: "Na vitrine" está
                liberado e clicável; "Esgotado" é indisponível. */}
            <span className={`gd-badge status ${group?.status}`}>
              {statusGrupoLabel(group)}
            </span>
            <span className="gd-badge spots">
              <Users size={12} />{' '}
              {spots === Infinity ? (
                <><span className="gd-badge-full">Vagas ilimitadas</span><span className="gd-badge-short">Ilimitadas</span></>
              ) : spots > 0
                  ? `${spots} vaga${spots > 1 ? 's' : ''}`
                  : 'Lotado'}
            </span>
          </div>
          <GroupTags group={group} showVerified={false} size="sm" className="gd-group-tags" />
          </div>
        </div>
        <div className="gd-header-price">
          <span className="gd-price-value">R$ {price.toFixed(2).replace('.', ',')}</span>
          <div className="gd-price-row">
            <span className="gd-price-cycle">{groupPriceSuffix(group)}</span>
            <button type="button" className="gd-share-pill" onClick={handleShareGroup}
              aria-label="Compartilhar este grupo">
              {shareCopied ? <Check size={15} /> : <Share2 size={15} />}
              {shareCopied ? 'Link copiado' : 'Compartilhar'}
            </button>
          </div>
        </div>
        {/* CTA de cima: mesmo gatilho do rodapé fixo, logo abaixo do
            compartilhar/valor para quem não rola até o fim. */}
        <div className="gd-top-cta">{ctaButton}</div>
      </div>

      {/* Resumo curto — só mobile, primeira tela sem textão */}
      <div className="gd-mobile-summary">
        <p><strong>{content.info.headline}.</strong> {content.delivery}</p>
        {content.mode === 'individual'
          ? <p className="gd-mobile-summary-note">Entrega em até 48h úteis, não é imediato. Após solicitar sua credencial: sem reembolso e sem garantia.</p>
          : <p className="gd-mobile-summary-note">Compra definitiva: sem reembolso e sem garantia. Nosso compromisso é suporte e diálogo.</p>}
        <span className="gd-scroll-hint">Role para ver detalhes <ChevronDown size={14} /></span>
      </div>

      {/* Destaque logo ao abrir: vídeo demonstrativo (grupo/plataforma)
          de cara na primeira dobra; sem vídeo, chamada para como funciona. */}
      <div className="gd-hero-video">
        <div className="gd-hero-video-head">
          <PlayCircle size={22} />
          <div>
            <strong>Veja como funciona</strong>
            <span>{embed ? 'Assista e tire suas dúvidas — entenda como funciona antes de entrar.' : 'Entenda como funciona e tire suas dúvidas antes de entrar.'}</span>
          </div>
        </div>
        {embed?.type === 'iframe' && (
          <div className="gd-video gd-video-hero">
            <iframe src={embed.src} title="Vídeo demonstrativo — veja como funciona" loading="lazy"
              allow="accelerometer; autoplay; encrypted-media; picture-in-picture" allowFullScreen />
          </div>
        )}
        {embed?.type === 'video' && (
          <div className="gd-video gd-video-hero"><video src={embed.src} controls preload="metadata" /></div>
        )}
        {!embed && (
          <button type="button" className="gd-hero-video-cta"
            onClick={() => { setOpenSections((prev) => ({ ...prev, how: true })); document.getElementById('gd-como-funciona')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>
            Ver passo a passo e dúvidas <ChevronDown size={16} />
          </button>
        )}
      </div>

      <div className="gd-layout">
      <div className="gd-main">
      {/* Como funciona: tipo de acesso, o que recebe, prazo e vídeo */}
      <div className="gd-section" id="gd-como-funciona">
        <button className="gd-section-header" onClick={() => toggleSection('how')} aria-expanded={openSections.how}>
          <h2>Como funciona</h2>
          <span className="gd-section-toggle">{openSections.how ? 'Mostrar menos' : 'Ver mais detalhes'} {openSections.how ? <ChevronUp size={20} /> : <ChevronDown size={20} />}</span>
        </button>
        {openSections.how && (
        <div className="gd-section-body">
          <p><strong>{content.info.headline}.</strong> {content.info.whatYouGet}</p>
          <ol className="gd-steps">
            {(content.info.steps || []).map((step, i) => (
              <li key={i} className="gd-step">
                <span className="gd-step-num">{i + 1}</span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
          <div className="gd-compra-definitiva" role="note">
            <strong>Antes de pagar:</strong> {content.mode === 'individual'
              ? 'entrega em até 48h úteis (não é imediato). Após solicitar sua credencial, compra definitiva — sem reembolso e sem garantia. Nosso compromisso é suporte e diálogo.'
              : 'compra definitiva — sem reembolso e sem garantia. Nosso compromisso é suporte e diálogo. Confira serviço, plano e período.'}
          </div>
          <div className="gd-trust-badges">
            {(content.info.badges || []).map((badge) => (
              <span key={badge} className="gd-trust-badge"><CheckCircle2 size={14} /> {badge}</span>
            ))}
            <span className="gd-trust-badge"><Clock size={14} /> {content.delivery}</span>
          </div>
          {content.howItWorks && <p>{content.howItWorks}</p>}
          <DownloadsList downloads={content.downloads} />
        </div>
        )}
      </div>

      {/* About the Group */}
      <div className="gd-section">
        <button className="gd-section-header" onClick={() => toggleSection('about')} aria-expanded={openSections.about}>
          <h2>Sobre o grupo</h2>
          <span className="gd-section-toggle">{openSections.about ? 'Mostrar menos' : 'Ver mais detalhes'} {openSections.about ? <ChevronUp size={20} /> : <ChevronDown size={20} />}</span>
        </button>
        {openSections.about && (
          <div className="gd-section-body">
            {group?.verified && (
              <div className="gd-badge-row">
                <div className="gd-seal">
                  <Star size={16} />
                </div>
                <span>Grupo verificado pelo DividePass</span>
              </div>
            )}

            {group?.description || service?.description ? (
              <>
                <h3>Descrição</h3>
                <p>{group?.description || service?.description}</p>
              </>
            ) : null}

            {group?.rules && (
              <>
                <h3>Regrinhas</h3>
                <GroupRules rules={group.rules} />
              </>
            )}

            <h3>Outras informações</h3>
            <p className="gd-meta">
              {service?.full_name || service?.name}
              {group?.has_slot_limit === false && <span className="gd-unlimited">Vagas ilimitadas</span>}
            </p>

            <h3>Situação</h3>
            <p>
              {statusGrupoLabel(group) === 'Esgotado' &&
                (grupoDesativado(group)
                  ? 'O grupo está indisponível no momento e não aceita novos membros.'
                  : 'O produto está sem estoque no momento. Assim que voltar, ele fica disponível.')}
              {statusGrupoLabel(group) === 'Formando' &&
                'O grupo está em formação. Aguarde a confirmação dos membros.'}
              {statusGrupoLabel(group) === 'Na vitrine' &&
                'O grupo está ativo e existem vagas disponíveis.'}
            </p>
          </div>
        )}
      </div>

      {/* Members Section — só logado; visitante não vê quem faz parte */}
      {user && (
      <div className="gd-section">
        <button className="gd-section-header" onClick={() => toggleSection('members')} aria-expanded={openSections.members}>
          <h2>Quem faz parte</h2>
          <span className="gd-section-toggle">{openSections.members ? 'Mostrar menos' : 'Ver mais detalhes'} {openSections.members ? <ChevronUp size={20} /> : <ChevronDown size={20} />}</span>
        </button>
        {openSections.members && (
          <div className="gd-section-body">
            <div className="gd-members-grid">
              {members.map(member => (
                <Link
                  key={member.id}
                  to={`/dashboard/user/${member.user?.id}`}
                  className="gd-member"
                >
                  {member.user?.avatar_url ? (
                    <img src={member.user.avatar_url} alt={member.user.name} className="gd-member-avatar" />
                  ) : (
                    <div className="gd-member-avatar-placeholder">
                      {(member.user?.name || member.profile_name || '?')[0].toUpperCase()}
                    </div>
                  )}
                  <span className="gd-member-name">
                    {member.profile_name || member.user?.name || 'Membro'}
                  </span>
                </Link>
              ))}
              {members.length === 0 && (
                <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>Nenhum membro ainda.</p>
              )}
            </div>

            {/* Criado por */}
            {owner && (
              <Link to={`/dashboard/user/${owner.id}`} className={`gd-created-by ${owner.role === 'admin' ? 'official' : ''}`}>
                <span className="gd-created-by-label">Criado por:</span>
                <div className="gd-created-by-profile">
                  {owner.avatar_url ? (
                    <img src={owner.avatar_url} alt={owner.name} className="gd-created-by-avatar" />
                  ) : (
                    <div className="gd-created-by-avatar-placeholder">
                      {owner.role === 'admin' ? 'DP' : (owner.name || 'U').split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <span className="gd-created-by-name">{owner.role === 'admin' ? 'DividePass' : (owner.name || 'Administrador')}</span>
                  {owner.role === 'admin' && <span className="gd-official-seal">✓ Oficial</span>}
                </div>
              </Link>
            )}
          </div>
        )}
      </div>

      )}

      {/* FAQ Section */}
      <div className="gd-section">
        <button className="gd-section-header" onClick={() => toggleSection('faq')} aria-expanded={openSections.faq}>
          <h2>Dúvidas frequentes</h2>
          <span className="gd-section-toggle">{openSections.faq ? 'Mostrar menos' : 'Ver mais detalhes'} {openSections.faq ? <ChevronUp size={20} /> : <ChevronDown size={20} />}</span>
        </button>
        {openSections.faq && (
          <div className="gd-section-body">
            <div className="gd-faq-list">
              {content.faq.map((item, i) => (
                <FaqItem key={i} question={item.q} answer={item.a} />
              ))}
            </div>
          </div>
        )}
      </div>

      </div>{/* /gd-main */}

      <aside className="gd-aside">
        <div className="gd-buy-card">
          <span className="gd-buy-label">{content.mode === 'individual' ? 'Acesso individual — credencial só sua' : 'Vaga no grupo compartilhado'}</span>
          <div className="gd-buy-price">R$ {price.toFixed(2).replace('.', ',')}<span>{groupPriceSuffix(group)}</span></div>
          <div className="gd-trust-badges gd-buy-badges">
            {(content.info.badges || []).map((badge) => (
              <span key={badge} className="gd-trust-badge"><CheckCircle2 size={14} /> {badge}</span>
            ))}
          </div>
          <p className="gd-buy-delivery"><Clock size={15} /> {content.delivery}</p>
          {ctaButton}
          <button className="btn btn-outline gd-share-btn" onClick={handleShareGroup}>
            {shareCopied ? <Check size={18} /> : <Share2 size={18} />}
            {shareCopied ? 'Link copiado' : 'Compartilhar grupo'}
          </button>
          {content.mode === 'individual'
            ? <p className="gd-buy-note">Não é imediato: entrega em até 48h úteis. Após solicitar sua credencial, compra definitiva — sem reembolso/estorno e sem garantia.</p>
            : <p className="gd-buy-note">Compra definitiva — sem reembolso/estorno e sem garantia. Nosso compromisso é suporte e diálogo.</p>}
          <p className="gd-buy-secure"><Shield size={14} /> Pagamento no Pix ou cartão, entrega pelo painel DividePass.</p>
        </div>
      </aside>
      </div>{/* /gd-layout */}

      <div className="gd-mobile-cta">
        <div className="gd-mobile-price">
          <strong>R$ {price.toFixed(2).replace('.', ',')}</strong>
          <span>{groupPriceSuffix(group)}</span>
        </div>
        <button type="button" className="gd-mobile-share" onClick={handleShareGroup}
          aria-label="Compartilhar este grupo">
          {shareCopied ? <Check size={20} /> : <Share2 size={20} />}
        </button>
        {ctaButton}
      </div>

      {shareToast && (
        <div className="gd-share-toast" role="status">
          <Check size={16} /> Link copiado
        </div>
      )}
    </div>
  );
}

function FaqItem({ question, answer }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`gd-faq-item ${open ? 'open' : ''}`}>
      <button className="gd-faq-question" onClick={() => setOpen(!open)}>
        <span>{question}</span>
        {open ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
      </button>
      {open && <div className="gd-faq-answer"><p>{answer}</p></div>}
    </div>
  );
}

export default GroupDetail;
