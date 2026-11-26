import { useCallback, useEffect, useRef, useState } from "react";
import api, { errorMessage } from "../lib/api";

/**
 * Small data-fetching hook. `url` may be null to skip. Keeps the previous
 * data while refetching so views don't flash.
 */
export function useFetch(url, { params, deps = [] } = {}) {
  const [state, setState] = useState({ data: null, raw: null, error: null, loading: Boolean(url) });
  const key = url ? `${url}?${JSON.stringify(params || {})}` : null;
  const latest = useRef(0);

  const load = useCallback(async () => {
    if (!url) return;
    const id = ++latest.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const { data } = await api.get(url, { params });
      if (id === latest.current) setState({ data: data.data, raw: data, error: null, loading: false });
    } catch (error) {
      if (id === latest.current) setState((s) => ({ ...s, error: errorMessage(error), loading: false }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => { load(); }, [load, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps

  const setData = (updater) => setState((s) => ({ ...s, data: typeof updater === "function" ? updater(s.data) : updater }));
  return { ...state, reload: load, setData };
}

export function useDebounced(value, delay = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}
