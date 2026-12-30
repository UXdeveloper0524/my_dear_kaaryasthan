'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { QRCodeSVG } from 'qrcode.react';
import {
  mfaEnabledResponseSchema,
  mfaSetupResponseSchema,
} from '@kaaryasthan/shared/auth';
import { FormField } from '@/components/form-field';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/features/auth/error-message';
import { normalizeCode } from '@/features/auth/factor-fields';
import { apiRequest } from '@/lib/api/client';

export function MfaSetup({
  onEnabled,
}: {
  onEnabled: (recoveryCodes: string[]) => void;
}) {
  const t = useTranslations('mfa');
  const common = useTranslations('common');
  const errors = useTranslations('errors');
  const [uri, setUri] = useState('');
  const [password, setPassword] = useState('');
  const [value, setValue] = useState('');
  const [issue, setIssue] = useState('');
  const [pending, setPending] = useState(false);

  async function start(event: React.FormEvent) {
    event.preventDefault();
    if (!password) {
      setIssue(t('passwordRequired'));
      return;
    }
    setIssue('');
    setPending(true);
    try {
      const result = await apiRequest(
        '/auth/2fa/setup',
        mfaSetupResponseSchema,
        { method: 'POST', body: JSON.stringify({ password }) },
      );
      setPassword('');
      setUri(result.data.otpauthUri);
    } catch (error) {
      setIssue(errorMessage(error, errors));
    } finally {
      setPending(false);
    }
  }

  async function confirm(event: React.FormEvent) {
    event.preventDefault();
    const code = normalizeCode('totp', value);
    if (!code) {
      setIssue(t('codeFormat'));
      return;
    }
    setIssue('');
    setPending(true);
    try {
      const result = await apiRequest(
        '/auth/2fa/setup/confirm',
        mfaEnabledResponseSchema,
        { method: 'POST', body: JSON.stringify({ code }) },
      );
      onEnabled(result.data.recoveryCodes);
    } catch (error) {
      setIssue(errorMessage(error, errors));
      setValue('');
      if ((error as { code?: string }).code === 'MFA_SETUP_EXPIRED') setUri('');
      setPending(false);
    }
  }

  if (!uri)
    return (
      <section className="auth-card" aria-labelledby="setup-title">
        <h2 id="setup-title">{t('setupTitle')}</h2>
        <p>{t('setupText')}</p>
        <form onSubmit={start} noValidate>
          <FormField
            label={t('currentPassword')}
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            error={issue}
          />
          <Button type="submit" disabled={pending}>
            {pending ? common('loading') : t('setupAction')}
          </Button>
        </form>
      </section>
    );

  const secret = new URL(uri).searchParams.get('secret') ?? '';
  return (
    <section className="auth-card" aria-labelledby="scan-title">
      <h2 id="scan-title">{t('scanTitle')}</h2>
      <p>{t('scanText')}</p>
      <div className="qr-code">
        <QRCodeSVG value={uri} size={192} marginSize={2} title={t('qrLabel')} />
      </div>
      <p>
        {t('manualKey')}{' '}
        <code className="setup-key">{secret.match(/.{1,4}/g)?.join(' ')}</code>
      </p>
      <form onSubmit={confirm} noValidate>
        <FormField
          label={t('code')}
          hint={t('codeHint')}
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus
          value={value}
          onChange={(event) => setValue(event.target.value)}
          error={issue}
        />
        <Button type="submit" disabled={pending}>
          {pending ? common('loading') : t('confirmAction')}
        </Button>
      </form>
    </section>
  );
}
