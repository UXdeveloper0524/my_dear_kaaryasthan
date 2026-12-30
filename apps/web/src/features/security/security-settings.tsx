'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { DisableMfa, RegenerateCodes } from './mfa-manage';
import { MfaSetup } from './mfa-setup';
import { RecoveryCodes } from './recovery-codes';

export function SecuritySettings({
  initialEnabled,
}: {
  initialEnabled: boolean;
}) {
  const t = useTranslations('mfa');
  const [enabled, setEnabled] = useState(initialEnabled);
  const [codes, setCodes] = useState<string[] | null>(null);
  function show(recoveryCodes: string[]) {
    setEnabled(true);
    setCodes(recoveryCodes);
  }
  return (
    <>
      <h1>{t('pageTitle')}</h1>
      <p role="status">{enabled ? t('statusOn') : t('statusOff')}</p>
      <div className="settings-stack">
        {codes ? (
          <RecoveryCodes codes={codes} onDone={() => setCodes(null)} />
        ) : enabled ? (
          <>
            <RegenerateCodes onRegenerated={show} />
            <DisableMfa onDisabled={() => setEnabled(false)} />
          </>
        ) : (
          <MfaSetup onEnabled={show} />
        )}
      </div>
    </>
  );
}
