import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // PDF-Erzeugung (lib/pdf.ts): Chromium als eigenes Paket, Vorlage und Schriften mitliefern
  serverExternalPackages: ['@sparticuz/chromium', 'puppeteer-core'],
  outputFileTracingIncludes: {
    '/redaktion/**': ['./vorlage/**/*', './node_modules/@sparticuz/chromium/bin/**/*'],
  },
  async redirects() {
    return [
      { source: '/', destination: '/de', permanent: false },
      { source: '/admin', destination: '/redaktion', permanent: false },
    ]
  },
}

export default nextConfig
