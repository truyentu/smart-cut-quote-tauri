/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ['three', '@smart-cut/core'],
  webpack: (config, { isServer }) => {
    // Exclude .wasm files from webpack processing
    // They will be loaded dynamically at runtime
    config.module.rules.push({
      test: /\.wasm$/,
      type: 'asset/resource',
    });

    return config;
  },
};

module.exports = nextConfig;
