import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Search, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import './UserSearchAutocomplete.css';

/*
 * Busca de usuário cadastrado com autocomplete (admin).
 *
 * Conforme digita (a partir de 2 caracteres, debounce curto), sugere
 * contas por nome, apelido/username e e-mail — parcial, sem diferenciar
 * maiúsculas nem acentos. A lista de usuários é carregada uma vez
 * (cache de módulo) e filtrada no cliente com normalização de acentos,
 * porque o ilike do banco não ignora acento ("sandra" não acha "Sândra"
 * e vice-versa). E-mail aparece mascarado, o suficiente para o admin
 * identificar a conta junto do nome/apelido.
 */

let usersCache = null;
let usersPromise = null;

function loadUsers() {
  if (usersCache) return Promise.resolve(usersCache);
  if (!usersPromise) {
    usersPromise = supabase
      .from('users')
      .select('id, name, nickname, email, avatar_url')
      .order('name')
      .limit(1000)
      .then(({ data, error }) => {
        if (error) throw error;
        usersCache = data || [];
        return usersCache;
      })
      .catch((err) => {
        usersPromise = null;
        throw err;
      });
  }
  return usersPromise;
}

export function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

export function maskEmail(email) {
  const [local, domain] = String(email || '').split('@');
  if (!domain) return email || '';
  const visible = local.slice(0, 2);
  return `${visible}${'*'.repeat(Math.max(2, Math.min(6, local.length - 2)))}@${domain}`;
}

function Highlight({ text, term }) {
  const raw = String(text || '');
  const idx = normalizeText(raw).indexOf(normalizeText(term));
  if (idx < 0 || !term) return <>{raw}</>;
  return (
    <>
      {raw.slice(0, idx)}
      <mark>{raw.slice(idx, idx + term.length)}</mark>
      {raw.slice(idx + term.length)}
    </>
  );
}

export default function UserSearchAutocomplete({
  onSelect,
  selected = null,
  onClear = null,
  placeholder = 'Buscar por nome, apelido ou e-mail',
  disabledIds = [],
  disabledLabel = 'Já é membro',
  id = 'user-search',
}) {
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [users, setUsers] = useState(usersCache);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const rootRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), 200);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (debounced.length < 2 || users) return undefined;
    let cancelled = false;
    setLoading(true);
    loadUsers()
      .then((list) => { if (!cancelled) { setUsers(list); setError(''); } })
      .catch(() => { if (!cancelled) setError('Não consegui buscar agora. Tente de novo em instantes.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [debounced, users]);

  useEffect(() => {
    const onDocClick = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const results = useMemo(() => {
    const term = normalizeText(debounced);
    if (term.length < 2 || !users) return [];
    const scored = [];
    for (const u of users) {
      const fields = [u.name, u.nickname, u.email].map(normalizeText);
      const hit = fields.findIndex((f) => f.includes(term));
      if (hit < 0) continue;
      const starts = fields.some((f) => f.startsWith(term)) ? 0 : 1;
      scored.push({ u, score: starts * 10 + hit });
    }
    return scored.sort((a, b) => a.score - b.score).slice(0, 8).map((x) => x.u);
  }, [debounced, users]);

  useEffect(() => { setHighlight(0); }, [results.length, debounced]);

  const pick = (u) => {
    if (disabledIds.includes(u.id)) return;
    onSelect(u);
    setQuery('');
    setDebounced('');
    setOpen(false);
  };

  const onKeyDown = (e) => {
    if (!open || results.length === 0) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setHighlight((h) => Math.min(h + 1, results.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHighlight((h) => Math.max(h - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(results[highlight]); }
    else if (e.key === 'Escape') setOpen(false);
  };

  if (selected) {
    return (
      <div className="usa-chip" role="status">
        {selected.avatar_url
          ? <img src={selected.avatar_url} alt="" className="usa-avatar" />
          : <span className="usa-avatar usa-avatar-fallback">{(selected.nickname || selected.name || selected.email || '?').charAt(0).toUpperCase()}</span>}
        <span className="usa-chip-main">
          <strong>{selected.name || selected.nickname || 'Sem nome'}</strong>
          <small>{[selected.nickname ? `@${selected.nickname}` : null, maskEmail(selected.email)].filter(Boolean).join(' · ')}</small>
        </span>
        {onClear && (
          <button type="button" className="usa-chip-clear" onClick={onClear} aria-label="Remover pessoa escolhida">
            <X size={16} />
          </button>
        )}
      </div>
    );
  }

  const showList = open && debounced.length >= 2;
  return (
    <div className="usa-root" ref={rootRef}>
      <div className="usa-input-wrap">
        <Search size={18} aria-hidden="true" />
        <input
          id={id}
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          autoComplete="off"
          role="combobox"
          aria-expanded={showList}
          aria-controls={`${id}-listbox`}
          aria-autocomplete="list"
        />
        {loading && <Loader2 size={16} className="usa-spin" />}
        {!loading && query && (
          <button
            type="button"
            className="usa-clear"
            aria-label="Limpar busca"
            onClick={() => { setQuery(''); setDebounced(''); inputRef.current?.focus(); }}
          >
            <X size={16} />
          </button>
        )}
      </div>

      {showList && (
        <div className="usa-list" id={`${id}-listbox`} role="listbox">
          {loading && <p className="usa-feedback">Buscando contas…</p>}
          {!loading && error && <p className="usa-feedback is-error">{error}</p>}
          {!loading && !error && results.length === 0 && (
            <p className="usa-feedback">
              Nenhum usuário encontrado para “{debounced}”. Confira a escrita ou peça para a pessoa se cadastrar primeiro.
            </p>
          )}
          {!loading && !error && results.map((u, i) => {
            const disabled = disabledIds.includes(u.id);
            return (
              <button
                key={u.id}
                type="button"
                role="option"
                aria-selected={i === highlight}
                className={`usa-option ${i === highlight ? 'is-highlight' : ''}`}
                disabled={disabled}
                onMouseEnter={() => setHighlight(i)}
                onClick={() => pick(u)}
              >
                {u.avatar_url
                  ? <img src={u.avatar_url} alt="" className="usa-avatar" />
                  : <span className="usa-avatar usa-avatar-fallback">{(u.nickname || u.name || u.email || '?').charAt(0).toUpperCase()}</span>}
                <span className="usa-option-main">
                  <strong><Highlight text={u.name || u.nickname || 'Sem nome'} term={debounced} /></strong>
                  <small>
                    {u.nickname && <>@<Highlight text={u.nickname} term={debounced} /> · </>}
                    <Highlight text={maskEmail(u.email)} term={debounced} />
                  </small>
                </span>
                <span className="usa-option-action">{disabled ? disabledLabel : 'Selecionar'}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
