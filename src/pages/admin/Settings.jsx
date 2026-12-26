import { useState, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import { Settings as SettingsIcon, Save, Loader2, Info, AlertTriangle, CreditCard, Zap, Shield, Globe, Mail } from 'lucide-react';
import './Settings.css';

const DEFAULTS = {
  gateway_fee_percent: '4.98',
  platform_fee_percent: '3.95',
  default_entrance_fee: '15.00',
  active_gateway: 'mercadopago',
};

const GATEWAYS = [
  {
    id: 'mercadopago',
    name: 'Mercado Pago',
    description: 'Gateway principal. Checkout Pro, PIX, cartão, boleto.',
    icon: <CreditCard size={24} />,
    color: '#009ee3',
    serverKeys: ['mercadopago_public_key', 'mercadopago_access_token', 'mercadopago_client_id', 'mercadopago_client_secret'],
    publicKeys: [],
  },
  {
    id: 'stripe',
    name: 'Stripe',
    description: 'Gateway global. Cartão, PIX, Checkout Session.',
    icon: <Globe size={24} />,
    color: '#635bff',
    serverKeys: ['stripe_secret_key', 'stripe_webhook_secret'],
    publicKeys: [],
  },
  {
    id: 'asaas',
    name: 'Asaas',
    description: 'Gateway brasileiro. PIX, boleto, cartão, recorrência.',
    icon: <Zap size={24} />,
    color: '#00c853',
    serverKeys: ['asaas_api_key'],
    publicKeys: ['asaas_env'],
  },
  {
    id: 'iopay',
    name: 'IOPay',
    description: 'Gateway brasileiro. PIX, boleto, cartão.',
    icon: <Shield size={24} />,
    color: '#ff6d00',
    serverKeys: ['iopay_secret', 'iopay_email', 'iopay_seller_id'],
    publicKeys: ['iopay_env'],
  },
  {
    id: 'pagarme',
    name: 'Pagar.me',
    description: 'Gateway brasileiro. PIX, cartão, boleto, recorrência.',
    icon: <CreditCard size={24} />,
    color: '#e91e63',
    serverKeys: ['pagarme_secret_key', 'pagarme_public_key'],
    publicKeys: [],
  },
  {
    id: 'woovi',
    name: 'Woovi',
    description: 'PIX Automático (cobrança recorrente). Cancelar no admin cancela a cobrança na Woovi.',
    icon: <Zap size={24} />,
    color: '#00b894',
    serverKeys: ['woovi_app_id'],
    publicKeys: [],
  },
];

const SMTP_KEYS = [
  'smtp_host', 'smtp_port',
  'smtp_user_support', 'smtp_user_noreply',
  'smtp_from_support', 'smtp_from_noreply',
];

// Write-only: chaves secretas/identificadoras de gateway (serverKeys) vivem
// como segredos no servidor e nunca são lidas nem gravadas pelo frontend.
// Esta tela só lê/grava a config pública abaixo (taxas, ambiente, gateway
// ativo e SMTP host/porta/remetentes).
const PUBLIC_SETTING_KEYS = [
  'gateway_fee_percent',
  'platform_fee_percent',
  'default_entrance_fee',
  'active_gateway',
  ...GATEWAYS.flatMap((g) => g.publicKeys),
  ...SMTP_KEYS,
];

function Settings() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState('');
  const [error, setError] = useState('');

  const [gatewayFee, setGatewayFee] = useState('');
  const [platformFee, setPlatformFee] = useState('');
  const [entranceFee, setEntranceFee] = useState('');
  const [activeGateway, setActiveGateway] = useState('mercadopago');
  const [gatewayPublicConfigs, setGatewayPublicConfigs] = useState({});
  const [smtpConfigs, setSmtpConfigs] = useState({});

  useEffect(() => {
    async function fetchSettings() {
      setLoading(true);
      const { data, error: err } = await supabase
        .from('app_settings')
        .select('key, value')
        .in('key', PUBLIC_SETTING_KEYS);

      if (err) {
        setError('Erro ao carregar configurações.');
        setLoading(false);
        return;
      }

      const map = {};
      (data || []).forEach((row) => {
        map[row.key] = row.value;
      });

      setGatewayFee(map.gateway_fee_percent ?? DEFAULTS.gateway_fee_percent);
      setPlatformFee(map.platform_fee_percent ?? DEFAULTS.platform_fee_percent);
      setEntranceFee(map.default_entrance_fee ?? DEFAULTS.default_entrance_fee);
      setActiveGateway(map.active_gateway ?? DEFAULTS.active_gateway);

      const configs = {};
      GATEWAYS.forEach((g) => {
        g.publicKeys.forEach((key) => {
          configs[key] = map[key] ?? '';
        });
      });
      setGatewayPublicConfigs(configs);

      const smtpCfg = {};
      SMTP_KEYS.forEach((key) => {
        smtpCfg[key] = map[key] ?? '';
      });
      setSmtpConfigs(smtpCfg);

      setLoading(false);
    }

    fetchSettings();
  }, []);

  const handleGatewayPublicConfigChange = (key, value) => {
    setGatewayPublicConfigs((prev) => ({ ...prev, [key]: value }));
  };

  const handleSmtpConfigChange = (key, value) => {
    setSmtpConfigs((prev) => ({ ...prev, [key]: value }));
  };

  const handleSave = async () => {
    setSaving(true);
    setError('');
    setSuccess('');

    try {
      const updates = [
        { key: 'gateway_fee_percent', value: gatewayFee },
        { key: 'platform_fee_percent', value: platformFee },
        { key: 'default_entrance_fee', value: entranceFee },
        { key: 'active_gateway', value: activeGateway },
      ];

      Object.entries(gatewayPublicConfigs).forEach(([key, value]) => {
        updates.push({ key, value });
      });

      Object.entries(smtpConfigs).forEach(([key, value]) => {
        updates.push({ key, value });
      });

      // Nunca gravar chave fora da allowlist pública (segredo/identificador
      // de gateway não passa por aqui) nem valor vazio: salvar esta tela
      // não apaga nem sobrescreve credencial configurada no servidor.
      const publicUpdates = updates.filter(
        ({ key, value }) =>
          PUBLIC_SETTING_KEYS.includes(key) &&
          value !== null &&
          value !== undefined &&
          String(value).trim() !== ''
      );

      const { error: err } = await supabase
        .from('app_settings')
        .upsert(publicUpdates, { onConflict: 'key' });

      if (err) throw err;

      setSuccess('Configurações salvas com sucesso!');
      setTimeout(() => setSuccess(''), 3000);
    } catch (err) {
      setError(err.message || 'Erro ao salvar configurações.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="fade-in">
        <div className="admin-header">
          <h1>Configurações da Plataforma</h1>
        </div>
        <div className="loading-state">
          <div className="loading-spinner" />
          <span>Carregando configurações...</span>
        </div>
      </div>
    );
  }

  const selectedGateway = GATEWAYS.find((g) => g.id === activeGateway);

  return (
    <div className="fade-in settings-page">
      <div className="admin-header">
        <h1>
          <SettingsIcon size={22} />
          Configurações da Plataforma
        </h1>
        <p>Gerencie gateway de pagamento, taxas e configurações globais</p>
      </div>

      {error && <div className="error-banner">{error}</div>}
      {success && <div className="success-banner">{success}</div>}

      <div className="settings-card">
        {/* ── Gateway Selector ── */}
        <section className="settings-section">
          <div className="settings-section-header">
            <h2>Gateway de Pagamento</h2>
          </div>

          <div className="settings-section-body">
            <p className="gateway-description">
              Selecione qual gateway processará os pagamentos da plataforma.
              O webhook de cada gateway será configurado automaticamente.
            </p>

            <div className="gateway-grid">
              {GATEWAYS.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  className={`gateway-card ${activeGateway === g.id ? 'active' : ''}`}
                  onClick={() => setActiveGateway(g.id)}
                >
                  <div className="gateway-card-icon" style={{ color: g.color }}>
                    {g.icon}
                  </div>
                  <div className="gateway-card-info">
                    <strong>{g.name}</strong>
                    <span>{g.description}</span>
                  </div>
                  {activeGateway === g.id && (
                    <div className="gateway-card-check">
                      <div className="gateway-check-dot" style={{ background: g.color }} />
                    </div>
                  )}
                </button>
              ))}
            </div>

            <div className="settings-info-block">
              <Info size={16} />
              <p>
                Webhook URL para o gateway ativo:{' '}
                <strong>
                  https://lasoouwboxspstqvjbsv.supabase.co/functions/v1/{activeGateway}-webhook
                </strong>
              </p>
            </div>
          </div>
        </section>

        {/* ── Gateway Credentials ── */}
        {selectedGateway && (selectedGateway.serverKeys.length > 0 || selectedGateway.publicKeys.length > 0) && (
          <section className="settings-section">
            <div className="settings-section-header">
              <h2>Credenciais — {selectedGateway.name}</h2>
            </div>

            <div className="settings-section-body">
              <div className="settings-info-block warning">
                <AlertTriangle size={16} />
                <p>
                  As credenciais deste gateway ficam configuradas no servidor, como
                  segredos das Edge Functions, e não são lidas nem exibidas nesta tela.
                  Para trocar uma credencial, atualize o segredo no servidor.
                  Salvar esta página não altera nem apaga credenciais.
                </p>
              </div>

              <div className="gateway-credentials">
                {selectedGateway.serverKeys.map((key) => (
                  <div className="form-group" key={key}>
                    <label>{formatKeyLabel(key)}</label>
                    <div className="gateway-secret-status">Configurado no servidor</div>
                    <small className="field-hint">{getHint(key)}</small>
                  </div>
                ))}
                {selectedGateway.publicKeys.map((key) => (
                  <div className="form-group" key={key}>
                    <label>{formatKeyLabel(key)}</label>
                    <input
                      type="text"
                      value={gatewayPublicConfigs[key] || ''}
                      onChange={(e) => handleGatewayPublicConfigChange(key, e.target.value)}
                      placeholder={getPlaceholder(key)}
                    />
                    <small className="field-hint">{getHint(key)}</small>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* ── Taxas ── */}
        <section className="settings-section">
          <div className="settings-section-header">
            <h2>Taxas</h2>
          </div>

          <div className="settings-section-body">
            <div className="form-row-2">
              <div className="form-group">
                <label>Taxa do Gateway (%)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  value={gatewayFee}
                  onChange={(e) => setGatewayFee(e.target.value)}
                  placeholder="4.98"
                />
                <small className="field-hint">
                  Percentual cobrado pelo gateway de pagamento (ex: 4.98%)
                </small>
              </div>

              <div className="form-group">
                <label>Taxa da Plataforma (%)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  value={platformFee}
                  onChange={(e) => setPlatformFee(e.target.value)}
                  placeholder="3.95"
                />
                <small className="field-hint">
                  Percentual retido pela plataforma (ex: 3.95%)
                </small>
              </div>
            </div>
          </div>
        </section>

        {/* ── Taxa de Entrada ── */}
        <section className="settings-section">
          <div className="settings-section-header">
            <h2>Taxa de Entrada Padrão</h2>
          </div>

          <div className="settings-section-body">
            <div className="form-group">
              <label>Valor (R$)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={entranceFee}
                onChange={(e) => setEntranceFee(e.target.value)}
                placeholder="15.00"
              />
            </div>

            <div className="settings-info-block">
              <Info size={16} />
              <p>
                A taxa de entrada é cobrada apenas <strong>UMA VEZ</strong> para garantir a vaga
                do membro no grupo. Ela cobre os encargos da taxa da plataforma, taxas de
                transferências e depósitos bancários. Nas renovações futuras, o membro pagará
                apenas o valor da assinatura.
              </p>
            </div>

            <div className="settings-info-block warning">
              <AlertTriangle size={16} />
              <p>
                Grupos criados por usuários sempre terão taxa de entrada. Apenas o admin pode
                remover no editor de grupos.
              </p>
            </div>
          </div>
        </section>

        {/* ── SMTP Email ── */}
        <section className="settings-section">
          <div className="settings-section-header">
            <h2>
              <Mail size={18} />
              SMTP - Envio de E-mails
            </h2>
          </div>

          <div className="settings-section-body">
            <div className="settings-info-block">
              <Info size={16} />
              <p>
                Configurações de e-mail para suporte e notificações.
                <strong> A senha SMTP é armazenada como segredo do Supabase (não aparece aqui).</strong>
              </p>
            </div>

            <div className="form-row-2">
              <div className="form-group">
                <label>SMTP Host</label>
                <input
                  type="text"
                  value={smtpConfigs.smtp_host || ''}
                  onChange={(e) => handleSmtpConfigChange('smtp_host', e.target.value)}
                  placeholder="mail.dividepass.com"
                />
              </div>
              <div className="form-group">
                <label>SMTP Porta</label>
                <input
                  type="number"
                  value={smtpConfigs.smtp_port || ''}
                  onChange={(e) => handleSmtpConfigChange('smtp_port', e.target.value)}
                  placeholder="465"
                />
              </div>
            </div>

            <div className="form-row-2">
              <div className="form-group">
                <label>Usuário Suporte</label>
                <input
                  type="text"
                  value={smtpConfigs.smtp_user_support || ''}
                  onChange={(e) => handleSmtpConfigChange('smtp_user_support', e.target.value)}
                  placeholder="suporte@dividepass.com"
                />
                <small className="field-hint">Email usado para envio de suporte</small>
              </div>
              <div className="form-group">
                <label>Usuário Noreply</label>
                <input
                  type="text"
                  value={smtpConfigs.smtp_user_noreply || ''}
                  onChange={(e) => handleSmtpConfigChange('smtp_user_noreply', e.target.value)}
                  placeholder="noreply@dividepass.com"
                />
                <small className="field-hint">Email usado para códigos, senhas, notificações</small>
              </div>
            </div>

            <div className="form-row-2">
              <div className="form-group">
                <label>From Suporte</label>
                <input
                  type="text"
                  value={smtpConfigs.smtp_from_support || ''}
                  onChange={(e) => handleSmtpConfigChange('smtp_from_support', e.target.value)}
                  placeholder="DividePass Suporte <suporte@dividepass.com>"
                />
                <small className="field-hint">Nome + email exibido no envio de suporte</small>
              </div>
              <div className="form-group">
                <label>From Noreply</label>
                <input
                  type="text"
                  value={smtpConfigs.smtp_from_noreply || ''}
                  onChange={(e) => handleSmtpConfigChange('smtp_from_noreply', e.target.value)}
                  placeholder="DividePass <noreply@dividepass.com>"
                />
                <small className="field-hint">Nome + email exibido em códigos e notificações</small>
              </div>
            </div>

            <div className="settings-info-block warning">
              <AlertTriangle size={16} />
              <p>
                A senha SMTP é configurada como segredo do Supabase via CLI:
                <code> npx supabase secrets set SMTP_PASS=sua_senha</code>
              </p>
            </div>
          </div>
        </section>
      </div>

      <div className="settings-footer">
        <button
          type="button"
          className="btn btn-primary"
          onClick={handleSave}
          disabled={saving}
        >
          {saving ? <Loader2 size={16} className="spin" /> : <Save size={16} />}
          Salvar Configurações
        </button>
      </div>
    </div>
  );
}

function formatKeyLabel(key) {
  const labels = {
    mercadopago_public_key: 'Public Key',
    mercadopago_access_token: 'Access Token',
    mercadopago_client_id: 'Client ID',
    mercadopago_client_secret: 'Client Secret',
    stripe_secret_key: 'Chave Secreta (Secret Key)',
    stripe_webhook_secret: 'Secret do Webhook',
    asaas_api_key: 'Chave de API',
    asaas_env: 'Ambiente',
    iopay_secret: 'Secret',
    iopay_email: 'E-mail',
    iopay_seller_id: 'IO Seller ID',
    iopay_env: 'Ambiente',
    pagarme_api_key: 'Chave API (Secret Key)',
    pagarme_secret_key: 'Chave Secreta (Secret Key)',
    pagarme_public_key: 'Chave Pública (Public Key)',
  };
  return labels[key] || key;
}

function getPlaceholder(key) {
  const placeholders = {
    asaas_env: 'sandbox ou production',
    iopay_env: 'sandbox ou production',
  };
  return placeholders[key] || '';
}

function getHint(key) {
  const hints = {
    mercadopago_public_key: 'Obtida no painel do Mercado Pago > Credenciais',
    mercadopago_access_token: 'Obtida no painel do Mercado Pago > Credenciais',
    mercadopago_client_id: 'Obtida no painel do Mercado Pago > Credenciais > Client ID',
    mercadopago_client_secret: 'Obtida no painel do Mercado Pago > Credenciais > Client Secret',
    stripe_secret_key: 'Obtida no painel do Stripe > Developers > API keys',
    stripe_webhook_secret: 'Obtida no Stripe > Developers > Webhooks > Signing secret',
    asaas_api_key: 'Obtida no Asaas > Configurações > API',
    asaas_env: 'sandbox para testes, production para produção',
    iopay_secret: 'Obtida na Conta Digital IO > Vendas > Pagamentos Online',
    iopay_email: 'E-mail da conta IOPay',
    iopay_seller_id: 'IO Seller ID da conta IOPay',
    iopay_env: 'sandbox para testes, production para produção',
    pagarme_api_key: 'Obtida no painel Pagar.me > Configurações > API Keys',
    pagarme_secret_key: 'Obtida no painel Pagar.me > Configurações > API Keys > Chave Secreta',
    pagarme_public_key: 'Obtida no painel Pagar.me > Configurações > API Keys > Chave Pública',
  };
  return hints[key] || '';
}

export default Settings;
