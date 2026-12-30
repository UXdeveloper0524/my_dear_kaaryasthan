'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  mfaDisabledResponseSchema,
  mfaRegenerateResponseSchema,
} from '@kaaryasthan/shared/auth';
import { FormField } from '@/components/form-field';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/features/auth/error-message';
import {
  FactorFields,
  normalizeCode,
  type Factor,
} from '@/features/auth/factor-fields';
import { apiRequest } from '@/lib/api/client';

export function RegenerateCodes({
  onRegenerated,
}: {
  onRegenerated: (recoveryCodes: string[]) => void;
}) {
  const t = useTranslations('mfa');
  const common = useTranslations('common');
  const errors = useTranslations('errors');
  const [password, setPassword] = useState('');
  const [value, setValue] = useState('');
  const [issue, setIssue] = useState('');
  const [pending, setPending] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const code = normalizeCode('totp', value);
    if (!password || !code) {
      setIssue(t('passwordAndCode'));
      return;
    }
    setIssue('');
    setPending(true);
    try {
      const result = await apiRequest(
        '/auth/2fa/recovery-codes/regenerate',
        mfaRegenerateResponseSchema,
        { method: 'POST', body: JSON.stringify({ password, code }) },
      );
      onRegenerated(result.data.recoveryCodes);
    } catch (error) {
      setIssue(errorMessage(error, errors));
      setPending(false);
    }
  }

  return (
    <section className="auth-card" aria-labelledby="regenerate-title">
      <h2 id="regenerate-title">{t('regenerateTitle')}</h2>
      <p>{t('regenerateText')}</p>
      <form onSubmit={submit} noValidate>
        <FormField
          label={t('currentPassword')}
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        <FormField
          label={t('code')}
          hint={t('codeHint')}
          inputMode="numeric"
          autoComplete="one-time-code"
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
        {issue && (
          <p className="field-error" role="alert">
            {issue}
          </p>
        )}
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? common('loading') : t('regenerateAction')}
        </Button>
      </form>
    </section>
  );
}

export function DisableMfa({ onDisabled }: { onDisabled: () => void }) {
  const t = useTranslations('mfa');
  const common = useTranslations('common');
  const errors = useTranslations('errors');
  const [password, setPassword] = useState('');
  const [factor, setFactor] = useState<Factor>('totp');
  const [value, setValue] = useState('');
  const [issue, setIssue] = useState('');
  const [pending, setPending] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const code = normalizeCode(factor, value);
    if (!password || !code) {
      setIssue(t('passwordAndCode'));
      return;
    }
    setIssue('');
    setPending(true);
    try {
      await apiRequest('/auth/2fa/disable', mfaDisabledResponseSchema, {
        method: 'POST',
        body: JSON.stringify({ password, factor, code }),
      });
      onDisabled();
    } catch (error) {
      setIssue(errorMessage(error, errors));
      setPending(false);
    }
  }

  return (
    <section className="auth-card" aria-labelledby="disable-title">
      <h2 id="disable-title">{t('disableTitle')}</h2>
      <p>{t('disableText')}</p>
      <form onSubmit={submit} noValidate>
        <FormField
          label={t('currentPassword')}
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        <FactorFields
          factor={factor}
          onFactorChange={setFactor}
          code={value}
          onCodeChange={setValue}
        />
        {issue && (
          <p className="field-error" role="alert">
            {issue}
          </p>
        )}
        <Button type="submit" variant="destructive" disabled={pending}>
          {pending ? common('loading') : t('disableAction')}
        </Button>
      </form>
    </section>
  );
}
