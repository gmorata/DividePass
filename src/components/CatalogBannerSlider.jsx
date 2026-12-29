import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Clock, Sparkles, Users } from 'lucide-react';
import { useEngagement } from '../hooks/useEngagement';
import { fmtBRL } from '../lib/dashboardInsights';
import { featuredGroups } from '../lib/featuredGroups';
import { credentialMode } from '../lib/credentialMode';
import { grupoIndisponivel } from '../lib/groupEstado';
import { registerSponsorClick, registerSponsorMetric } from '../lib/catalogEngagement';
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
 * Slide de destaques (Explorar e Início) — GRUPOS reais.
 *
 * Correção do Gabriel (29/12/2026): o slide mostrava plataformas em
 * alta com preço cheio da plataforma riscado e desconto em % bem
 * alto — não era isso que ele quer passar. Agora cada slide é um
 * GRUPO de verdade que temos: promovido pelo admin
 * (featured_in_slide) intercalado com a melhor oferta das
 * plataformas que a pessoa marcou de interesse no onboarding
 * (mesma regra do hero dinâmico). Preço e vagas são os do grupo;
 * sem preço oficial riscado e sem porcentagem de desconto.
 *
 * Oferta patrocinada só entra se apontar para um grupo real da
 * lista (aí vira slide desse grupo, com métrica de clique).
 * Sem grupo em destaque elegível, o slide não aparece — nada de
 * plataforma genérica fingindo destaque.
 */
export default function CatalogBannerSlider({ services = [], groups = [], className = '' }) {
  const { sponsoredOffers, interests } = useEngagement();
  const [index, setIndex] = useState(0);
  const trackRef = useRef(null);

  const slides = useMemo(() => {
    const porId = new Map((services || []).map((s) => [s.id, s]));

    const ocupadasDoGrupo = (group) => {
      const membros = (group.members || []).filter(
        (m) => m.status === 'active' || m.status === 'pending'
      ).length;
      return membros || Number(group.current_members) || 0;
    };
    const vagasLivres = (group) => {
      if (credentialMode(group) === 'individual') return null; // Via Parceiro: sem vagas
      if (!group.max_size) return null; // sem teto conhecido: não inventa número
      return Math.max(0, group.max_size - ocupadasDoGrupo(group));
    };
    const grupoElegivel = (group) =>
      group
      && ['open', 'forming'].includes(group.status)
      && group.approval_status !== 'pending'
      && group.approval_status !== 'rejected'
      && (!group.visibility || group.visibility === 'public')
      && Number(group.price_per_slot) > 0
      && !grupoIndisponivel(group); // Esgotado/fechado não vende

    const montarSlide = (group, selo, offerId = null) => {
      const service = porId.get(group.service_id) || group.service || group.streaming_services;
      if (!service) return null;
      const mode = credentialMode(group);
      const vagas = vagasLivres(group);
      if (mode !== 'individual' && vagas !== null && vagas <= 0) return null;
      return {
        key: `grupo-${group.id}`,
        group,
        service,
        selo,
        mode,
        vagas,
        preco: Number(group.price_per_slot) || 0,
        entrada: group.has_entrance_fee ? Number(group.entrance_fee) || 0 : 0,
        href: `/dashboard/groups/${group.slug || group.id}`,
        offerId,
      };
    };

    /* Patrocinada que aponta para grupo real entra como slide do grupo. */
    const patrocinados = (sponsoredOffers || [])
      .filter((offer) => offer.placement === 'catalog' || offer.placement === 'both')
      .map((offer) => {
        const group = (groups || []).find(
          (g) => g.id === offer.group?.id || (offer.group?.slug && g.slug === offer.group.slug)
        );
        return group && grupoElegivel(group)
          ? montarSlide(group, offer.badge || 'Em destaque', offer.id)
          : null;
      })
      .filter(Boolean);

    /* Promovidos pelo admin (featured_in_slide, ordem featured_order). */
    const promovidos = featuredGroups(groups)
      .filter(grupoElegivel)
      .map((group) => montarSlide(group, 'Em destaque'))
      .filter(Boolean);

    /* Interesses do onboarding: melhor oferta real de cada plataforma
       marcada (menor preço, mais vagas no empate), como no hero. */
    const prioridadeKind = { interested: 0, join: 1, share: 1, current: 2 };
    const interessesOrdenados = [...(interests || [])]
      .filter((i) => i?.serviceId && porId.has(i.serviceId))
      .sort((a, b) => (prioridadeKind[a.kind] ?? 3) - (prioridadeKind[b.kind] ?? 3));
    const melhorPrioridade = interessesOrdenados.length
      ? (prioridadeKind[interessesOrdenados[0].kind] ?? 3)
      : null;
    const pessoais = [];
    const servicosVistos = new Set();
    for (const interesse of interessesOrdenados) {
      if ((prioridadeKind[interesse.kind] ?? 3) !== melhorPrioridade) continue;
      if (servicosVistos.has(interesse.serviceId)) continue;
      servicosVistos.add(interesse.serviceId);
      const service = porId.get(interesse.serviceId);
      const candidatos = (groups || [])
        .filter((g) => g.service_id === interesse.serviceId && grupoElegivel(g))
        .map((group) => montarSlide(group, `Você pediu ${service.name}`))
        .filter(Boolean)
        .sort((a, b) => (a.preco - b.preco) || ((b.vagas ?? 0) - (a.vagas ?? 0)));
      if (candidatos[0]) pessoais.push(candidatos[0]);
    }

    /* Intercala promovido → interesse, sem repetir grupo, até 6. */
    const resultado = [];
    const vistos = new Set();
    const empurrar = (slide) => {
      if (!slide || vistos.has(slide.group.id) || resultado.length >= 6) return;
      vistos.add(slide.group.id);
      resultado.push(slide);
    };
    patrocinados.forEach(empurrar);
    const maiorLista = Math.max(promovidos.length, pessoais.length);
    for (let i = 0; i < maiorLista && resultado.length < 6; i += 1) {
      empurrar(promovidos[i]);
      empurrar(pessoais[i]);
    }
    return resultado;
  }, [services, groups, sponsoredOffers, interests]);

  const aoRolar = () => {
    const track = trackRef.current;
    if (!track) return;
    const largura = track.clientWidth || 1;
    setIndex(Math.round(track.scrollLeft / largura));
  };

  const ir = (dir) => {
    const track = trackRef.current;
    if (!track || !slides.length) return;
    const proximo = (index + dir + slides.length) % slides.length;
    setIndex(proximo);
    track.scrollTo({ left: proximo * track.clientWidth, behavior: 'smooth' });
  };

  /* Anda sozinho a cada 5s; pausa quando a pessoa encosta. */
  const pausado = useRef(false);
  useEffect(() => {
    if (slides.length < 2) return undefined;
    const timer = setInterval(() => {
      if (pausado.current) return;
      ir(1);
    }, 5000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slides.length, index]);

  if (!slides.length) return null;

  return (
    <section
      className={`cat-banner ${className}`.trim()}
      aria-label="Grupos em destaque"
      onMouseEnter={() => { pausado.current = true; }}
      onMouseLeave={() => { pausado.current = false; }}
    >
      <div className="cat-banner-track" ref={trackRef} onScroll={aoRolar}>
        {slides.map((slide) => {
          const individual = slide.mode === 'individual';
          const vagasTexto = individual
            ? 'Via Parceiro · até 48h úteis'
            : slide.vagas === 1
              ? 'Só 1 vaga'
              : slide.vagas > 1
                ? `${slide.vagas} vagas`
                : 'Grupo compartilhado';
          return (
            <Link
              key={slide.key}
              className="cat-banner-card cat-banner-card--grupo"
              to={slide.href}
              style={
                slide.service?.color
                  ? { '--banner-color': `${slide.service.color}2E` }
                  : undefined
              }
              onClick={() => {
                if (slide.offerId) {
                  registerSponsorMetric(slide.offerId, 'impression');
                  registerSponsorClick(slide.offerId);
                }
              }}
            >
              <div className="cat-banner-overlay" />
              <div className="cat-banner-content">
                {/* Título à esquerda; vagas/prazo na mesma linha, na
                    extremidade oposta (pedido do Gabriel, 29/12). */}
                <div className="cat-banner-head">
                  <div className="cat-banner-title-row">
                    <span className="cat-banner-logo">
                      {slide.service?.icon_url ? (
                        <img src={slide.service.icon_url} alt="" loading="lazy" />
                      ) : (
                        <span className="cat-banner-logo-letter">
                          {(slide.service?.name || '?').charAt(0).toUpperCase()}
                        </span>
                      )}
                    </span>
                    <div className="cat-banner-titles">
                      <span className="cat-banner-badge">
                        <Sparkles size={11} /> {slide.selo}
                      </span>
                      <h3 className="cat-banner-title">{slide.group.name}</h3>
                    </div>
                  </div>
                  <span className={`cat-banner-vagas${slide.vagas === 1 ? ' cat-banner-vagas--urgente' : ''}`}>
                    {individual ? <Clock size={12} /> : <Users size={12} />}
                    {vagasTexto}
                  </span>
                </div>

                <div className="cat-banner-foot">
                  <div className="cat-banner-price">
                    <span className="cat-banner-price-value">{fmtBRL(slide.preco)}</span>
                    <small>{cicloLabel(slide.group)}{individual ? '' : ' por perfil'}</small>
                    {slide.entrada > 0 && (
                      <span className="cat-banner-entrada">+ entrada {fmtBRL(slide.entrada)}</span>
                    )}
                  </div>
                  <span className="cat-banner-cta">
                    Ver grupo <ArrowRight size={15} />
                  </span>
                </div>
              </div>
            </Link>
          );
        })}
      </div>

      {slides.length > 1 && (
        <>
          <button
            type="button"
            className="cat-banner-nav cat-banner-nav--prev"
            onClick={() => ir(-1)}
            aria-label="Grupo anterior"
          >
            ‹
          </button>
          <button
            type="button"
            className="cat-banner-nav cat-banner-nav--next"
            onClick={() => ir(1)}
            aria-label="Próximo grupo"
          >
            ›
          </button>
          <div className="cat-banner-dots">
            {slides.map((slide, i) => (
              <button
                key={slide.key}
                type="button"
                className={`cat-banner-dot ${i === index ? 'active' : ''}`}
                onClick={() => {
                  setIndex(i);
                  const track = trackRef.current;
                  if (track) track.scrollTo({ left: i * track.clientWidth, behavior: 'smooth' });
                }}
                aria-label={`Ir para ${slide.group.name}`}
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
