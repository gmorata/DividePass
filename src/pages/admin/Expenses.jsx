import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Edit2,
  Loader2,
  PauseCircle,
  PlayCircle,
  Plus,
  ReceiptText,
  Search,
  TrendingDown,
  XCircle,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import './Expenses.css';

const CYCLES = [
  { months: 1, label: 'Mensal' },
  { months: 3, label: 'Trimestral' },
  { months: 6, label: 'Semestral' },
  { months: 12, label: 'Anual' },
];

const METHODS = ['Pix', 'Pix Automático', 'Cartão de crédito', 'Boleto', 'Outro'];

function todayInSaoPaulo() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function parseDate(value) {
  if (!value) return null;
  const [year, month, day] = String(value).slice(0, 10).split('-').map(Number);
  return new Date(year, month - 1, day);
}

function toDateKey(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function formatDate(value) {
  const date = parseDate(value);
  return date ? date.toLocaleDateString('pt-BR') : '—';
}

function formatMoney(value) {
  return Number(value || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

function daysUntil(value) {
  const due = parseDate(value);
  const today = parseDate(todayInSaoPaulo());
  if (!due || !today) return null;
  return Math.round((due - today) / 86400000);
}

function dueLabel(expense) {
  if (expense.status !== 'active') return expense.status === 'paused' ? 'Pausada' : 'Cancelada';
  const days = daysUntil(expense.next_due_date);
  if (days < 0) return `Vencida há ${Math.abs(days)} dia${Math.abs(days) === 1 ? '' : 's'}`;
  if (days === 0) return 'Vence hoje';
  if (days === 1) return 'Vence amanhã';
  return `Vence em ${days} dias`;
}

function dueClass(expense) {
  if (expense.status !== 'active') return 'muted';
  const days = daysUntil(expense.next_due_date);
  if (days < 0) return 'overdue';
  if (days <= 3) return 'soon';
  if (days <= 7) return 'warning';
  return 'ok';
}

function cycleLabel(months) {
  return CYCLES.find((cycle) => cycle.months === Number(months))?.label || `${months} meses`;
}

function addCycle(date, months, dueDay) {
  const target = new Date(date.getFullYear(), date.getMonth() + Number(months), 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(Number(dueDay), lastDay));
  return target;
}

const emptyForm = () => ({
  id: null,
  group_id: '',
  name: '',
  amount: '',
  cycle_months: 1,
  due_day: 10,
  next_due_date: todayInSaoPaulo(),
  last_paid_date: '',
  payment_method: 'Pix',
  status: 'active',
  notes: '',
});

function Expenses() {
  const [expenses, setExpenses] = useState([]);
  const [payments, setPayments] = useState([]);
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [setupMissing, setSetupMissing] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('active');
  const [form, setForm] = useState(null);
  const [paying, setPaying] = useState(null);
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const today = parseDate(todayInSaoPaulo());
    return new Date(today.getFullYear(), today.getMonth(), 1);
  });

  const fetchAll = useCallback(async () => {
    const [expensesRes, paymentsRes, groupsRes] = await Promise.all([
      supabase
        .from('subscription_expenses')
        .select('*, group:group_id(id,name), service:service_id(id,name,full_name)')
        .order('next_due_date', { ascending: true }),
      supabase
        .from('subscription_expense_payments')
        .select('*, expense:expense_id(id,name)')
        .order('paid_date', { ascending: false })
        .limit(30),
      supabase
        .from('groups')
        .select('id,name,service_id,status,is_official')
        .order('is_official', { ascending: false })
        .order('name', { ascending: true }),
    ]);

    const missingTable = [expensesRes.error, paymentsRes.error].some((err) =>
      err && (err.code === '42P01' || err.code === 'PGRST205' || /subscription_expenses/.test(err.message || ''))
    );
    return {
      groups: groupsRes.data || [],
      setupMissing: missingTable,
      expenses: missingTable ? [] : (expensesRes.data || []),
      payments: missingTable ? [] : (paymentsRes.data || []),
      error: !missingTable && (expensesRes.error || paymentsRes.error)
        ? (expensesRes.error || paymentsRes.error).message
        : '',
    };
  }, []);

  const applyResult = useCallback((result) => {
    setGroups(result.groups);
    setSetupMissing(result.setupMissing);
    setExpenses(result.expenses);
    setPayments(result.payments);
    setError(result.error);
    setLoading(false);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    applyResult(await fetchAll());
  }, [applyResult, fetchAll]);

  useEffect(() => {
    let cancelled = false;
    fetchAll().then((result) => {
      if (!cancelled) applyResult(result);
    });
    return () => { cancelled = true; };
  }, [applyResult, fetchAll]);

  const activeExpenses = useMemo(
    () => expenses.filter((expense) => expense.status === 'active'),
    [expenses]
  );

  const stats = useMemo(() => {
    const sumWhere = (predicate) => activeExpenses
      .filter(predicate)
      .reduce((sum, expense) => sum + Number(expense.amount || 0), 0);
    return {
      overdue: sumWhere((expense) => daysUntil(expense.next_due_date) < 0),
      next7: sumWhere((expense) => {
        const days = daysUntil(expense.next_due_date);
        return days >= 0 && days <= 7;
      }),
      next30: sumWhere((expense) => {
        const days = daysUntil(expense.next_due_date);
        return days >= 0 && days <= 30;
      }),
      monthly: activeExpenses.reduce(
        (sum, expense) => sum + Number(expense.amount || 0) / Number(expense.cycle_months || 1),
        0
      ),
    };
  }, [activeExpenses]);

  const filtered = useMemo(() => expenses.filter((expense) => {
    const matchesStatus = statusFilter === 'all' || expense.status === statusFilter;
    const term = search.trim().toLowerCase();
    const matchesSearch = !term
      || expense.name.toLowerCase().includes(term)
      || expense.group?.name?.toLowerCase().includes(term)
      || expense.service?.name?.toLowerCase().includes(term);
    return matchesStatus && matchesSearch;
  }), [expenses, search, statusFilter]);

  const calendar = useMemo(() => {
    const year = calendarMonth.getFullYear();
    const month = calendarMonth.getMonth();
    const first = new Date(year, month, 1);
    const last = new Date(year, month + 1, 0);
    const debtsByDay = new Map();

    activeExpenses.forEach((expense) => {
      let occurrence = parseDate(expense.next_due_date);
      let guard = 0;
      while (occurrence && occurrence <= last && guard < 36) {
        if (occurrence >= first) {
          const key = toDateKey(occurrence);
          debtsByDay.set(key, [...(debtsByDay.get(key) || []), expense]);
        }
        occurrence = addCycle(occurrence, expense.cycle_months, expense.due_day);
        guard += 1;
      }
    });

    const cells = [];
    for (let i = 0; i < first.getDay(); i += 1) cells.push(null);
    for (let day = 1; day <= last.getDate(); day += 1) {
      const date = new Date(year, month, day);
      const key = toDateKey(date);
      cells.push({ date, key, debts: debtsByDay.get(key) || [] });
    }
    const monthTotal = [...debtsByDay.values()]
      .flat()
      .reduce((sum, expense) => sum + Number(expense.amount || 0), 0);
    return { cells, monthTotal };
  }, [activeExpenses, calendarMonth]);

  const openNew = () => setForm(emptyForm());

  const openEdit = (expense) => setForm({
    id: expense.id,
    group_id: expense.group_id || '',
    name: expense.name,
    amount: expense.amount,
    cycle_months: expense.cycle_months,
    due_day: expense.due_day,
    next_due_date: expense.next_due_date,
    last_paid_date: expense.last_paid_date || '',
    payment_method: expense.payment_method || 'Pix',
    status: expense.status,
    notes: expense.notes || '',
  });

  const handleGroupChange = (groupId) => {
    const group = groups.find((item) => item.id === groupId);
    setForm((current) => ({
      ...current,
      group_id: groupId,
      name: group && (!current.name || current.id === null) ? group.name : current.name,
    }));
  };

  const saveExpense = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    const group = groups.find((item) => item.id === form.group_id);
    const payload = {
      group_id: form.group_id || null,
      service_id: group?.service_id || null,
      name: form.name.trim(),
      amount: Number(String(form.amount).replace(',', '.')),
      cycle_months: Number(form.cycle_months),
      due_day: Number(form.due_day),
      next_due_date: form.next_due_date,
      last_paid_date: form.last_paid_date || null,
      payment_method: form.payment_method,
      status: form.status,
      notes: form.notes.trim() || null,
      updated_at: new Date().toISOString(),
    };

    const query = form.id
      ? supabase.from('subscription_expenses').update(payload).eq('id', form.id)
      : supabase.from('subscription_expenses').insert(payload);
    const { error: saveError } = await query;
    setSaving(false);
    if (saveError) {
      setError(`Erro ao salvar: ${saveError.message}`);
      return;
    }
    setForm(null);
    await load();
  };

  const toggleStatus = async (expense) => {
    const status = expense.status === 'active' ? 'paused' : 'active';
    const { error: updateError } = await supabase
      .from('subscription_expenses')
      .update({ status, updated_at: new Date().toISOString() })
      .eq('id', expense.id);
    if (updateError) {
      setError(`Erro ao atualizar: ${updateError.message}`);
      return;
    }
    await load();
  };

  const confirmPayment = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    const { error: payError } = await supabase.rpc('mark_subscription_expense_paid', {
      p_expense_id: paying.expense.id,
      p_paid_date: paying.paid_date,
      p_amount: Number(String(paying.amount).replace(',', '.')),
      p_payment_method: paying.payment_method,
      p_notes: paying.notes.trim() || null,
    });
    setSaving(false);
    if (payError) {
      setError(`Erro ao registrar pagamento: ${payError.message}`);
      return;
    }
    setPaying(null);
    await load();
  };

  const monthName = calendarMonth.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });

  return (
    <div className="fade-in expenses-page">
      <div className="admin-header expenses-header">
        <div>
          <h1>Despesas das assinaturas</h1>
          <p>O que a DividePass paga para liberar o acesso dos grupos, com o próximo vencimento de cada conta.</p>
        </div>
        <button className="btn btn-primary" onClick={openNew} disabled={setupMissing}>
          <Plus size={17} /> Nova despesa
        </button>
      </div>

      {setupMissing && (
        <div className="expenses-setup">
          <AlertTriangle size={22} />
          <div>
            <strong>Falta ativar o controle no banco.</strong>
            <p>Execute uma vez o arquivo <code>database/add-subscription-expenses.sql</code> no SQL Editor do Supabase. Ele cria as tabelas, protege o acesso para administradores e já lança o Crunchyroll Grupo 1.</p>
          </div>
        </div>
      )}

      {error && <div className="error-banner">Erro: {error}</div>}

      <div className="expenses-stats">
        <div className="expense-stat danger">
          <AlertTriangle size={21} />
          <div><span>{formatMoney(stats.overdue)}</span><small>Vencido</small></div>
        </div>
        <div className="expense-stat warning">
          <Clock3 size={21} />
          <div><span>{formatMoney(stats.next7)}</span><small>Vence em 7 dias</small></div>
        </div>
        <div className="expense-stat">
          <CalendarDays size={21} />
          <div><span>{formatMoney(stats.next30)}</span><small>Vence em 30 dias</small></div>
        </div>
        <div className="expense-stat">
          <TrendingDown size={21} />
          <div><span>{formatMoney(stats.monthly)}</span><small>Custo mensal equivalente</small></div>
        </div>
      </div>

      <section className="admin-card expenses-calendar-card">
        <div className="expenses-section-header">
          <div>
            <h2>Calendário de dívidas</h2>
            <p>{formatMoney(calendar.monthTotal)} a pagar em {monthName}</p>
          </div>
          <div className="calendar-nav">
            <button onClick={() => setCalendarMonth(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1))} aria-label="Mês anterior">
              <ChevronLeft size={18} />
            </button>
            <strong>{monthName}</strong>
            <button onClick={() => setCalendarMonth(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1))} aria-label="Próximo mês">
              <ChevronRight size={18} />
            </button>
          </div>
        </div>
        <div className="expenses-calendar">
          {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((day) => (
            <div className="calendar-weekday" key={day}>{day}</div>
          ))}
          {calendar.cells.map((cell, index) => cell ? (
            <div
              className={`calendar-day ${cell.key === todayInSaoPaulo() ? 'today' : ''} ${cell.debts.length ? 'has-debt' : ''}`}
              key={cell.key}
            >
              <span className="calendar-day-number">{cell.date.getDate()}</span>
              {cell.debts.map((expense) => (
                <button
                  className={`calendar-debt ${dueClass(expense)}`}
                  key={`${cell.key}-${expense.id}`}
                  onClick={() => openEdit(expense)}
                  title={`${expense.name} — ${formatMoney(expense.amount)}`}
                >
                  <strong>{expense.service?.name || expense.name}</strong>
                  <small>{formatMoney(expense.amount)}</small>
                </button>
              ))}
            </div>
          ) : <div className="calendar-day empty" key={`empty-${index}`} />)}
        </div>
      </section>

      <div className="expenses-toolbar">
        <div className="search-box">
          <Search size={18} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Buscar por serviço ou grupo..."
          />
        </div>
        <div className="filter-box">
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
            <option value="active">Ativas</option>
            <option value="paused">Pausadas</option>
            <option value="cancelled">Canceladas</option>
            <option value="all">Todas</option>
          </select>
        </div>
      </div>

      {loading ? (
        <div className="loading-state"><Loader2 size={32} className="spin" /><p>Carregando despesas...</p></div>
      ) : (
        <section className="admin-card table-responsive">
          <table className="expenses-table">
            <thead>
              <tr>
                <th>Assinatura / grupo</th>
                <th>Valor</th>
                <th>Próximo vencimento</th>
                <th>Último pagamento</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((expense) => (
                <tr key={expense.id}>
                  <td>
                    <strong>{expense.name}</strong>
                    <span className="expense-sub">
                      {expense.service?.full_name || expense.service?.name || 'Sem serviço vinculado'}
                      {' · '}{cycleLabel(expense.cycle_months)}
                      {' · vence dia '}{expense.due_day}
                    </span>
                  </td>
                  <td><strong>{formatMoney(expense.amount)}</strong></td>
                  <td>
                    <span className={`due-badge ${dueClass(expense)}`}>{dueLabel(expense)}</span>
                    <span className="expense-sub">{formatDate(expense.next_due_date)}</span>
                  </td>
                  <td>
                    {expense.last_paid_date ? formatDate(expense.last_paid_date) : 'Ainda não registrado'}
                    <span className="expense-sub">{expense.payment_method}</span>
                  </td>
                  <td>
                    <div className="actions-cell">
                      {expense.status === 'active' && (
                        <button
                          className="btn btn-primary expense-pay-btn"
                          onClick={() => setPaying({
                            expense,
                            paid_date: todayInSaoPaulo(),
                            amount: expense.amount,
                            payment_method: expense.payment_method || 'Pix',
                            notes: '',
                          })}
                        >
                          <CheckCircle2 size={16} /> Paguei
                        </button>
                      )}
                      <button className="action-btn" onClick={() => openEdit(expense)} title="Editar">
                        <Edit2 size={16} />
                      </button>
                      <button
                        className="action-btn"
                        onClick={() => toggleStatus(expense)}
                        title={expense.status === 'active' ? 'Pausar' : 'Reativar'}
                      >
                        {expense.status === 'active' ? <PauseCircle size={16} /> : <PlayCircle size={16} />}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {filtered.length === 0 && (
            <div className="empty-table">
              <ReceiptText size={30} />
              <p>{setupMissing ? 'Ative o controle no banco para começar.' : 'Nenhuma despesa cadastrada aqui ainda.'}</p>
            </div>
          )}
        </section>
      )}

      {payments.length > 0 && (
        <section className="admin-card expenses-history">
          <h2>Pagamentos recentes</h2>
          <div className="history-list">
            {payments.map((payment) => (
              <div className="history-item" key={payment.id}>
                <CheckCircle2 size={18} />
                <div>
                  <strong>{payment.expense?.name || 'Despesa'}</strong>
                  <span>
                    Pago em {formatDate(payment.paid_date)} · {payment.payment_method}
                    {' · próximo vencimento '}{formatDate(payment.next_due_date)}
                  </span>
                </div>
                <strong>{formatMoney(payment.amount)}</strong>
              </div>
            ))}
          </div>
        </section>
      )}

      {form && (
        <div className="modal-overlay">
          <div className="modal-content expenses-modal">
            <div className="modal-header">
              <h3>{form.id ? 'Editar despesa' : 'Nova despesa'}</h3>
              <button className="modal-close" onClick={() => setForm(null)}><XCircle size={20} /></button>
            </div>
            <form onSubmit={saveExpense} className="modal-form">
              <div className="form-row">
                <label>Grupo que usa esta assinatura</label>
                <select value={form.group_id} onChange={(event) => handleGroupChange(event.target.value)}>
                  <option value="">Sem grupo vinculado</option>
                  {groups.map((group) => (
                    <option key={group.id} value={group.id}>
                      {group.is_official ? '★ ' : ''}{group.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-row">
                <label>Nome da despesa</label>
                <input
                  value={form.name}
                  onChange={(event) => setForm({ ...form, name: event.target.value })}
                  placeholder="Ex.: Crunchyroll - Grupo 1"
                  required
                />
              </div>
              <div className="form-row-2">
                <div className="form-row">
                  <label>Valor que pagamos (R$)</label>
                  <input
                    type="number" step="0.01" min="0.01" required
                    value={form.amount}
                    onChange={(event) => setForm({ ...form, amount: event.target.value })}
                  />
                </div>
                <div className="form-row">
                  <label>Ciclo</label>
                  <select
                    value={form.cycle_months}
                    onChange={(event) => setForm({ ...form, cycle_months: event.target.value })}
                  >
                    {CYCLES.map((cycle) => (
                      <option key={cycle.months} value={cycle.months}>{cycle.label}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="form-row-2">
                <div className="form-row">
                  <label>Dia do vencimento</label>
                  <input
                    type="number" min="1" max="31" required
                    value={form.due_day}
                    onChange={(event) => setForm({ ...form, due_day: event.target.value })}
                  />
                </div>
                <div className="form-row">
                  <label>Próxima dívida vence em</label>
                  <input
                    type="date" required
                    value={form.next_due_date}
                    onChange={(event) => setForm({ ...form, next_due_date: event.target.value })}
                  />
                </div>
              </div>
              <div className="form-row-2">
                <div className="form-row">
                  <label>Último pagamento</label>
                  <input
                    type="date"
                    value={form.last_paid_date}
                    onChange={(event) => setForm({ ...form, last_paid_date: event.target.value })}
                  />
                </div>
                <div className="form-row">
                  <label>Forma de pagamento</label>
                  <select
                    value={form.payment_method}
                    onChange={(event) => setForm({ ...form, payment_method: event.target.value })}
                  >
                    {METHODS.map((method) => <option key={method}>{method}</option>)}
                  </select>
                </div>
              </div>
              <div className="form-row">
                <label>Situação</label>
                <select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}>
                  <option value="active">Ativa</option>
                  <option value="paused">Pausada</option>
                  <option value="cancelled">Cancelada</option>
                </select>
              </div>
              <div className="form-row">
                <label>Observação</label>
                <textarea
                  rows="2"
                  value={form.notes}
                  onChange={(event) => setForm({ ...form, notes: event.target.value })}
                  placeholder="Opcional"
                />
              </div>
              <div className="modal-actions">
                <button type="button" className="btn btn-outline" onClick={() => setForm(null)}>Cancelar</button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? <Loader2 size={16} className="spin" /> : 'Salvar despesa'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {paying && (
        <div className="modal-overlay">
          <div className="modal-content expenses-modal">
            <div className="modal-header">
              <h3>Registrar pagamento</h3>
              <button className="modal-close" onClick={() => setPaying(null)}><XCircle size={20} /></button>
            </div>
            <form onSubmit={confirmPayment} className="modal-form">
              <p className="pay-summary">
                <strong>{paying.expense.name}</strong><br />
                Vencimento de {formatDate(paying.expense.next_due_date)}. Ao confirmar,
                a próxima dívida avança um ciclo ({cycleLabel(paying.expense.cycle_months).toLowerCase()}).
              </p>
              <div className="form-row-2">
                <div className="form-row">
                  <label>Data do pagamento</label>
                  <input
                    type="date" required
                    value={paying.paid_date}
                    onChange={(event) => setPaying({ ...paying, paid_date: event.target.value })}
                  />
                </div>
                <div className="form-row">
                  <label>Valor pago (R$)</label>
                  <input
                    type="number" step="0.01" min="0.01" required
                    value={paying.amount}
                    onChange={(event) => setPaying({ ...paying, amount: event.target.value })}
                  />
                </div>
              </div>
              <div className="form-row">
                <label>Forma de pagamento</label>
                <select
                  value={paying.payment_method}
                  onChange={(event) => setPaying({ ...paying, payment_method: event.target.value })}
                >
                  {METHODS.map((method) => <option key={method}>{method}</option>)}
                </select>
              </div>
              <div className="form-row">
                <label>Observação</label>
                <input
                  value={paying.notes}
                  onChange={(event) => setPaying({ ...paying, notes: event.target.value })}
                  placeholder="Opcional"
                />
              </div>
              <div className="modal-actions">
                <button type="button" className="btn btn-outline" onClick={() => setPaying(null)}>Cancelar</button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? <Loader2 size={16} className="spin" /> : 'Confirmar pagamento'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default Expenses;
