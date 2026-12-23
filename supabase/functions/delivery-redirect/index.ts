// ============================================================================
// delivery-redirect — redirect DividePass do link de entrega
//
// Contexto (23/12/2026): o retorno da integração parceira traz
// `delivery_link` (gravado em pulse_entregas.credential_url) e o cliente
// via/copiava esse endereço cru, com o domínio do fornecedor. Regra do
// chefe: fornecedor nunca nomeado/linkado em nada voltado ao cliente.
// Agora o cliente vê/copia só um endereço DividePass
// (dividepass.com/acesso/entrega/<id> ou /acesso/membro/<id>) e esta
// função resolve o destino real no servidor.
//
// REGRAS
//   - verify_jwt=false (config.toml) com guarda interna de JWT, igual a
//     record-purchase-acceptance/admin-impersonate: identidade vem do
//     token, nunca do corpo/query.
//   - Só o DONO da entrega (user_id = JWT) ou admin (app_metadata.role ou
//     public.users.role, critério duplo do projeto) resolve o redirect.
//   - Nada de open redirect: NÃO existe parâmetro de URL. O destino vem
//     exclusivamente da linha no banco (pulse_entregas.credential_url ou
//     member_credentials.credential_value quando credential_type='link'
//     e status='delivered' para o dono). Parâmetro url/to/next = 400.
//   - Anti-enumeração: id inexistente, de outra pessoa ou sem link
//     retornam o MESMO 404 genérico. Id precisa ser UUID; source é
//     allowlist ('entrega' | 'membro').
//   - Destino validado: só http/https (bloqueia javascript:/data: etc.).
//   - Respostas com Cache-Control: no-store e Referrer-Policy:
//     no-referrer; nenhum log com URL/id/credencial (só código de erro).
//
// MODOS
//   - POST {source, id} (front logado, via supabase.functions.invoke):
//     retorna JSON {ok, redirect_url} e a página /acesso/... navega.
//     (Navegação direta do navegador não manda o JWT — sessão fica no
//     localStorage — por isso a rota DividePass chama a função logada.)
//   - GET ?source=&id= com Authorization: Bearer <JWT>: 302 direto,
//     para clientes que conseguem mandar o header.
//
// Limitação honesta: depois do redirect, a barra do navegador mostra o
// domínio final de destino (inevitável quando o destino é externo).
// O que fica escondido é o link exibido/copiado/compartilhado e o
// payload da tela de entregas.
//
// Deploy: função nova e aditiva — publicar ANTES do front que aponta
// para /acesso/...; a remoção do credential_url cru do payload de
// pulse-entrega vem por último (front novo tolera os dois formatos).
// ============================================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const noStore = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, ...noStore, "Content-Type": "application/json" },
  });
}

// Mesmo 404 para inexistente/alheio/sem link: não dá para enumerar.
const naoEncontrado = () => json({ ok: false, erro: "Entrega não encontrada." }, 404);

function env(name: string): string {
  return (Deno.env.get(name) ?? "").trim();
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SOURCES = ["entrega", "membro"];

function destinoValido(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.toString();
  } catch {
    return null;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST" && req.method !== "GET") {
    return json({ ok: false, erro: "Método não permitido." }, 405);
  }
  try {
    const supabase = createClient(
      env("SUPABASE_URL"),
      env("SUPABASE_SERVICE_ROLE_KEY") || env("SERVICE_ROLE_KEY"),
    );

    // JWT válido obrigatório; identidade vem do token, nunca do pedido.
    const authHeader = req.headers.get("authorization") || "";
    if (!authHeader.startsWith("Bearer ")) {
      return json({ ok: false, erro: "Não autenticado." }, 401);
    }
    const jwt = authHeader.replace("Bearer ", "").trim();
    const { data: { user: caller }, error: callerError } = await supabase.auth.getUser(jwt);
    if (callerError || !caller) return json({ ok: false, erro: "Sessão inválida." }, 401);

    const url = new URL(req.url);
    const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    // Open redirect é proibido por desenho: destino nunca vem do pedido.
    if (body?.url || body?.to || body?.next ||
        url.searchParams.has("url") || url.searchParams.has("to") || url.searchParams.has("next")) {
      return json({ ok: false, erro: "Parâmetro de destino não é aceito." }, 400);
    }
    const source = String(body?.source ?? url.searchParams.get("source") ?? "").trim();
    const id = String(body?.id ?? url.searchParams.get("id") ?? "").trim();
    if (!SOURCES.includes(source) || !UUID_RE.test(id)) return naoEncontrado();

    // Admin: critério duplo do projeto (app_metadata.role ou users.role).
    let isAdmin = caller.app_metadata?.role === "admin";
    if (!isAdmin) {
      const { data: profile } = await supabase
        .from("users").select("role").eq("id", caller.id).maybeSingle();
      isAdmin = profile?.role === "admin";
    }

    let donoId: string | null = null;
    let destino: string | null = null;

    if (source === "entrega") {
      const { data, error } = await supabase
        .from("pulse_entregas")
        .select("user_id, credential_url")
        .eq("id", id)
        .maybeSingle();
      if (error) console.error("[delivery-redirect] pulse_entregas:", error.code || "sem código");
      if (!data) return naoEncontrado();
      donoId = data.user_id;
      destino = destinoValido(data.credential_url);
    } else {
      // member_credentials pode ainda não existir (migration pendente):
      // erro vira o mesmo 404 genérico, sem vazar detalhe de schema.
      const { data, error } = await supabase
        .from("member_credentials")
        .select("user_id, credential_type, credential_value, status")
        .eq("id", id)
        .maybeSingle();
      if (error) console.error("[delivery-redirect] member_credentials:", error.code || "sem código");
      if (!data) return naoEncontrado();
      donoId = data.user_id;
      // Dono só resolve link já entregue; admin resolve para suporte.
      if (data.credential_type === "link" && (isAdmin || data.status === "delivered")) {
        destino = destinoValido(data.credential_value);
      }
    }

    if (!destino) return naoEncontrado();
    if (donoId !== caller.id && !isAdmin) return naoEncontrado();

    if (req.method === "GET") {
      return new Response(null, {
        status: 302,
        headers: { ...corsHeaders, ...noStore, Location: destino },
      });
    }
    return json({ ok: true, redirect_url: destino });
  } catch (e) {
    console.error("[delivery-redirect] erro:", (e as Error).message);
    return json({ ok: false, erro: "Não foi possível abrir seu acesso." }, 500);
  }
});
