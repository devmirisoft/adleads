import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    // Keep visited pages in the browser so going back to one is instant, with no skeleton.
    // LiveAdminShell re-fetches a page in the background each time it's shown from this cache.
    staleTimes: { dynamic: 86400 },
  },
};

export default nextConfig;
