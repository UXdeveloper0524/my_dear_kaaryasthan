import { getRequestConfig } from 'next-intl/server';
import { cookies, headers } from 'next/headers';

export default getRequestConfig(async () => {
  const cookieLocale = (await cookies()).get('NEXT_LOCALE')?.value;
  const accepted = (await headers()).get('accept-language') ?? '';
  const locale =
    cookieLocale === 'ml' || (!cookieLocale && accepted.startsWith('ml'))
      ? 'ml'
      : 'en';
  return {
    locale,
    messages: (await import(`../../messages/${locale}.json`)).default,
  };
});
