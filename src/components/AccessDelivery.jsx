import { useState } from 'react';
import { Copy, Check, Download, PlayCircle, KeyRound, Globe, Clock, PackageCheck, RefreshCw, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import DownloadsList from './DownloadsList';
import { normalizeDownloads } from '../lib/downloads';
import './AccessDelivery.css';

/* Entrega de credencial individual (token/API) — padrão visual aprovado:
 * SEU ACESSO ESTÁ AQUI, copiar tudo/.txt, key, gateway, vídeo, passos,
 * dados de acesso e itens do pedido. Fornecedor nunca é nomeado/linkado:
 * download/vídeo só com URL DividePass configurada. */
export const PASSOS_TOKEN_PADRAO = [
  'Assista ao vídeo de como usar.',
  'Baixe o aplicativo Gateway da DividePass.',
  'No Gateway, abra Configurações Avançadas e cole a URL do gateway acima.',
  'Cole a sua key (acima).',
  'Ative a conexão e comece a usar.',
];

/* Gabriel (26/12/2026): "Baixar .txt" só faz sentido para token/API ou
 * código muito grande. Usuário normal (e-mail/senha, código curto, link)
 * já tem botão copiar em cada campo — sem .txt poluindo a tela. */
export function mostrarBaixarTxt({ keyValue, gatewayUrl, baseUrl, endpoints, credentialLevels } = {}) {
  const credList = (Array.isArray(credentialLevels) ? credentialLevels : [])
    .filter((c) => c?.value || (c?.fields || []).some((f) => f?.value));
  if (credList.length) {
    return credList.some((c) => {
      if (c.type === 'api_key' || c.type === 'token') return true;
      return (c.fields || []).some((f) => f?.value && (
        f.kind === 'token'
        || (['code', 'text'].includes(f.kind) && String(f.value).trim().length >= 40)
      ));
    });
  }
  // Legado sem níveis: gateway/base/endpoint = entrega token/API.
  if (gatewayUrl || baseUrl || (Array.isArray(endpoints) && endpoints.some((e) => e?.url))) return true;
  return String(keyValue || '').trim().length >= 40;
}

function Campo({ rotulo, valor, icone: Icone }) {
  const [ok, setOk] = useState(false);
  if (!valor) return null;
  const copiar = async () => {
    try { await navigator.clipboard.writeText(String(valor)); setOk(true); setTimeout(() => setOk(false), 1800); }
    catch { toast.error('Não consegui copiar. Selecione o texto à mão.'); }
  };
  return (
    <div className="ad-field">
      <span className="ad-field-label">{Icone && <Icone size={13} />} {rotulo}</span>
      <div className="ad-field-row">
        <code>{valor}</code>
        <button type="button" onClick={copiar} aria-label={`Copiar ${rotulo}`} title="Copiar">
          {ok ? <Check size={15} /> : <Copy size={15} />}
        </button>
      </div>
    </div>
  );
}

export default function AccessDelivery({
  keyValue, gatewayUrl, baseUrl, endpoints, credentialLevels, videoUrl, downloadUrl, downloads, deliveryUrl,
  steps, items, pending, produto,
}) {
  const downloadItems = normalizeDownloads(downloads, downloadUrl);
  const epList = (Array.isArray(endpoints) ? endpoints : [])
    .filter((e) => e?.url);
  const credList = (Array.isArray(credentialLevels) ? credentialLevels : [])
    .filter((c) => c?.value || (c?.fields || []).some((f) => f?.value));
  const passos = steps?.length ? steps : PASSOS_TOKEN_PADRAO;
  const textoTudo = [
    produto ? `Produto: ${produto}` : null,
    ...(credList.length
      ? credList.flatMap((c) => (c.fields?.length ? c.fields.filter((f) => f.value).map((f) => `${f.label || 'Campo'}: ${f.value}`) : [`${c.label || 'Credencial'}: ${c.value}`]))
      : [keyValue ? `API Key: ${keyValue}` : null]),
    ...(epList.length
      ? epList.map((e) => `Endpoint ${e.label || ''}: ${e.url}`.trim())
      : [gatewayUrl ? `URL do Gateway: ${gatewayUrl}` : null,
         baseUrl ? `Base URL: ${baseUrl}` : null]),
    deliveryUrl ? `Link de acesso: ${deliveryUrl}` : null,
    '', 'Como usar:', ...passos.map((p, i) => `${i + 1}. ${p}`),
  ].filter((l) => l !== null).join('\n');

  const copiarTudo = async () => {
    try { await navigator.clipboard.writeText(textoTudo); toast.success('Copiado!'); }
    catch { toast.error('Não consegui copiar.'); }
  };
  const baixarTxt = () => {
    const url = URL.createObjectURL(new Blob([textoTudo], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'meu-acesso-dividepass.txt'; a.click();
    URL.revokeObjectURL(url);
  };

  if (pending || (!keyValue && !deliveryUrl)) {
    return (
      <div className="ad-wrap">
        <section className="ad-card ad-pending">
          <span className="ad-eyebrow"><PackageCheck size={14} /> Seu produto</span>
          <h3>Seu acesso está sendo preparado</h3>
          <p className="ad-text">
            Pagamento confirmado, obrigado! 💜 Sua credencial foi solicitada sob demanda
            e aparecerá aqui, só para você, assim que estiver pronta.
          </p>
        </section>

        <section className="ad-card ad-deadline">
          <span className="ad-eyebrow"><Clock size={14} /> Prazo de entrega</span>
          <p className="ad-deadline-big">Até <strong>48 horas úteis</strong></p>
          <p className="ad-text">
            A entrega Via Parceiro não é imediata: fins de semana e feriados não contam
            no prazo. Você é avisado quando estiver pronta — não precisa abrir ticket
            antes desse prazo.
          </p>
        </section>

        {downloadItems.length > 0 && (
          <section className="ad-card">
            <span className="ad-eyebrow"><Download size={14} /> Baixar aplicativo</span>
            <p className="ad-text">Enquanto isso, já pode baixar o aplicativo para o seu aparelho:</p>
            <DownloadsList downloads={downloadItems} title={null} />
          </section>
        )}

        <section className="ad-card ad-rules">
          <span className="ad-eyebrow"><ShieldCheck size={14} /> Regras</span>
          <p className="ad-text">
            Compra definitiva, sem reembolso e sem garantia de funcionamento ou
            continuidade. Nosso compromisso é suporte e diálogo: qualquer dúvida,
            chama a gente. 💜
          </p>
        </section>
      </div>
    );
  }

  return (
    <div className="ad-wrap">
      <div className="ad-card">
        <span className="ad-eyebrow">Seu produto</span>
        <h3>SEU ACESSO ESTÁ AQUI</h3>
        <p className="ad-sub">Tudo o que você precisa para usar o produto aparece abaixo. Credencial pessoal — não compartilhe.</p>
        <div className="ad-actions">
          <button type="button" className="ad-btn-primary" onClick={copiarTudo}><Copy size={15} /> Copiar tudo</button>
          {mostrarBaixarTxt({ keyValue, gatewayUrl, baseUrl, endpoints, credentialLevels }) && (
            <button type="button" className="ad-btn" onClick={baixarTxt}><Download size={15} /> Baixar .txt</button>
          )}
        </div>
        {credList.length
          ? credList.flatMap((c, i) => (c.fields?.length
              ? c.fields.filter((f) => f.value).map((f, j) => (
                  <Campo key={`${i}-${j}`} rotulo={f.label || 'Campo'} valor={f.value} icone={KeyRound} />))
              : [<Campo key={i} rotulo={c.label || 'Sua credencial'} valor={c.value} icone={KeyRound} />]))
          : <Campo rotulo="Sua key" valor={keyValue} icone={KeyRound} />}
        <Campo rotulo="Link de acesso" valor={deliveryUrl} icone={Globe} />
        {epList.length
          ? epList.map((e, i) => (
              <Campo key={i} rotulo={`Endpoint ${e.label || i + 1}`} valor={e.url} icone={Globe} />))
          : <Campo rotulo="URL do gateway" valor={gatewayUrl} icone={Globe} />}
        <div className="ad-actions">
          {deliveryUrl && (
            <a className="ad-btn ad-btn-primary" href={deliveryUrl} target="_blank" rel="noreferrer"><Globe size={15} /> Abrir meu acesso</a>
          )}
          {videoUrl
            ? <a className="ad-btn" href={videoUrl} target="_blank" rel="noreferrer"><PlayCircle size={15} /> Ver o vídeo</a>
            : <button type="button" className="ad-btn" disabled><PlayCircle size={15} /> Ver o vídeo (em breve)</button>}
        </div>
        {/\.(mp4|webm)(\?|$)/i.test(videoUrl || '') && (
          <video className="ad-video" src={videoUrl} controls preload="metadata" style={{ width: '100%', borderRadius: 12, background: '#000', margin: '0.5rem 0' }} />
        )}
      </div>

      {downloadItems.length > 0 && (
        <section className="ad-card">
          <span className="ad-eyebrow"><Download size={14} /> Baixar aplicativo</span>
          <DownloadsList downloads={downloadItems} title={null} />
        </section>
      )}

      <section className="ad-card">
        <span className="ad-eyebrow"><RefreshCw size={14} /> Ativação e renovação</span>
        <ol className="ad-steps">
          {passos.map((p, i) => <li key={i}><span>{i + 1}</span><p>{p}</p></li>)}
        </ol>
        <p className="ad-text ad-renew-note">
          Na renovação, é só manter a assinatura ativa: seu acesso continua aqui,
          sem precisar pedir de novo.
        </p>
      </section>

      <section className="ad-card ad-rules">
        <span className="ad-eyebrow"><ShieldCheck size={14} /> Regras</span>
        <p className="ad-text">
          Credencial pessoal, não compartilhe. Compra definitiva, sem reembolso e
          sem garantia de funcionamento ou continuidade — nosso compromisso é
          suporte e diálogo. 💜
        </p>
      </section>

      <div className="ad-card ad-delivered">
        <span className="ad-eyebrow">Seu item entregue</span>
        <Campo rotulo="API Key" valor={keyValue} icone={KeyRound} />
      </div>

      {(baseUrl || keyValue) && (
        <div className="ad-card">
          <span className="ad-eyebrow">Dados de acesso</span>
          <Campo rotulo="Base URL" valor={baseUrl} icone={Globe} />
          <Campo rotulo="API Key" valor={keyValue} icone={KeyRound} />
        </div>
      )}

      {items?.length > 0 && (
        <div className="ad-card">
          <span className="ad-eyebrow">Itens do pedido</span>
          {items.map((it, i) => (
            <div key={i} className="ad-item">
              <strong>{it.nome}</strong>
              {it.detalhe && <small>{it.detalhe}</small>}
              <small>Acesso disponível no bloco acima ↑</small>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
