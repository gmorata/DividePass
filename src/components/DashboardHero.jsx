import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Sparkles, ArrowRight, Target, Users, Clock } from 'lucide-react';
import { fmtBRL } from '../lib/dashboardInsights';
import { featuredGroups } from '../lib/featuredGroups';
import { credentialMode } from '../lib/credentialMode';
import './dashboard-insights.css';

/* Rótulo do ciclo de cobrança do grupo (preço por vaga). */
function cicloLabel(group) {
  switch (group?.billing_cycle) {
    case 'quarterly': return '/trimestre';
    case 'semiannual': return '/semestre';
    case 'annual': return '/ano';
    case 'custom':
      return group.custom_cycle_months ? `/${group.custom_cycle_months} meses` : '/mês';
    default: return '/mês';
  }
}

/**
 * Hero da Visão Geral — a PRIMEIRA coisa que a pessoa vê ao entrar no
 * dashboard, já direcionada para o que ela disse que interessa.
 *
 * Slides DINÂMICOS (27/12/2026 — conversão, correção do Gabriel):
 * mistura do que a pessoa deseja com o que a DividePass quer promover.
 * 1) INTERESSES do onboarding: quem ainda não assina (o dashboard só
 *    monta este hero para não-assinante) vê a melhor oferta real de
 *    cada plataforma que marcou — grupo aberto/formando, aprovado e
 *    público, com vaga (compartilhado) ou Via Parceiro. Selo
 *    "Você pediu {plataforma}".
 * 2) PROMOVIDOS pelo admin (featured_in_slide, ordem featured_order),
 *    com o mesmo filtro de venda: promovido cheio/fechado/pendente
 *    não entra. Selo "Em destaque". A seção "Grupos em destaque"
 *    continua manual e intacta abaixo.
 * 3) Intercala interesse → promovido → interesse → promovido...,
 *    até 6 slides, sem duplicar grupo nem plataforma: se o promovido
 *    é o próprio grupo da oferta do interesse, vira um slide só com
 *    selo "Você pediu {plataforma} · Em destaque"; se é outro grupo
 *    da mesma plataforma já representada, não repete a plataforma.
 * 4) Sem interesse: só promovidos. Sem promovido: só interesses.
 *    Sem nenhum: hero genérico.
 * Preço, taxa de entrada, total de hoje e vagas vão no card, sem
 * surpresa no checkout.
 *
 * É um SLIDE: como a pessoa marcou várias plataformas, o card vai passando
 * por elas uma a uma (a cada 5 segundos), em vez de mostrar só a primeira
 * e esconder o resto. Quando chega no fim, volta para o começo.
 */
export default function DashboardHero({
  firstName = '',
  services = [],
  groups = [],
  interests = [],
}) {
  const dados = useMemo(() => {
    const porId = new Map(services.map((s) => [s.id, s]));

    /* ── Oferta personalizada a partir do interesse do onboarding ──
       Prioriza kind 'interested' (o que a pessoa pediu); plataforma que
       ela só usa hoje ('current') não entra se houver 'interested'.
       Legado 'join'/'share' fica no meio. Dentro da plataforma, a
       melhor oferta é menor preço e, empatando, mais vagas livres. */
    const prioridadeKind = { interested: 0, join: 1, share: 1, current: 2 };
    const interessesOrdenados = [...(interests || [])]
      .filter((i) => i?.serviceId && porId.has(i.serviceId))
      .sort((a, b) => (prioridadeKind[a.kind] ?? 3) - (prioridadeKind[b.kind] ?? 3));
    const melhorPrioridade = interessesOrdenados.length
      ? (prioridadeKind[interessesOrdenados[0].kind] ?? 3)
      : null;
    const poolInteresses = interessesOrdenados.filter(
      (i) => (prioridadeKind[i.kind] ?? 3) === melhorPrioridade
    );

    const grupoElegivel = (group) =>
      group
      && ['open', 'forming'].includes(group.status)
      && group.approval_status !== 'pending'
      && group.approval_status !== 'rejected'
      && (!group.visibility || group.visibility === 'public')
      && Number(group.price_per_slot) > 0;

    const ocupadasDoGrupo = (group) => (group.members || []).filter(
      (m) => m.status === 'active' || m.status === 'pending'
    ).length;

    const vagasLivres = (group) => {
      if (credentialMode(group) === 'individual') return null; // Via Parceiro: sem vagas
      if (!group.max_size) return null; // sem teto conhecido: não inventa número
      return Math.max(0, group.max_size - ocupadasDoGrupo(group));
    };

    const slidesPessoais = [];
    const servicosVistos = new Set();
    for (const interesse of poolInteresses) {
      if (servicosVistos.has(interesse.serviceId)) continue;
      servicosVistos.add(interesse.serviceId);
      const service = porId.get(interesse.serviceId);
      const candidatos = (groups || [])
        .filter((g) => g.service_id === interesse.serviceId && grupoElegivel(g))
        .map((group) => {
          const mode = credentialMode(group);
          const vagas = vagasLivres(group);
          const preco = Number(group.price_per_slot) || 0;
          const entrada = group.has_entrance_fee ? Number(group.entrance_fee) || 0 : 0;
          return { service, group, kind: 'personal', promoted: false, mode, vagas, ocupadas: ocupadasDoGrupo(group), preco, entrada, totalHoje: preco + entrada };
        })
        // Compartilhado cheio não é oferta; individual não tem vaga.
        .filter((c) => c.mode === 'individual' || c.vagas === null || c.vagas > 0)
        .sort((a, b) => (a.preco - b.preco) || ((b.vagas ?? 0) - (a.vagas ?? 0)));
      if (candidatos[0]) slidesPessoais.push(candidatos[0]);
      if (slidesPessoais.length >= 6) break;
    }

    /* ── Promovidos pelo admin (featured_in_slide) ──
       Mesmo filtro de venda dos interesses: aberto/formando, aprovado,
       público, com preço e com vaga (compartilhado) ou individual.
       Promovido cheio/fechado não aparece no hero de venda. */
    const slidesPromovidos = featuredGroups(groups)
      .filter((group) => grupoElegivel(group))
      .map((group) => {
        const service = porId.get(group.service_id) || group.service;
        if (!service) return null;
        const mode = credentialMode(group);
        const vagas = vagasLivres(group);
        if (mode !== 'individual' && vagas !== null && vagas <= 0) return null;
        const preco = Number(group.price_per_slot) || 0;
        const entrada = group.has_entrance_fee ? Number(group.entrance_fee) || 0 : 0;
        return { service, group, kind: 'featured', promoted: true, mode, vagas, ocupadas: ocupadasDoGrupo(group), preco, entrada, totalHoje: preco + entrada };
      })
      .filter(Boolean);

    /* ── Dedupe interesse × promovido ──
       Mesmo grupo: um slide só, marcado como promovido também (selo
       com os dois motivos). Mesma plataforma em outro grupo: a
       plataforma já está representada pela melhor oferta do
       interesse, então o promovido não repete. */
    const plataformasPessoais = new Set(slidesPessoais.map((s) => s.service.id));
    const promovidosSemDuplicar = [];
    for (const promovido of slidesPromovidos) {
      const mesmoGrupo = slidesPessoais.find((s) => s.group.id === promovido.group.id);
      if (mesmoGrupo) {
        mesmoGrupo.promoted = true;
        continue;
      }
      if (plataformasPessoais.has(promovido.service.id)) continue;
      if (promovidosSemDuplicar.some((s) => s.group.id === promovido.group.id)) continue;
      promovidosSemDuplicar.push(promovido);
    }

    /* ── Intercala interesse → promovido → interesse → promovido ──
       Começa pelo que a pessoa pediu; sem interesse, só promovidos;
       sem promovido, só interesses. Teto de 6 slides. */
    const slides = [];
    const maiorLista = Math.max(slidesPessoais.length, promovidosSemDuplicar.length);
    for (let i = 0; i < maiorLista && slides.length < 6; i += 1) {
      if (slidesPessoais[i]) slides.push(slidesPessoais[i]);
      if (slides.length < 6 && promovidosSemDuplicar[i]) slides.push(promovidosSemDuplicar[i]);
    }
    return { slides };
  }, [services, groups, interests]);

  const { slides } = dados;
  const [index, setIndex] = useState(0);
  const pausado = useRef(false);

  /* Se a lista encolher (vaga encheu, destaque saiu), volta ao início
     em vez de apontar para um slide que não existe mais. */
  useEffect(() => {
    if (index >= slides.length) setIndex(0);
  }, [index, slides.length]);

  /* Troca de slide a cada 5 segundos (com a pessoa parando para ler). */
  useEffect(() => {
    if (!slides || slides.length < 2) return undefined;
    const timer = setInterval(() => {
      if (pausado.current) return;
      setIndex((i) => (i + 1) % slides.length);
    }, 5000);
    return () => clearInterval(timer);
  }, [slides]);

  const atual = slides?.[index] || slides?.[0] || null;

  if (!atual) {
    return (
      <section className="dash-hero">
        <div className="dash-hero-inner">
          <div>
            <span className="dash-hero-eyebrow"><Sparkles size={13} /> DividePass</span>
            <h1 className="dash-hero-title">Olá, {firstName}!</h1>
            <h2 className="dash-hero-pick">Assinaturas <em>por menos</em></h2>
            <p className="dash-hero-text">Explore o catálogo e entre em um grupo para dividir o custo da sua assinatura.</p>
            <div className="dash-hero-actions">
              <Link to="/dashboard/catalog" className="dash-hero-btn">Ver catálogo <ArrowRight size={15} /></Link>
            </div>
          </div>
        </div>
      </section>
    );
  }

  const { service } = atual;
  const oficial = Number(service.official_price) || 0;
  const preco = atual.preco || 0;
  const desconto = oficial > 0 && preco > 0 ? Math.round(((oficial - preco) / oficial) * 100) : 0;
  const href = atual.group ? `/dashboard/groups/${atual.group.slug || atual.group.id}` : `/dashboard/catalog/${service.slug || service.id}`;

  /* ── Card de oferta (interesse e/ou promovido, mesmo padrão) ──
     Hierarquia em 3 segundos (design v2, 27/12/2026): selo do motivo,
     plataforma, preço UMA vez em destaque, uma linha de detalhes
     (entrada + total de hoje), pill de vagas/48h e CTA direto.
     Sem saudação repetida e sem caixa dentro de caixa. Os termos
     ficam em microtexto fora do preço. Sem promessa de vaga
     garantida: a vaga é de quem concluir a compra. */
  {
    const individual = atual.mode === 'individual';
    const selo = atual.kind === 'personal'
      ? (atual.promoted ? `Você pediu ${service.name} · Em destaque` : `Você pediu ${service.name}`)
      : 'Em destaque';
    const vagasTexto = atual.vagas === 1
      ? 'Só 1 vaga livre'
      : atual.vagas > 1
        ? `${atual.vagas} vagas livres`
        : 'Grupo compartilhado';
    const temOcupacao = !individual && atual.group?.max_size > 0 && atual.vagas !== null;
    const ocupacaoPct = temOcupacao
      ? Math.min(100, Math.round((atual.ocupadas / atual.group.max_size) * 100))
      : 0;
    return (
      <section
        className="dash-hero dash-hero--personal"
        style={{ '--hero-glow': `${service.color || '#733AEF'}55` }}
        onMouseEnter={() => { pausado.current = true; }}
        onMouseLeave={() => { pausado.current = false; }}
      >
        <Link
          to={href}
          className="dash-hero-overlay"
          aria-label={`Ver ${service.name} — ${atual.group?.name || 'grupo'}`}
        />
        <div className="dash-hero-inner">
          <div className="dash-hero-main">
            <div className="dash-hero-eyebrow-row">
              <span className="dash-hero-eyebrow">
                {atual.kind === 'personal' ? <Target size={12} /> : <Sparkles size={12} />}
                {selo}
              </span>
              {desconto > 0 && (
                <span className="dash-hero-off dash-hero-off--inline">-{desconto}% vs. oficial</span>
              )}
            </div>

            <h2 className="dash-hero-pick dash-hero-pick--personal">{service.name}</h2>
            <p className="dash-hero-text dash-hero-text--personal">
              {atual.group?.name}
              {individual ? ' · credencial só sua' : ' · grupo compartilhado'}
            </p>

            <div className="dash-hero-price" aria-label={`${fmtBRL(preco)}${cicloLabel(atual.group)}`}>
              <span className="dash-hero-price-value">{fmtBRL(preco)}</span>
              <span className="dash-hero-price-cycle">{cicloLabel(atual.group)}</span>
            </div>
            <p className="dash-hero-price-detail">
              {atual.entrada > 0
                ? <>+ entrada única de {fmtBRL(atual.entrada)} · <strong>{fmtBRL(atual.totalHoje)} hoje</strong></>
                : <>Sem taxa de entrada · <strong>{fmtBRL(atual.totalHoje)} hoje</strong></>}
            </p>

            <div className="dash-hero-pills">
              {individual ? (
                <span className="dash-hero-pill dash-hero-pill--partner">
                  <Clock size={13} /> Via Parceiro · até 48h úteis
                </span>
              ) : (
                <span className={`dash-hero-pill${atual.vagas === 1 ? ' dash-hero-pill--urgent' : ''}`}>
                  <Users size={13} /> {vagasTexto}
                </span>
              )}
              {temOcupacao && (
                <span className="dash-hero-occupancy" aria-hidden="true">
                  <span className="dash-hero-occupancy-track">
                    <span className="dash-hero-occupancy-fill" style={{ width: `${ocupacaoPct}%` }} />
                  </span>
                  <span className="dash-hero-occupancy-label">
                    {atual.ocupadas}/{atual.group.max_size}
                  </span>
                </span>
              )}
            </div>

            <div className="dash-hero-actions dash-hero-actions--personal">
              <Link to={href} className="dash-hero-btn">
                {individual ? 'Quero assinar' : 'Quero essa vaga'} <ArrowRight size={16} />
              </Link>
            </div>
            <div className="dash-hero-foot">
              <Link to="/dashboard/catalog" className="dash-hero-catalog-link">
                Ver catálogo
              </Link>
              <span className="dash-hero-terms">Compra definitiva, sem garantia/reembolso</span>
            </div>
          </div>

          <div
            className="dash-hero-art"
            style={{ '--service-color': service.color || '#733AEF' }}
            aria-hidden="true"
          >
            {service.icon_url ? (
              <img src={service.icon_url} alt="" />
            ) : (
              <span className="dash-hero-art-letter">
                {(service.name || '?').charAt(0).toUpperCase()}
              </span>
            )}
          </div>
        </div>

        {slides.length > 1 && (
          <div className="dash-hero-dots" role="tablist" aria-label="Opções para você">
            {slides.map((slide, i) => (
              <button
                key={slide.group?.id || slide.service.id}
                type="button"
                role="tab"
                className={`dash-hero-dot ${i === index ? 'active' : ''}`}
                aria-label={slide.service.name}
                aria-selected={i === index}
                onClick={() => setIndex(i)}
              />
            ))}
          </div>
        )}
      </section>
    );
  }
}
