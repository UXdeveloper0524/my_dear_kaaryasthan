'use client';

import { useEffect } from 'react';
import { ThemeProvider } from 'next-themes';
import { setNonce } from 'get-nonce';

export function Providers({
  children,
  nonce,
}: {
  children: React.ReactNode;
  nonce: string;
}) {
  useEffect(() => {
    setNonce(nonce);
  }, [nonce]);
  return (
    <ThemeProvider
      nonce={nonce}
      attribute="class"
      defaultTheme="system"
      enableSystem
    >
      {children}
    </ThemeProvider>
  );
}
