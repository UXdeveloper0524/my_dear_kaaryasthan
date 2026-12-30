'use client';

import { useLayoutEffect, useRef, useState } from 'react';

/**
 * Reads an emailed token from the URL fragment and removes it from the address
 * bar. Returns undefined before the first read and null when there is no token.
 */
export function useFragmentToken(): string | null | undefined {
  const read = useRef(false);
  const [token, setToken] = useState<string | null>();
  useLayoutEffect(() => {
    if (read.current) return;
    read.current = true;
    const value = new URLSearchParams(window.location.hash.slice(1)).get(
      'token',
    );
    if (window.location.hash)
      window.history.replaceState(
        null,
        '',
        window.location.pathname + window.location.search,
      );
    setToken(value || null);
  }, []);
  return token;
}
