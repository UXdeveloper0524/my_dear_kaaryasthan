'use client';

import { useState } from 'react';
import {
  logoutResponseSchema,
  meResponseSchema,
} from '@kaaryasthan/shared/auth';
import { apiRequest } from '@/lib/api/client';

export function RefreshProbe() {
  const [result, setResult] = useState('idle');
  return (
    <main>
      <button
        type="button"
        onClick={async () => {
          try {
            await apiRequest('/auth/me', meResponseSchema);
            setResult('authenticated');
          } catch {
            setResult('failed');
          }
        }}
      >
        Check session
      </button>
      <button
        type="button"
        onClick={async () => {
          await apiRequest('/auth/logout', logoutResponseSchema, {
            method: 'POST',
          });
          window.location.assign('/login');
        }}
      >
        Sign out
      </button>
      <output>{result}</output>
    </main>
  );
}
