import type { Metadata, Viewport } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'MALHAR REALTY CRM',
  description: 'MALHAR REALTY CRM – Let Us Guide You Home. Real estate presales lead management.',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/static/icons/favicon-16.png', sizes: '16x16', type: 'image/png' },
      { url: '/static/icons/favicon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/static/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: '/static/icons/apple-touch-icon.png',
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
  themeColor: '#157a6b',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
