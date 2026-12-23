import { mergeDownloads } from './downloads.js';

/* Modo da credencial do grupo: compartilhada x individual.
 *
 * - shared: grupo multiusuário — até X pessoas dividem a MESMA conta/login.
 * - individual: acesso individual — cada assinante recebe a PRÓPRIA credencial
 *   (conta, token ou chave de API). Não é um grupo para dividir login.
 *
 * Fonte da verdade futura: groups.credential_mode. Enquanto a migration não
 * roda, o modo é inferido da tag legada 'Via Parceiro' em groups.tags. */

export function credentialMode(group) {
  if (group?.credential_mode === 'individual' || group?.credential_mode === 'shared') {
    return group.credential_mode;
  }
  const tags = Array.isArray(group?.tags) ? group.tags : [];
  return tags.some((t) => String(t || '').trim().toLowerCase() === 'via parceiro')
    ? 'individual'
    : 'shared';
}

export const CREDENTIAL_MODE_INFO = {
  shared: {
    label: 'Grupo compartilhado',
    short: 'Compartilhado',
    headline: 'Mesma conta para todos os membros',
    whatYouGet: 'Você recebe o login da conta compartilhada e usa o seu perfil dentro dela, junto com os outros membros do grupo.',
    deliveryOfficial: 'Entrega DividePass: o login aparece no painel logo após a confirmação do pagamento.',
    deliveryPartner: 'O dono do grupo libera o login após a confirmação do pagamento — pode levar algumas horas. Você é avisado quando estiver pronto.',
    steps: ['Pague no Pix ou cartão e confirme a vaga.', 'Receba o login em Minhas Credenciais no painel.', 'Entre no serviço e use só o seu perfil.'],
    badges: ['Entrega pelo painel', 'Suporte DividePass', 'Renovação no painel'],
  },
  individual: {
    label: 'Via Parceiro — acesso individual',
    short: 'Via Parceiro',
    tooltip: 'Produto de terceiro, integrado pela DividePass (não é produto oficial DividePass). Sua credencial é solicitada sob demanda após o pagamento — a entrega não é imediata: leva até 48 horas úteis.',
    headline: 'Sua própria chave/token — ninguém divide com você',
    whatYouGet: 'Você recebe uma credencial só sua (conta, token ou chave de API), já com o melhor rateio montado. Não é um login dividido com outras pessoas e não deve ser compartilhado.',
    deliveryOfficial: 'Via Parceiro: sua credencial é solicitada sob demanda após o pagamento e entregue em até 48 horas úteis — não é imediato. Você é avisado e ela aparece no painel.',
    deliveryPartner: 'Via Parceiro: sua credencial é solicitada sob demanda após o pagamento e entregue em até 48 horas úteis — não é imediato. Você é avisado e ela aparece no painel.',
    steps: ['Pague no Pix ou cartão.', 'Solicitamos sua credencial sob demanda: a entrega leva até 48 horas úteis após a confirmação do pagamento (não é imediata).', 'Receba em Minhas Entregas, no painel, e use seguindo as instruções da tela.'],
    badges: ['Credencial só sua', 'Entrega em até 48h úteis — não é imediato', 'Suporte DividePass'],
  },
};

/* Regra da casa: credencial gerada não tem volta. Sem estorno após a
 * geração e SEM garantia de funcionamento/uso — o suporte ajuda com o
 * acesso entregue, sem prometer garantia. */
export const COMPRA_DEFINITIVA = {
  titulo: 'Antes de pagar, confira com carinho 💜',
  aviso: 'Este acesso é Via Parceiro: sua credencial é solicitada sob demanda após a confirmação do pagamento, por isso a entrega não é imediata — leva até 48 horas úteis (fins de semana e feriados não contam). Depois que solicitamos sua credencial, não há como voltar atrás: a compra é definitiva, sem reembolso/estorno e sem garantia de funcionamento/uso. Confira serviço, plano e período antes de concluir, tá? 💜',
  ciencia: 'Entendi: a entrega Via Parceiro leva até 48 horas úteis (não é imediata) e, após a solicitação da minha credencial, a compra é definitiva — sem reembolso/estorno e sem garantia de funcionamento/uso.',
  avisoGeral: 'Para você comprar tranquilo, a gente deixa claro antes: em nenhuma plataforma ou grupo da DividePass há garantia de funcionamento/uso nem reembolso/estorno após o pagamento — a compra é definitiva. Nosso compromisso é outro, e é sério: suporte, diálogo e te explicar a melhor opção para o seu caso, sempre. Confira serviço, plano e período antes de concluir, tá? 💜',
  cienciaGeral: 'Entendi: a compra é definitiva, sem reembolso/estorno e sem garantia de funcionamento/uso. O compromisso da DividePass é suporte e diálogo para explicar a melhor opção.',
  // Versão curta do checkout: o aceite fica na tela ANTES do pagamento;
  // a tela de Pix/cartão é só pagar, sem textão (pedido do dono 23/12).
  cienciaCurta: 'Este grupo é Via Parceiro: suas credenciais podem demorar até 48h úteis para serem geradas e entregues. Compra definitiva, sem reembolso e sem garantia. Você está ciente?',
  cienciaCurtaGeral: 'Compra definitiva, sem reembolso e sem garantia. Nosso compromisso é suporte. Você está ciente?',
  versao: '2026-12-23b',
};

export function deliveryExpectation(group) {
  const info = CREDENTIAL_MODE_INFO[credentialMode(group)];
  return group?.is_official ? info.deliveryOfficial : info.deliveryPartner;
}

/* FAQ padrão por modo, no estilo de página de produto: o que recebo, como
 * recebo, é assinatura?, vínculo com a marca. O admin pode sobrescrever por
 * serviço/grupo (faq jsonb); aqui é só o fallback. */
export function defaultFaq(group, service) {
  const nome = service?.full_name || service?.name || 'o serviço';
  const suporte = 'Em nenhuma plataforma ou grupo há garantia de funcionamento/uso nem reembolso/estorno após o pagamento. Nosso compromisso é suporte e diálogo: a gente te escuta, explica o que aconteceu e te ajuda a enxergar a melhor opção para o seu caso. 💜';
  const estorno = { q: 'Posso pedir reembolso/estorno? Existe garantia?', a: 'Não há reembolso/estorno nem garantia de funcionamento/uso em nenhuma plataforma ou grupo da DividePass — vale para grupo compartilhado, oficial e Via Parceiro. A compra é definitiva após o pagamento (no Via Parceiro, a credencial ainda é solicitada sob demanda, sem volta). Nosso compromisso é suporte e diálogo: te escutar, explicar e ajudar a escolher a melhor opção. Confira serviço, plano e período antes de concluir — a gente avisa tudo antes do pagamento justamente para você comprar tranquilo. 💜' };
  const vinculo = { q: `A DividePass é a ${nome}?`, a: `Não. A DividePass é uma plataforma independente, sem vínculo com ${nome} nem com a empresa dona do serviço. Quem te atende e entrega o acesso é a DividePass.` };
  if (credentialMode(group) === 'individual') {
    return [
      { q: 'O que eu recebo?', a: `Uma credencial individual de ${nome} (conta, token ou chave), só sua, com a cota e o prazo descritos nesta página. Ninguém divide com você.` },
      { q: 'Em quanto tempo recebo? É imediato?', a: 'Não é imediato, tá? 💜 Sua credencial é solicitada sob demanda após a confirmação do pagamento e a entrega leva até 48 horas úteis (fins de semana e feriados não contam). Você é avisado e a credencial aparece em Minhas Entregas, no painel. Não precisa abrir ticket antes desse prazo — está tudo dentro do combinado.' },
      { q: 'É um produto oficial da DividePass?', a: 'Não. É um produto de terceiro, integrado pela DividePass via parceiro. A DividePass vende, entrega pelo painel e atende você no suporte.' },
      { q: 'Como entro e uso?', a: '1) Abra Minhas Entregas no painel. 2) Copie a credencial ou clique no link. 3) Siga as instruções da tela para entrar. Guarde a credencial como uma senha.' },
      { q: 'Isso é um grupo com outras pessoas?', a: 'Não. É um acesso individual, já montado no melhor rateio. Você não divide login, não espera formar grupo e não conhece os outros clientes.' },
      { q: 'Qual a diferença para o grupo compartilhado?', a: 'No compartilhado, várias pessoas usam a mesma conta, cada uma no seu perfil. Aqui, a credencial é só sua.' },
      { q: 'Quanto tempo dura?', a: 'Vale pelo período descrito nesta página, contado da entrega. A data de validade aparece em Minhas Entregas.' },
      { q: 'Como pago?', a: 'Pix ou cartão, no checkout da DividePass. O acesso só é liberado após a confirmação do pagamento.' },
      { q: 'Posso compartilhar minha credencial?', a: 'Não. O acesso é pessoal. Compartilhar pode consumir sua cota e encerrar o acesso sem reembolso.' },
      estorno,
      { q: 'E se não funcionar?', a: suporte },
      { q: 'Posso cancelar ou renovar?', a: 'Você pode não renovar ao fim do período, sem multa. Para renovar, pague de novo pelo painel antes do vencimento para não ficar sem acesso.' },
      vinculo,
    ];
  }
  return [
    { q: 'O que eu recebo?', a: `Uma vaga em um grupo de ${nome}. Você usa a mesma conta dos outros membros, no seu perfil, respeitando as regras do grupo.` },
    { q: 'Em quanto tempo recebo?', a: 'Após a confirmação do pagamento, o login aparece em Minhas Credenciais. Em grupo de outro membro, o dono libera o acesso e você é avisado.' },
    { q: 'Como entro e uso?', a: '1) Abra Minhas Credenciais no painel. 2) Copie o login. 3) Entre no serviço e use somente o perfil indicado para você.' },
    { q: 'Qual a diferença para o acesso individual?', a: 'Aqui a conta é compartilhada entre os membros. No acesso individual, cada cliente recebe uma credencial própria e não divide login com ninguém.' },
    { q: 'Quanto tempo dura?', a: 'Vale pelo período da assinatura descrito nesta página. A renovação e o vencimento aparecem no painel.' },
    { q: 'Como pago?', a: 'Pix ou cartão, no checkout da DividePass. A vaga só é sua após a confirmação do pagamento.' },
    { q: 'Posso trocar a senha ou mexer no perfil dos outros?', a: 'Não. Não altere senha, e-mail, plano nem o perfil de outro membro. Isso pode encerrar seu acesso.' },
    estorno,
    { q: 'E se der problema?', a: suporte },
    { q: 'Posso cancelar ou renovar?', a: 'Você pode cancelar a renovação no painel a qualquer momento e usar até o fim do período pago. Para continuar, renove antes do vencimento.' },
    vinculo,
  ];
}

/* Resolve FAQ/vídeo/como-funciona com fallback grupo -> serviço -> padrão. */
export function resolveGroupContent(group, service) {
  const faq = (Array.isArray(group?.faq) && group.faq.length ? group.faq
    : Array.isArray(service?.faq) && service.faq.length ? service.faq
    : defaultFaq(group, service));
  return {
    mode: credentialMode(group),
    info: CREDENTIAL_MODE_INFO[credentialMode(group)],
    faq: faq.filter((i) => i?.q && i?.a),
    videoUrl: group?.video_url || service?.video_url || null,
    howItWorks: group?.how_it_works || service?.how_it_works || null,
    delivery: deliveryExpectation(group),
    // Downloads por plataforma: serviço é a base, grupo complementa/sobrescreve.
    downloads: mergeDownloads(service?.downloads, group?.downloads, group?.download_url),
  };
}

/* URL de embed segura: só YouTube/Vimeo conhecidos; mp4 vira <video>. */
export function videoEmbed(url) {
  if (!url) return null;
  const yt = String(url).match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{6,})/);
  if (yt) return { type: 'iframe', src: `https://www.youtube-nocookie.com/embed/${yt[1]}` };
  const vm = String(url).match(/vimeo\.com\/(\d+)/);
  if (vm) return { type: 'iframe', src: `https://player.vimeo.com/video/${vm[1]}` };
  if (/^https:\/\/.+\.mp4(\?.*)?$/i.test(url)) return { type: 'video', src: url };
  return null;
}

/* FAQ no admin é editado como texto: uma pergunta por linha "Pergunta | Resposta". */
export function faqToText(faq) {
  return (Array.isArray(faq) ? faq : []).map((i) => `${i.q} | ${i.a}`).join('\n');
}
export function textToFaq(text) {
  return String(text || '').split('\n').map((l) => {
    const [q, ...rest] = l.split('|');
    return q?.trim() && rest.join('|').trim() ? { q: q.trim(), a: rest.join('|').trim() } : null;
  }).filter(Boolean);
}
