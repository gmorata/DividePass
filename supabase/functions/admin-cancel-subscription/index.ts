// admin-cancel-subscription
//
// Cancela uma assinatura pelo painel admin garantindo que a cobrança
// automática na Woovi (Pix Automático) seja cancelada junto.
//
// Fluxo:
// 1. Exige JWT de admin (app_metadata.role ou public.users.role = 'admin').
// 2. Se gateway = 'woovi' e a recorrência ainda não está cancelada,
//    chama PUT https://api.woovi.com/api/v1/subscriptions/{id}/cancel
//    com o AppID do servidor (segredo WOOVI_APP_ID da Edge Function ou
//    app_settings.woovi_app_id, lido só aqui no servidor).
// 3. Só marca user_subscriptions como cancelled (status + billing_status)
//    depois que a Woovi confirma. Se a Woovi falhar, nada muda no banco
//    e o admin recebe o erro para tentar de novo.
// 4. Gateway diferente de Woovi: cancela só local, sem chamar a Woovi.
// 5. Idempotente: assinatura já cancelada na Woovi retorna sucesso, então
//    repetir a chamada também conserta registros cancelados só localmente.
//
// Deploy: supabase functions deploy admin-cancel-subscription
// Segredo necessário (o mesmo usado na criação da cobrança Woovi):
//   supabase secrets set WOOVI_APP_ID=<AppID da Woovi>
// O AppID precisa do escopo SUBSCRIPTION_CANCEL_PUT.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  alreadyCancelledInWoovi,
  buildLocalCancelUpdate,
  isWooviSubscription,
  parseWooviCancelResponse,
  wooviSubscriptionId,
  type SubscriptionRow,
  type WooviCancelResult,
} from "./cancel-logic.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export default {
  fetch: async (req: Request): Promise<Response> => {
    if (req.method === "OPTIONS") {
      return new Response("ok", { headers: corsHeaders });
    }
    if (req.method !== "POST") {
      return json({ error: "Método não permitido" }, 405);
    }

    try {
      const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
      const supabaseServiceKey =
        Deno.env.get("SERVICE_ROLE_KEY") ??
        Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ??
        "";
      if (!supabaseUrl || !supabaseServiceKey) {
        return json({ error: "Servidor sem configuração do Supabase" }, 500);
      }
      const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);

      // --- Autenticação: só admin ---
      const authHeader = req.headers.get("authorization") || "";
      if (!authHeader.startsWith("Bearer ")) {
        return json({ error: "Token não fornecido" }, 401);
      }
      const jwt = authHeader.replace("Bearer ", "");
      const {
        data: { user: caller },
        error: callerError,
      } = await supabaseAdmin.auth.getUser(jwt);
      if (callerError || !caller) {
        return json({ error: "Token inválido" }, 401);
      }

      let isAdmin = caller.app_metadata?.role === "admin";
      if (!isAdmin) {
        const { data: profile } = await supabaseAdmin
          .from("users")
          .select("role")
          .eq("id", caller.id)
          .maybeSingle();
        isAdmin = profile?.role === "admin";
      }
      if (!isAdmin) {
        return json({ error: "Apenas administradores" }, 403);
      }

      // --- Assinatura alvo ---
      const body = await req.json().catch(() => ({}));
      const subscriptionId = body?.subscription_id;
      if (!subscriptionId) {
        return json({ error: "subscription_id é obrigatório" }, 400);
      }

      const { data: sub, error: subFetchError } = await supabaseAdmin
        .from("user_subscriptions")
        .select(
          "id, user_id, group_id, gateway, status, billing_status, gateway_subscription_id, woovi_subscription_id, woovi_recurrence_status, gateway_status",
        )
        .eq("id", subscriptionId)
        .maybeSingle();
      if (subFetchError) throw subFetchError;
      if (!sub) {
        return json({ error: "Assinatura não encontrada" }, 404);
      }
      const subscription = sub as SubscriptionRow;

      // --- Cancela na Woovi primeiro (quando aplicável) ---
      let woovi: WooviCancelResult | null = null;
      let wooviAlreadyCancelled = false;

      if (isWooviSubscription(subscription)) {
        if (alreadyCancelledInWoovi(subscription)) {
          wooviAlreadyCancelled = true;
          woovi = {
            ok: true,
            alreadyCancelled: true,
            recurrenceStatus:
              (subscription.woovi_recurrence_status || "CANCELLED").toUpperCase(),
            error: null,
          };
        } else {
          const wooviId = wooviSubscriptionId(subscription);
          if (!wooviId) {
            return json(
              {
                error:
                  "Esta assinatura é da Woovi, mas não tem o ID da cobrança salvo (woovi_subscription_id). Nada foi cancelado; confira a cobrança na Woovi.",
              },
              422,
            );
          }

          let wooviAppId = Deno.env.get("WOOVI_APP_ID") || "";
          if (!wooviAppId) {
            const { data: setting } = await supabaseAdmin
              .from("app_settings")
              .select("value")
              .eq("key", "woovi_app_id")
              .maybeSingle();
            wooviAppId = setting?.value || "";
          }
          if (!wooviAppId) {
            return json(
              {
                error:
                  "Credencial da Woovi não configurada no servidor (segredo WOOVI_APP_ID). Nada foi cancelado.",
              },
              500,
            );
          }

          const wooviBaseUrl = (
            Deno.env.get("WOOVI_API_BASE_URL") || "https://api.woovi.com"
          ).replace(/\/$/, "");

          let wooviResponse: Response;
          try {
            wooviResponse = await fetch(
              `${wooviBaseUrl}/api/v1/subscriptions/${encodeURIComponent(wooviId)}/cancel`,
              {
                method: "PUT",
                headers: { Authorization: wooviAppId },
              },
            );
          } catch (networkError) {
            console.error("admin-cancel-subscription woovi network error:", networkError);
            return json(
              {
                error:
                  "Não consegui falar com a Woovi agora. Nada foi cancelado aqui; tente de novo em instantes.",
              },
              502,
            );
          }

          const rawText = await wooviResponse.text();
          woovi = parseWooviCancelResponse(wooviResponse.status, rawText);
          if (!woovi.ok) {
            console.error(
              "admin-cancel-subscription woovi cancel failed:",
              wooviResponse.status,
              woovi.error,
            );
            return json({ error: woovi.error }, 502);
          }
          wooviAlreadyCancelled = woovi.alreadyCancelled;
        }
      }

      // --- Só agora cancela local ---
      const now = new Date().toISOString();
      const localUpdate = buildLocalCancelUpdate(subscription, now, woovi);

      const { error: subError } = await supabaseAdmin
        .from("user_subscriptions")
        .update(localUpdate)
        .eq("id", subscription.id);
      if (subError) {
        // A Woovi já cancelou; repetir a ação é seguro (idempotente).
        console.error("admin-cancel-subscription local update error:", subError);
        return json(
          {
            error:
              "A cobrança foi cancelada na Woovi, mas falhou ao gravar o cancelamento aqui. Clique em cancelar de novo para concluir.",
          },
          500,
        );
      }

      if (subscription.group_id) {
        const { error: memberError } = await supabaseAdmin
          .from("group_members")
          .update({ status: "inactive", left_at: now })
          .eq("group_id", subscription.group_id)
          .eq("user_id", subscription.user_id);
        if (memberError) {
          console.error("admin-cancel-subscription member update error:", memberError);
          return json(
            {
              error:
                "Assinatura e cobrança canceladas, mas falhou ao tirar o membro do grupo. Clique em cancelar de novo para concluir.",
            },
            500,
          );
        }
      }

      return json({
        success: true,
        subscription_id: subscription.id,
        gateway: subscription.gateway,
        status: "cancelled",
        billing_status: "cancelled",
        woovi_cancelled: isWooviSubscription(subscription),
        woovi_already_cancelled: wooviAlreadyCancelled,
        woovi_recurrence_status: woovi?.recurrenceStatus ?? null,
      });
    } catch (error) {
      console.error("admin-cancel-subscription error:", error);
      return json({ error: (error as Error).message }, 500);
    }
  },
};
