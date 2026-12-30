'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { mfaChallengeResponseSchema } from '@kaaryasthan/shared/auth';
import { Button } from '@/components/ui/button';
import { apiRequest } from '@/lib/api/client';
import { errorMessage } from './error-message';
import { FactorFields, normalizeCode, type Factor } from './factor-fields';

export function MfaChallenge({
  challengeToken,
  onSuccess,
  onRestart,
}: {
  challengeToken: string;
  onSuccess: () => void;
  onRestart: (message: string) => void;
}) {
  const t = useTranslations('mfa');
  const auth = useTranslations('auth');
  const common = useTranslations('common');
  const errors = useTranslations('errors');
  const heading = useRef<HTMLHeadingElement>(null);
  const [factor, setFactor] = useState<Factor>('totp');
  const [value, setValue] = useState('');
  const [issue, setIssue] = useState('');
  const [pending, setPending] = useState(false);
  useEffect(() => heading.current?.focus(), []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const code = normalizeCode(factor, value);
    if (!code) {
      setIssue(t('codeFormat'));
      return;
    }
    setIssue('');
    setPending(true);
    try {
      await apiRequest('/auth/2fa/challenge', mfaChallengeResponseSchema, {
        method: 'POST',
        body: JSON.stringify({ challengeToken, factor, code }),
      });
      onSuccess();
    } catch (error) {
      if ((error as { code?: string }).code === 'INVALID_TOKEN')
        onRestart(t('challengeExpired'));
      else setIssue(errorMessage(error, errors));
      setPending(false);
    }
  }

  return (
    <section className="auth-card" aria-labelledby="challenge-title">
      <h1 id="challenge-title" ref={heading} tabIndex={-1}>
        {t('challengeTitle')}
      </h1>
      <form onSubmit={submit} noValidate>
        <FactorFields
          factor={factor}
          onFactorChange={(next) => {
            setIssue('');
            setFactor(next);
          }}
          code={value}
          onCodeChange={setValue}
          error={issue}
        />
        <Button type="submit" disabled={pending}>
          {pending ? common('loading') : t('challengeAction')}
        </Button>
      </form>
      <Button variant="link" onClick={() => onRestart('')}>
        {auth('backToLogin')}
      </Button>
    </section>
  );
}
