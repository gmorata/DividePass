// Lógica pura do cancelamento de assinatura pelo admin.
// Sem imports: dá para testar fora do Deno (node --experimental-strip-types).

export type SubscriptionRow = {
  id: string;
  user_id: string;
  group_id: string | null;
  gateway: string | null;
  status: string | null;
  billing_status: string | null;
  gateway_subscription_id: string | null;
  woovi_subscription_id: string | null;
  woovi_recurrence_status: string | null;
  gateway_status: string | null;
};

export type WooviCancelResult = {
  ok: boolean;
  alreadyCancelled: boolean;
  // Status da recorrência para gravar em woovi_recurrence_status (quando ok).
  recurrenceStatus: string | null;
  error: string | null;
};

const WOOVI_CANCELLED_STATUSES = ["CANCELLED", "CANCELED", "REJECTED", "INACTIVE"];

export function isWooviSubscription(sub: SubscriptionRow): boolean {
  return (sub.gateway || "").toLowerCase() === "woovi";
}

// ID que a Woovi aceita no cancelamento: globalID (woovi_subscription_id,
// formato PaymentSubscription:...) ou correlationID.
export function wooviSubscriptionId(sub: SubscriptionRow): string | null {
  const id = sub.woovi_subscription_id || sub.gateway_subscription_id;
  return id && String(id).trim() !== "" ? String(id).trim() : null;
}

// Já cancelada/revogada na Woovi: cancelar de novo é sucesso (idempotente),
// sem chamar a API outra vez.
export function alreadyCancelledInWoovi(sub: SubscriptionRow): boolean {
  const status = (sub.woovi_recurrence_status || "").toUpperCase();
  return WOOVI_CANCELLED_STATUSES.includes(status);
}

function extractWooviStatus(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const root = body as Record<string, unknown>;
  const subscription = (root.subscription || root) as Record<string, unknown>;
  const pixRecurring = (subscription.pixRecurring || {}) as Record<string, unknown>;
  const status = pixRecurring.status || subscription.status || root.status;
  return typeof status === "string" && status.trim() !== ""
    ? status.trim().toUpperCase()
    : null;
}

function extractWooviError(body: unknown, rawText: string): string {
  if (body && typeof body === "object") {
    const root = body as Record<string, unknown>;
    const message = root.error || root.message;
    if (typeof message === "string" && message.trim() !== "") return message.trim();
  }
  return rawText.trim().slice(0, 300);
}

// Interpreta a resposta de PUT /api/v1/subscriptions/{id}/cancel.
// Só retorna ok quando a Woovi confirmou o cancelamento (ou já estava
// cancelada). Qualquer outra coisa é erro e o cancelamento local NÃO deve
// acontecer, para não deixar cobrança viva com assinatura "cancelada" aqui.
export function parseWooviCancelResponse(
  httpStatus: number,
  rawText: string,
): WooviCancelResult {
  let body: unknown = null;
  try {
    body = rawText ? JSON.parse(rawText) : null;
  } catch {
    body = null;
  }

  if (httpStatus >= 200 && httpStatus < 300) {
    const status = extractWooviStatus(body);
    return {
      ok: true,
      alreadyCancelled: false,
      // A Woovi usa CANCELLED na recorrência Pix Automático e INACTIVE na
      // assinatura; sem status no corpo, registramos CANCELLED.
      recurrenceStatus: status || "CANCELLED",
      error: null,
    };
  }

  const wooviError = extractWooviError(body, rawText);

  // Segunda chamada para uma assinatura já cancelada na Woovi: sucesso.
  if (
    (httpStatus === 400 || httpStatus === 409) &&
    /cancel|inativ|inactive/i.test(wooviError)
  ) {
    return {
      ok: true,
      alreadyCancelled: true,
      recurrenceStatus: "CANCELLED",
      error: null,
    };
  }

  if (httpStatus === 401 || httpStatus === 403) {
    return {
      ok: false,
      alreadyCancelled: false,
      recurrenceStatus: null,
      error:
        "A Woovi recusou a credencial (confira o AppID e o escopo SUBSCRIPTION_CANCEL_PUT). Nada foi cancelado.",
    };
  }

  if (httpStatus === 404) {
    return {
      ok: false,
      alreadyCancelled: false,
      recurrenceStatus: null,
      error:
        "Assinatura não encontrada na Woovi pelo ID salvo. Nada foi cancelado aqui; confira o ID da cobrança na Woovi antes de tentar de novo.",
    };
  }

  return {
    ok: false,
    alreadyCancelled: false,
    recurrenceStatus: null,
    error: `A Woovi não confirmou o cancelamento (HTTP ${httpStatus}${
      wooviError ? `: ${wooviError}` : ""
    }). Nada foi cancelado aqui.`,
  };
}

// Update local aplicado somente depois da confirmação da Woovi
// (ou direto, quando o gateway não é Woovi).
export function buildLocalCancelUpdate(
  sub: SubscriptionRow,
  nowIso: string,
  woovi: WooviCancelResult | null,
): Record<string, unknown> {
  const update: Record<string, unknown> = {
    status: "cancelled",
    billing_status: "cancelled",
    updated_at: nowIso,
  };

  if (isWooviSubscription(sub) && woovi?.ok) {
    update.gateway_status = "cancelled";
    update.woovi_recurrence_status = woovi.recurrenceStatus || "CANCELLED";
  }

  return update;
}
