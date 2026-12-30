'use client';

import { useTranslations } from 'next-intl';
import { FormField } from '@/components/form-field';
import { Button } from '@/components/ui/button';

export type Factor = 'totp' | 'recovery';

const patterns: Record<Factor, RegExp> = {
  totp: /^\d{6}$/,
  recovery: /^[A-Z2-7]{4}(?:-[A-Z2-7]{4}){3}$/,
};

/** Accepts pasted spaces and lower case, and returns null for a malformed code. */
export function normalizeCode(factor: Factor, value: string): string | null {
  const compact = value.replace(/[\s-]/g, '').toUpperCase();
  const code =
    factor === 'recovery'
      ? (compact.match(/.{1,4}/g) ?? []).join('-')
      : compact;
  return patterns[factor].test(code) ? code : null;
}

export function FactorFields({
  factor,
  onFactorChange,
  code,
  onCodeChange,
  error,
}: {
  factor: Factor;
  onFactorChange: (factor: Factor) => void;
  code: string;
  onCodeChange: (code: string) => void;
  error?: string;
}) {
  const t = useTranslations('mfa');
  const recovery = factor === 'recovery';
  return (
    <>
      <FormField
        key={factor}
        label={recovery ? t('recoveryCode') : t('code')}
        hint={recovery ? t('recoveryHint') : t('codeHint')}
        inputMode={recovery ? 'text' : 'numeric'}
        autoComplete={recovery ? 'off' : 'one-time-code'}
        autoCapitalize={recovery ? 'characters' : undefined}
        spellCheck={false}
        value={code}
        onChange={(event) => onCodeChange(event.target.value)}
        error={error}
      />
      <Button
        type="button"
        variant="link"
        onClick={() => {
          onCodeChange('');
          onFactorChange(recovery ? 'totp' : 'recovery');
        }}
      >
        {recovery ? t('useApp') : t('useRecovery')}
      </Button>
    </>
  );
}
