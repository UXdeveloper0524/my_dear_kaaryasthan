'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';

export function RecoveryCodes({
  codes,
  onDone,
}: {
  codes: string[];
  onDone: () => void;
}) {
  const t = useTranslations('mfa');
  const heading = useRef<HTMLHeadingElement>(null);
  const [status, setStatus] = useState('');
  useEffect(() => heading.current?.focus(), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(codes.join('\n'));
      setStatus(t('copied'));
    } catch {
      setStatus(t('copyFailed'));
    }
  }
  function download() {
    const url = URL.createObjectURL(
      new Blob([codes.join('\n') + '\n'], { type: 'text/plain' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = 'kaaryasthan-recovery-codes.txt';
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="auth-card" aria-labelledby="codes-title">
      <h2 id="codes-title" ref={heading} tabIndex={-1}>
        {t('codesTitle')}
      </h2>
      <p>{t('codesText')}</p>
      <ul className="recovery-codes">
        {codes.map((code) => (
          <li key={code}>
            <code>{code}</code>
          </li>
        ))}
      </ul>
      <div className="button-row">
        <Button variant="outline" onClick={copy}>
          {t('copy')}
        </Button>
        <Button variant="outline" onClick={download}>
          {t('download')}
        </Button>
      </div>
      <p role="status">{status}</p>
      <Button onClick={onDone}>{t('codesSaved')}</Button>
    </section>
  );
}
