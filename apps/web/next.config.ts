import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const nextConfig: NextConfig = {
  transpilePackages: ['@kaaryasthan/shared'],
  async rewrites() {
    const api = process.env.API_URL ?? 'http://localhost:4000';
    return {
      afterFiles: [
        { source: '/api/v1/:path*', destination: `${api}/api/v1/:path*` },
      ],
    };
  },
};

export default createNextIntlPlugin('./src/i18n/request.ts')(nextConfig);
