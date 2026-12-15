import { DependencyList, useCallback, useEffect, useState } from 'react';

/** Loads data on mount and when deps change; `reload` refetches. */
export function useAsync<T>(load: () => Promise<T>, deps: DependencyList) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);

  const stableLoad = useCallback(load, deps);

  useEffect(() => {
    let active = true;
    setLoading(true);
    stableLoad()
      .then((value) => active && (setData(value), setError(null)))
      .catch((e: Error) => active && setError(e.message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [stableLoad, version]);

  return { data, error, loading, reload: () => setVersion((v) => v + 1) };
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
