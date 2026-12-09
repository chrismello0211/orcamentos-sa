// Peças de interface reutilizadas em todo o app.
import { useEffect, useRef, useState, useCallback } from 'preact/hooks';
import { createStore, useStore } from '../data/store.js';
import { parseNumber, moneyInput, num, normalize, initials } from '../lib/format.js';
import { supplierCity, cityTag } from '../lib/places.js';
import { X, Check } from 'lucide';

/* ---------- Ícones (dados do Lucide, renderizados aqui) ---------- */
export function Icon({ i, size = 18, stroke = 1.75, class: cls = '', title }) {
  return (
    <svg
      class={`icon ${cls}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width={stroke}
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden={title ? undefined : 'true'}
      role={title ? 'img' : undefined}
    >
      {title && <title>{title}</title>}
      {i.map(([tag, attrs], k) => {
        const T = tag;
        return <T key={k} {...attrs} />;
      })}
    </svg>
  );
}

/* ---------- Hooks utilitários ---------- */
export function useMedia(query) {
  const get = () => (typeof matchMedia !== 'undefined' ? matchMedia(query).matches : false);
  const [match, setMatch] = useState(get);
  useEffect(() => {
    const m = matchMedia(query);
    const on = () => setMatch(m.matches);
    m.addEventListener('change', on);
    on();
    return () => m.removeEventListener('change', on);
  }, [query]);
  return match;
}

export function useNow(ms = 30000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/** Fecha com Esc. */
export function useEscape(active, onEscape) {
  const ref = useRef(onEscape);
  ref.current = onEscape;
  useEffect(() => {
    if (!active) return undefined;
    const on = (e) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault();
        ref.current();
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [active]);
}

/** Trava a rolagem da página enquanto um painel está aberto. */
export function useScrollLock(active) {
  useEffect(() => {
    if (!active) return undefined;
    const html = document.documentElement;
    const count = Number(html.dataset.lock || 0) + 1;
    html.dataset.lock = String(count);
    html.classList.add('is-locked');
    return () => {
      const c = Number(html.dataset.lock || 1) - 1;
      html.dataset.lock = String(c);
      if (c <= 0) html.classList.remove('is-locked');
    };
  }, [active]);
}

/* ---------- Avisos rápidos (toasts) ---------- */
const toastStore = createStore({ list: [] });
let toastSeq = 0;

export function toast(message, opts = {}) {
  const id = ++toastSeq;
  const item = { id, message, tone: opts.tone || 'neutral', action: opts.action || null };
  toastStore.set((s) => ({ list: [...s.list.slice(-2), item] }));
  const ttl = opts.duration ?? (opts.action ? 6500 : 3800);
  setTimeout(() => dismissToast(id), ttl);
  return id;
}

export function dismissToast(id) {
  toastStore.set((s) => ({ list: s.list.filter((t) => t.id !== id) }));
}

export function Toasts() {
  const list = useStore(toastStore, (s) => s.list);
  return (
    <div class="toasts" role="status" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} class={`toast toast--${t.tone}`}>
          <span class="toast__msg">{t.message}</span>
          {t.action && (
            <button
              class="toast__action"
              onClick={() => {
                t.action.fn();
                dismissToast(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
          <button class="toast__close" aria-label="Fechar aviso" onClick={() => dismissToast(t.id)}>
            <Icon i={X} size={16} />
          </button>
        </div>
      ))}
    </div>
  );
}

/* ---------- Painel lateral ---------- */
export function Drawer({ open, onClose, labelledBy, children, class: cls = '' }) {
  useEscape(open, onClose);
  useScrollLock(open);
  const panel = useRef(null);
  useEffect(() => {
    if (open && panel.current && !panel.current.contains(document.activeElement)) {
      const el = panel.current.querySelector('[data-autofocus]') || panel.current;
      el.focus({ preventScroll: true });
    }
  }, [open]);
  if (!open) return null;
  return (
    <div class="drawer-layer">
      <div class="drawer-backdrop" onClick={onClose} />
      <aside ref={panel} class={`drawer ${cls}`} role="dialog" aria-modal="true" aria-labelledby={labelledBy} tabIndex={-1}>
        {children}
      </aside>
    </div>
  );
}

/* ---------- Janela (diálogo) ---------- */
export function Dialog({ open, onClose, title, children, actions, size = 'md', dismissable = true }) {
  useEscape(open && dismissable, onClose);
  useScrollLock(open);
  const box = useRef(null);
  useEffect(() => {
    if (open && box.current) {
      const el = box.current.querySelector('[data-autofocus]') || box.current.querySelector('input,textarea,button');
      el?.focus({ preventScroll: true });
    }
  }, [open]);
  if (!open) return null;
  return (
    <div class="dialog-layer">
      <div class="dialog-backdrop" onClick={dismissable ? onClose : undefined} />
      <div ref={box} class={`dialog dialog--${size}`} role="dialog" aria-modal="true" aria-label={title}>
        <div class="dialog__head">
          <h2 class="dialog__title">{title}</h2>
          {dismissable && (
            <button class="icon-btn" aria-label="Fechar" onClick={onClose}>
              <Icon i={X} />
            </button>
          )}
        </div>
        <div class="dialog__body">{children}</div>
        {actions && <div class="dialog__actions">{actions}</div>}
      </div>
    </div>
  );
}

/* ---------- Confirmação ---------- */
const confirmStore = createStore({ req: null });

/**
 * Pergunta antes de agir. Resolve true (confirmar) ou false (cancelar/fechar); com `alt`,
 * aparece um terceiro botão, que resolve 'alt'.
 */
export function confirmAction(opts) {
  return new Promise((resolve) => confirmStore.set({ req: { ...opts, resolve } }));
}

export function ConfirmHost() {
  const req = useStore(confirmStore, (s) => s.req);
  const close = (v) => {
    req?.resolve(v);
    confirmStore.set({ req: null });
  };
  return (
    <Dialog
      open={!!req}
      onClose={() => close(false)}
      title={req?.title || ''}
      size="sm"
      actions={
        <>
          <button class="btn" onClick={() => close(false)}>
            {req?.cancel || 'Cancelar'}
          </button>
          {req?.alt && (
            <button class="btn" onClick={() => close('alt')}>
              {req.alt}
            </button>
          )}
          <button class={`btn ${req?.danger ? 'btn--danger' : 'btn--primary'}`} data-autofocus onClick={() => close(true)}>
            {req?.confirm || 'Confirmar'}
          </button>
        </>
      }
    >
      <p class="dialog__text">{req?.message}</p>
    </Dialog>
  );
}

/* ---------- Campos ---------- */

/** Campo de texto que salva ao sair (ou Enter, quando de uma linha). */
export function TextField({ value, onSave, multiline = false, placeholder, maxLength, class: cls = '', id, required, ...rest }) {
  const [draft, setDraft] = useState(value ?? '');
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setDraft(value ?? '');
  }, [value]);
  const commit = () => {
    const v = draft.trim();
    if (required && !v) {
      setDraft(value ?? '');
      return;
    }
    if (v !== (value ?? '').trim()) onSave(v);
  };
  const props = {
    id,
    class: `input ${cls}`,
    value: draft,
    placeholder,
    maxLength,
    onFocus: () => {
      focused.current = true;
    },
    onInput: (e) => setDraft(e.currentTarget.value),
    onBlur: () => {
      focused.current = false;
      commit();
    },
    onKeyDown: (e) => {
      if (e.key === 'Enter' && !multiline) e.currentTarget.blur();
      if (e.key === 'Escape') {
        setDraft(value ?? '');
        e.stopPropagation();
        e.currentTarget.blur();
      }
    },
    ...rest,
  };
  if (multiline) return <textarea rows={2} {...props} onInput={(e) => { setDraft(e.currentTarget.value); autoGrow(e.currentTarget); }} ref={(el) => el && autoGrow(el)} />;
  return <input type="text" {...props} />;
}

export function autoGrow(el) {
  el.style.height = 'auto';
  el.style.height = `${Math.min(el.scrollHeight + 2, 320)}px`;
}

/** Campo numérico (aceita vírgula). Salva ao sair. */
export function NumberField({ value, onSave, money = false, placeholder, prefix, suffix, class: cls = '', id, min = 0, allowEmpty = true, ...rest }) {
  const fmt = (v) => (v == null || !Number.isFinite(v) ? '' : money ? moneyInput(v) : num(v));
  const [draft, setDraft] = useState(fmt(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setDraft(fmt(value));
  }, [value]);
  const commit = () => {
    const n = parseNumber(draft);
    if (n == null) {
      if (allowEmpty) {
        if (value != null) onSave(null);
        setDraft('');
      } else setDraft(fmt(value));
      return;
    }
    const v = Math.max(min, n);
    if (v !== value) onSave(v);
    setDraft(fmt(v));
  };
  return (
    <div class={`affix ${cls}`}>
      {prefix && <span class="affix__pre">{prefix}</span>}
      <input
        id={id}
        class="input affix__input"
        inputMode="decimal"
        autoComplete="off"
        value={draft}
        placeholder={placeholder}
        onFocus={(e) => {
          focused.current = true;
          e.currentTarget.select();
        }}
        onInput={(e) => setDraft(e.currentTarget.value)}
        onBlur={() => {
          focused.current = false;
          commit();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            setDraft(fmt(value));
            e.stopPropagation();
            e.currentTarget.blur();
          }
        }}
        {...rest}
      />
      {suffix && <span class="affix__post">{suffix}</span>}
    </div>
  );
}

/** Botões lado a lado para escolher uma opção. */
export function Segmented({ value, options, onChange, label, size = 'md' }) {
  return (
    <div class={`segmented segmented--${size}`} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          type="button"
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          class={`segmented__opt ${value === o.value ? 'is-on' : ''}`}
          onClick={() => onChange(o.value)}
        >
          {o.icon && <Icon i={o.icon} size={16} />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Campo de loja com sugestões das lojas já cadastradas. */
export function SupplierField({ suppliers, value, onInput, onPick, inputRef, id, placeholder = 'Nome da loja ou fornecedor', autoFocus }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const q = normalize(value);
  const list = Object.values(suppliers)
    .filter((s) => !q || normalize(s.name).includes(q) || normalize(supplierCity(s)).startsWith(q))
    .sort((a, b) => {
      const sa = normalize(a.name).startsWith(q) ? 0 : 1;
      const sb = normalize(b.name).startsWith(q) ? 0 : 1;
      return sa - sb || a.name.localeCompare(b.name, 'pt-BR');
    })
    .slice(0, 6);
  const exact = Object.values(suppliers).find((s) => normalize(s.name) === q);
  const show = open && list.length > 0 && !(list.length === 1 && exact);
  const pick = (s) => {
    onPick(s);
    setOpen(false);
  };
  return (
    <div class="combo">
      <input
        ref={inputRef}
        id={id}
        class="input"
        value={value}
        placeholder={placeholder}
        autoComplete="off"
        autoFocus={autoFocus}
        role="combobox"
        aria-expanded={show}
        aria-autocomplete="list"
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onInput={(e) => {
          onInput(e.currentTarget.value);
          setOpen(true);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (!show) return;
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, list.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === 'Enter' && list[active] && normalize(list[active].name) !== q) {
            e.preventDefault();
            pick(list[active]);
          } else if (e.key === 'Escape') {
            e.stopPropagation();
            setOpen(false);
          }
        }}
      />
      {show && (
        <ul class="combo__list" role="listbox">
          {list.map((s, i) => (
            <li key={s.id}>
              <button
                type="button"
                role="option"
                aria-selected={i === active}
                class={`combo__opt ${i === active ? 'is-active' : ''}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(s)}
              >
                {s.name}
                {cityTag(s) && <span class="combo__city">{cityTag(s)}</span>}
                {exact && exact.id === s.id && <Icon i={Check} size={16} />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ---------- Avatares ---------- */
const AVATAR_COLORS = ['#2B45C8', '#0F7B6C', '#B4540A', '#A2337A', '#5B3FC4', '#1D6FA5', '#7A6A0E', '#B33A3A'];

export function colorFor(name) {
  const s = normalize(name);
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

export function Avatar({ name, size = 28, ring = false, title }) {
  return (
    <span
      class={`avatar ${ring ? 'avatar--ring' : ''}`}
      style={{ '--av': colorFor(name), width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.4)}px` }}
      title={title || name}
      aria-label={title || name}
    >
      {initials(name)}
    </span>
  );
}

/* ---------- Menu suspenso ---------- */
export function Menu({ label, icon, items, align = 'end', buttonClass = 'icon-btn' }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const on = (e) => {
      if (!root.current?.contains(e.target)) setOpen(false);
    };
    const key = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', on);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', on);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  const run = useCallback((fn) => {
    setOpen(false);
    fn();
  }, []);
  return (
    <div class="menu" ref={root}>
      <button class={buttonClass} aria-haspopup="menu" aria-expanded={open} aria-label={label} title={label} onClick={() => setOpen((o) => !o)}>
        {icon ? <Icon i={icon} /> : label}
      </button>
      {open && (
        <div class={`menu__pop menu__pop--${align}`} role="menu">
          {items.filter(Boolean).map((it, k) =>
            it === '-' ? (
              <hr key={k} class="menu__sep" />
            ) : (
              <button key={k} role="menuitem" class={`menu__item ${it.danger ? 'is-danger' : ''}`} onClick={() => run(it.onClick)}>
                {it.icon && <Icon i={it.icon} size={17} />}
                <span>{it.label}</span>
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}

/** Rótulo + controle, com dica opcional. */
export function Field({ label, hint, children, htmlFor, class: cls = '' }) {
  return (
    <div class={`field ${cls}`}>
      <label class="field__label" for={htmlFor}>
        {label}
      </label>
      {children}
      {hint && <p class="field__hint">{hint}</p>}
    </div>
  );
}
