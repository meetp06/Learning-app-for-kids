import { useCallback, useEffect, useState } from 'react';

// Minimal data-fetching hook: runs `fn` on mount, exposes loading/error/reload.
// Kept tiny on purpose — the app has a handful of read endpoints, no cache needs.
export function useFetch<T>(fn: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    fn()
      .then(setData)
      .catch((e) => setError(e?.message ?? 'Something went wrong.'))
      .finally(() => setLoading(false));
    // fn is recreated each render by callers; we intentionally run once per mount
    // and on explicit reload(), not on every fn identity change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return { data, error, loading, reload: load };
}
