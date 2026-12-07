import { useEffect, useRef, useState } from 'preact/hooks';

/** Estado global mínimo com assinatura. */
export function createStore(initial) {
  let state = initial;
  const subs = new Set();
  return {
    get: () => state,
    set(patch) {
      const next = typeof patch === 'function' ? patch(state) : patch;
      if (!next || next === state) return;
      state = { ...state, ...next };
      subs.forEach((fn) => fn(state));
    },
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };
}

/** Lê uma fatia do estado e re-renderiza só quando ela muda (comparação rasa). */
export function useStore(store, selector = (s) => s) {
  const selRef = useRef(selector);
  selRef.current = selector;
  const [value, setValue] = useState(() => selector(store.get()));
  const valueRef = useRef(value);
  valueRef.current = value;
  useEffect(() => {
    const check = (s) => {
      const next = selRef.current(s);
      if (!shallowEqual(next, valueRef.current)) {
        valueRef.current = next;
        setValue(() => next);
      }
    };
    check(store.get());
    return store.subscribe(check);
  }, [store]);
  return value;
}

function shallowEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (!Object.is(a[k], b[k])) return false;
  return true;
}
