import type { NextConfig } from 'next';

const config: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  async rewrites() {
    // Compose routes through Nginx. Only native development needs a proxy.
    return process.env.DEV_API_ORIGIN
      ? [{ source: '/api/v1/health', destination: process.env.DEV_API_ORIGIN + '/api/v1/health' }]
      : [];
  },
};
export default config;
