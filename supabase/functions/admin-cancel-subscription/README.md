# admin-cancel-subscription

Quando o admin cancela uma assinatura no painel (`/admin/subscriptions`),
esta função cancela também a cobrança automática na Woovi (Pix Automático)
antes de marcar a assinatura como cancelada no banco.

## Como funciona

1. O painel chama `POST /functions/v1/admin-cancel-subscription` com o JWT
   do admin e `{ "subscription_id": "..." }`.
2. A função confirma que quem chamou é admin.
3. Se `gateway = 'woovi'` e a recorrência ainda não está cancelada, chama
   `PUT https://api.woovi.com/api/v1/subscriptions/{id}/cancel`
   (id = `woovi_subscription_id`, ou `gateway_subscription_id`).
4. Só depois da confirmação da Woovi grava `status = 'cancelled'`,
   `billing_status = 'cancelled'`, `gateway_status = 'cancelled'` e
   `woovi_recurrence_status` retornado, e tira o membro do grupo.
5. Se a Woovi falhar, nada muda no banco e o painel mostra o erro.
6. Gateway diferente de Woovi cancela só local. Repetir a chamada é seguro
   (idempotente) e também conserta assinatura cancelada só localmente.

## Deploy (uma vez)

```bash
supabase functions deploy admin-cancel-subscription
supabase secrets set WOOVI_APP_ID=<AppID da Woovi>
```

- Use o mesmo AppID que já cria a cobrança Woovi. Ele precisa do escopo
  `SUBSCRIPTION_CANCEL_PUT` (painel da Woovi → aplicação → escopos).
- Alternativa ao segredo: linha `woovi_app_id` em `app_settings`
  (lida só no servidor, nunca pelo frontend).
- Sandbox: `supabase secrets set WOOVI_API_BASE_URL=https://api.woovi-sandbox.com`

Sem o deploy desta função, o botão cancelar do painel mostra erro e não
cancela nada (nem local, nem na Woovi) — de propósito, para não voltar ao
comportamento antigo de cancelar só aqui e deixar a cobrança viva.
