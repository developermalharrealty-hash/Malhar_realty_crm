import type { Metadata, Viewport } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'Malhar Realty CRM',
  description: 'MALHAR REALTY – Real Estate Presales Lead Management CRM',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [
      { url: '/static/icons/favicon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/static/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: '/static/icons/icon-192.png',
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Malhar CRM',
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  viewportFit: 'cover',
  themeColor: '#2f3fd4',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
