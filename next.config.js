/** @type {import('next').NextConfig} */
/* eslint-disable @typescript-eslint/no-var-requires */
const nextConfig = {
  output: 'standalone',
  eslint: {
    dirs: ['src'],
  },

  reactStrictMode: false,

  // APK 要回正确的类型，不然有些手机会存成未知档案、点了不会安装
  async headers() {
    return [
      {
        source: '/download/:file*.apk',
        headers: [
          { key: 'Content-Type', value: 'application/vnd.android.package-archive' },
          { key: 'Content-Disposition', value: 'attachment; filename="MoonTV.apk"' },
          { key: 'Cache-Control', value: 'no-cache' },
        ],
      },
    ];
  },
  swcMinify: true,

  // Uncoment to add domain whitelist
  images: {
    unoptimized: true,
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**',
      },
      {
        protocol: 'http',
        hostname: '**',
      },
    ],
  },

  webpack(config) {
    // Grab the existing rule that handles SVG imports
    const fileLoaderRule = config.module.rules.find((rule) =>
      rule.test?.test?.('.svg')
    );

    config.module.rules.push(
      // Reapply the existing rule, but only for svg imports ending in ?url
      {
        ...fileLoaderRule,
        test: /\.svg$/i,
        resourceQuery: /url/, // *.svg?url
      },
      // Convert all other *.svg imports to React components
      {
        test: /\.svg$/i,
        issuer: { not: /\.(css|scss|sass)$/ },
        resourceQuery: { not: /url/ }, // exclude if *.svg?url
        loader: '@svgr/webpack',
        options: {
          dimensions: false,
          titleProp: true,
        },
      }
    );

    // Modify the file loader rule to ignore *.svg, since we have it handled now.
    fileLoaderRule.exclude = /\.svg$/i;

    config.resolve.fallback = {
      ...config.resolve.fallback,
      net: false,
      tls: false,
      crypto: false,
    };

    return config;
  },
};

const defaultRuntimeCaching = require('next-pwa/cache');
const runtimeCaching = defaultRuntimeCaching.map((entry) => {
  const pattern = entry?.urlPattern?.toString?.() || '';
  if (pattern.includes('\\.(?:js)$')) {
    return {
      ...entry,
      handler: 'NetworkFirst',
      options: {
        ...entry.options,
        cacheName: 'next-static-js-network-first',
        networkTimeoutSeconds: 8,
      },
    };
  }
  return entry;
});

const withPWA = require('next-pwa')({
  dest: 'public',
  disable: process.env.NODE_ENV === 'development',
  register: true,
  skipWaiting: true,
  runtimeCaching,
  // 安装档不用被 Service Worker 预先快取
  publicExcludes: ['!noprecache/**/*', '!download/**/*'],
});

module.exports = withPWA(nextConfig);
