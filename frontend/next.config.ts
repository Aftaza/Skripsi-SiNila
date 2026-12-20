import type { NextConfig } from "next";

const backendUrl = process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost';

const nextConfig: NextConfig = {
  // `next dev` memblokir aset dev dari origin lain; izinkan IP LAN laptop (uji meja).
  allowedDevOrigins: ['192.168.110.55'],
  async rewrites() {
    return [
      {
        source: '/api/:path*',
        destination: `${backendUrl}/api/:path*`,
      },
      {
        source: '/uploads/:path*',
        destination: `${backendUrl}/uploads/:path*`,
      },
    ];
  },
};

export default nextConfig;
