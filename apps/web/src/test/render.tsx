import { render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '../../messages/en.json';

export function renderWithMessages(node: React.ReactNode) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      {node}
    </NextIntlClientProvider>,
  );
}

export function apiError(code: string) {
  return Object.assign(new Error(code), { code });
}

/** A stand-in for window.location, whose assign method jsdom does not allow replacing. */
export function navigationTarget(assign: (url: string) => void) {
  const original = window.location;
  return {
    assign,
    get hash() {
      return original.hash;
    },
    get pathname() {
      return original.pathname;
    },
    get search() {
      return original.search;
    },
  };
}
