/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // The server reads the slot catalogue from disk (src/server/slots.ts). A
  // serverless host only ships the files it is told a route needs.
  outputFileTracingIncludes: {
    '/**': ['./public/slots.json'],
  },
};

export default nextConfig;
