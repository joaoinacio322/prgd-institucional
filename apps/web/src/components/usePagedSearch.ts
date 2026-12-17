import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { Page } from '../types';

/** Busca no servidor; descarta respostas antigas quando o filtro ou a tela muda. */
export function usePagedSearch<T, Meta = object>(url: string, revision = 0, limit = 20) {
  const generation = useRef(0);
  const inFlight = useRef(false);
  const [state, setState] = useState({
    url,
    meta: null as Meta | null,
    items: [] as T[],
    nextOffset: null as number | null,
    loading: true,
    error: '',
  });
  const load = useCallback(
    async (offset: number, ticket: number) => {
      inFlight.current = true;
      setState((old) => ({ ...old, loading: true, error: '' }));
      try {
        const page = await api<Page<T> & Meta>(
          `${url}${url.includes('?') ? '&' : '?'}limit=${limit}&offset=${offset}`,
        );
        if (ticket !== generation.current) return;
        setState((old) => ({
          url,
          meta: page,
          items: offset ? [...old.items, ...page.items] : page.items,
          nextOffset: page.nextOffset,
          loading: false,
          error: '',
        }));
      } catch (error) {
        if (ticket === generation.current)
          setState((old) => ({ ...old, loading: false, error: (error as Error).message }));
      } finally {
        if (ticket === generation.current) inFlight.current = false;
      }
    },
    [url, limit],
  );
  useEffect(() => {
    const ticket = ++generation.current;
    inFlight.current = false;
    if (!url) {
      setState({ url: '', meta: null, items: [], nextOffset: null, loading: false, error: '' });
      return () => {
        generation.current++;
      };
    }
    setState({ url, meta: null, items: [], nextOffset: null, loading: true, error: '' });
    const timer = setTimeout(() => void load(0, ticket), 250);
    return () => {
      clearTimeout(timer);
      generation.current++;
    };
  }, [url, load, revision]);
  const current =
    state.url === url
      ? state
      : {
          url,
          meta: null,
          items: [] as T[],
          nextOffset: null,
          loading: true,
          error: '',
        };
  function loadMore() {
    if (!current.loading && !inFlight.current && current.nextOffset !== null)
      void load(current.nextOffset, generation.current);
  }
  return { ...current, loadMore };
}
