import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SERVICE_ROLE_KEY") ?? "",
    );
    // Dois chamadores: admin logado (botão) ou trigger interno (segredo próprio).
    // Nunca envia resposta ao cliente: só gera/salva rascunho para a equipe aprovar.
    const internalSecret = Deno.env.get("TICKET_AI_SECRET") ?? "";
    const isInternal = internalSecret.length > 0 &&
      req.headers.get("x-ticket-ai-secret") === internalSecret;
    if (!isInternal) {
      const authHeader = req.headers.get("authorization") || "";
      if (!authHeader.startsWith("Bearer ")) return json({ error: "Token não fornecido" }, 401);
      const jwt = authHeader.replace("Bearer ", "").trim();
      const { data: { user: caller }, error: callerError } = await supabase.auth.getUser(jwt);
      if (callerError || !caller) return json({ error: "Token inválido" }, 401);
      const { data: profile } = await supabase.from("users").select("role").eq("id", caller.id).maybeSingle();
      const isAdmin = caller.app_metadata?.role === "admin" || profile?.role === "admin";
      if (!isAdmin) return json({ error: "Apenas administradores" }, 403);
    }

    const { ticket_id, save_draft } = await req.json().catch(() => ({}));
    if (!ticket_id) return json({ error: "ticket_id é obrigatório" }, 400);

    const { data: ticket } = await supabase.from("support_tickets")
      .select("id, user_id, subject, category, status").eq("id", ticket_id).maybeSingle();
    if (!ticket) return json({ error: "Ticket não encontrado" }, 404);
    const { data: messages } = await supabase.from("support_messages")
      .select("message, is_admin, created_at").eq("ticket_id", ticket_id)
      .order("created_at").limit(30);
    const { data: subs } = await supabase.from("user_subscriptions")
      .select("status, amount, next_billing_date, service:service_id(name), group:group_id(name, is_official, status, credential_mode, tags)")
      .eq("user_id", ticket.user_id).limit(10);
    const { data: customer } = await supabase.from("users")
      .select("name").eq("id", ticket.user_id).maybeSingle();

    const groqKey = Deno.env.get("GROQ_API_KEY") ?? "";
    if (!groqKey) return json({ error: "IA não configurada no servidor" }, 503);

    const conversa = (messages || [])
      .map((m) => `${m.is_admin ? "Suporte" : "Cliente"}: ${m.message}`)
      .join("\n");
    const assinaturas = (subs || []).map((s: any) =>
      `- ${s.service?.name || "serviço"} / grupo ${s.group?.name || "?"} (${(s.group?.credential_mode === "individual" || (Array.isArray(s.group?.tags) && s.group.tags.some((x:any)=>String(x||"").trim().toLowerCase()==="via parceiro"))) ? "Via Parceiro: credencial solicitada sob demanda, entrega em até 48h úteis, compra definitiva sem reembolso/garantia" : s.group?.is_official ? "grupo compartilhado oficial" : "grupo compartilhado, dono libera o acesso"}), status ${s.status}, próxima cobrança ${s.next_billing_date || "?"}`
    ).join("\n") || "nenhuma assinatura encontrada";

    const prompt = `Você é o suporte da DividePass, plataforma brasileira de compartilhamento de assinaturas digitais em grupos.
Escreva UMA pré-resposta pronta para o administrador revisar e enviar ao cliente.
Regras: português brasileiro, cordial e direto, no máximo 120 palavras (se o cliente fez várias perguntas, responda todas em tópicos, até 350 palavras), sem inventar prazos/valores/modelos/compatibilidade que não estejam no contexto — se não souber, diga com transparência que não está confirmado e ofereça verificar, nunca peça senha ou dados de cartão, nunca prometa reembolso sem análise. Se for Via Parceiro e a dúvida for credencial não recebida, explique com carinho que a credencial é solicitada sob demanda após o pagamento, a entrega leva até 48 horas úteis (não é imediata; fins de semana/feriados não contam), aparece em Minhas Entregas e avisamos quando estiver pronta — sem prometer prazo menor. Se pedir reembolso/estorno ou garantia em QUALQUER plataforma/grupo (compartilhado, oficial ou Via Parceiro), explique com educação que não há garantia nem reembolso/estorno após o pagamento, conforme avisado antes da compra; nunca prometa exceção nem alternativa garantida. O compromisso é suporte e diálogo: escutar, explicar e ajudar a enxergar a melhor opção. Nunca nomeie o fornecedor/parceiro. Grupo compartilhado: dono libera o acesso / credencial em Minhas Credenciais. Termine oferecendo ajuda.
Cliente: ${customer?.name || "cliente"}
Assunto: ${ticket.subject} (categoria ${ticket.category})
Assinaturas do cliente:\n${assinaturas}
Conversa:\n${conversa}
Responda só com o texto da mensagem, sem aspas e sem explicação.`;

    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${groqKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "llama-3.3-70b-versatile",
        messages: [{ role: "user", content: prompt }],
        temperature: 0.4,
        max_tokens: 400,
      }),
    });
    if (!res.ok) return json({ error: "Falha ao gerar pré-resposta" }, 502);
    const data = await res.json();
    const suggestion = data?.choices?.[0]?.message?.content?.trim();
    if (!suggestion) return json({ error: "Pré-resposta vazia" }, 502);
    if (save_draft) {
      await supabase.from("support_ticket_ai_drafts").upsert({
        ticket_id, draft: suggestion, status: "ready", updated_at: new Date().toISOString(),
      });
    }
    return json({ suggestion });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
