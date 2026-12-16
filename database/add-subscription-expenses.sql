-- Controle de despesas das assinaturas que a DividePass paga
-- (contas oficiais usadas para liberar acesso aos membros dos grupos).
-- Execute uma vez no SQL Editor do Supabase. É idempotente.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS public.subscription_expenses (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id       UUID REFERENCES public.groups(id) ON DELETE SET NULL,
    service_id     UUID REFERENCES public.streaming_services(id) ON DELETE SET NULL,
    name           TEXT NOT NULL,
    amount         NUMERIC(10,2) NOT NULL CHECK (amount > 0),
    cycle_months   INTEGER NOT NULL DEFAULT 1 CHECK (cycle_months BETWEEN 1 AND 24),
    due_day        INTEGER NOT NULL CHECK (due_day BETWEEN 1 AND 31),
    next_due_date  DATE NOT NULL,
    last_paid_date DATE,
    payment_method TEXT NOT NULL DEFAULT 'Pix',
    status         TEXT NOT NULL DEFAULT 'active'
                   CHECK (status IN ('active', 'paused', 'cancelled')),
    notes          TEXT,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.subscription_expense_payments (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    expense_id    UUID NOT NULL REFERENCES public.subscription_expenses(id) ON DELETE CASCADE,
    amount        NUMERIC(10,2) NOT NULL CHECK (amount > 0),
    paid_date     DATE NOT NULL,
    due_date      DATE NOT NULL,
    next_due_date DATE NOT NULL,
    payment_method TEXT NOT NULL DEFAULT 'Pix',
    notes         TEXT,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_subscription_expenses_next_due
    ON public.subscription_expenses (status, next_due_date);
CREATE INDEX IF NOT EXISTS idx_subscription_expenses_group
    ON public.subscription_expenses (group_id);
CREATE INDEX IF NOT EXISTS idx_subscription_expense_payments_expense
    ON public.subscription_expense_payments (expense_id, paid_date DESC);

-- Admin pelo app_metadata do JWT OU pelo papel na tabela users
-- (o painel decide admin por users.role, então os dois caminhos valem).
CREATE OR REPLACE FUNCTION public.is_dividepass_admin()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT COALESCE(auth.jwt() -> 'app_metadata' ->> 'role', 'user') = 'admin'
        OR EXISTS (
            SELECT 1 FROM public.users
            WHERE id = auth.uid() AND role = 'admin'
        );
$$;

ALTER TABLE public.subscription_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_expense_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins gerenciam despesas de assinaturas" ON public.subscription_expenses;
CREATE POLICY "Admins gerenciam despesas de assinaturas"
    ON public.subscription_expenses
    FOR ALL
    USING (public.is_dividepass_admin())
    WITH CHECK (public.is_dividepass_admin());

DROP POLICY IF EXISTS "Admins gerenciam pagamentos de despesas" ON public.subscription_expense_payments;
CREATE POLICY "Admins gerenciam pagamentos de despesas"
    ON public.subscription_expense_payments
    FOR ALL
    USING (public.is_dividepass_admin())
    WITH CHECK (public.is_dividepass_admin());

-- Marca uma despesa como paga: grava o histórico e avança o próximo
-- vencimento pelo ciclo, mantendo o dia de vencimento (com ajuste
-- para meses mais curtos, ex.: dia 31 em fevereiro vira último dia).
CREATE OR REPLACE FUNCTION public.mark_subscription_expense_paid(
    p_expense_id UUID,
    p_paid_date DATE DEFAULT CURRENT_DATE,
    p_amount NUMERIC DEFAULT NULL,
    p_payment_method TEXT DEFAULT NULL,
    p_notes TEXT DEFAULT NULL
)
RETURNS public.subscription_expenses
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_expense public.subscription_expenses;
    v_target_month DATE;
    v_last_day INTEGER;
    v_next_due DATE;
BEGIN
    IF NOT public.is_dividepass_admin() THEN
        RAISE EXCEPTION 'Apenas administradores podem registrar pagamentos.';
    END IF;

    SELECT * INTO v_expense
    FROM public.subscription_expenses
    WHERE id = p_expense_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Despesa não encontrada.';
    END IF;

    v_target_month := (date_trunc('month', v_expense.next_due_date)
        + make_interval(months => v_expense.cycle_months))::date;
    v_last_day := EXTRACT(DAY FROM (v_target_month + INTERVAL '1 month' - INTERVAL '1 day'))::integer;
    v_next_due := v_target_month + (LEAST(v_expense.due_day, v_last_day) - 1);

    INSERT INTO public.subscription_expense_payments (
        expense_id, amount, paid_date, due_date, next_due_date, payment_method, notes
    ) VALUES (
        v_expense.id,
        COALESCE(p_amount, v_expense.amount),
        COALESCE(p_paid_date, CURRENT_DATE),
        v_expense.next_due_date,
        v_next_due,
        COALESCE(NULLIF(p_payment_method, ''), v_expense.payment_method),
        p_notes
    );

    UPDATE public.subscription_expenses
    SET last_paid_date = COALESCE(p_paid_date, CURRENT_DATE),
        next_due_date = v_next_due,
        payment_method = COALESCE(NULLIF(p_payment_method, ''), payment_method),
        updated_at = NOW()
    WHERE id = v_expense.id
    RETURNING * INTO v_expense;

    RETURN v_expense;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_subscription_expense_paid(UUID, DATE, NUMERIC, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mark_subscription_expense_paid(UUID, DATE, NUMERIC, TEXT, TEXT) TO authenticated;

-- Primeiro lançamento confirmado por Gabriel em 15/12/2026:
-- Crunchyroll Grupo 1, R$ 19,90 no Pix Automático, vence todo dia 18.
-- Pago em 15/12/2026 para o ciclo de 18/12/2026; próxima dívida: 18/01/2027.
DO $$
DECLARE
    v_group_id UUID;
    v_service_id UUID;
    v_expense_id UUID;
BEGIN
    SELECT id, service_id INTO v_group_id, v_service_id
    FROM public.groups
    WHERE name = 'Crunchyroll - Grupo 1'
    LIMIT 1;

    IF v_group_id IS NULL THEN
        RAISE NOTICE 'Grupo Crunchyroll - Grupo 1 não encontrado; lançamento inicial não criado.';
        RETURN;
    END IF;

    SELECT id INTO v_expense_id
    FROM public.subscription_expenses
    WHERE group_id = v_group_id AND status = 'active'
    LIMIT 1;

    IF v_expense_id IS NULL THEN
        INSERT INTO public.subscription_expenses (
            group_id, service_id, name, amount, cycle_months, due_day,
            next_due_date, last_paid_date, payment_method, status, notes
        ) VALUES (
            v_group_id, v_service_id, 'Crunchyroll - Grupo 1', 19.90, 1, 18,
            DATE '2027-01-18', DATE '2026-12-15', 'Pix Automático', 'active',
            'Assinatura oficial paga pela DividePass para liberar o acesso do grupo.'
        )
        RETURNING id INTO v_expense_id;

        INSERT INTO public.subscription_expense_payments (
            expense_id, amount, paid_date, due_date, next_due_date, payment_method, notes
        ) VALUES (
            v_expense_id, 19.90, DATE '2026-12-15', DATE '2026-12-18',
            DATE '2027-01-18', 'Pix Automático',
            'Pagamento confirmado por Gabriel em 15/12/2026.'
        );
    END IF;
END;
$$;
