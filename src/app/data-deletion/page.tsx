// Public data deletion instructions (its own address, for the Meta app settings).
import type { Metadata } from 'next'
import { DeletionSteps, pageStyle } from '../privacy/shared'

export const metadata: Metadata = {
  title: 'Delete your data · Malhar Realty',
  description: 'How to ask Malhar Realty to delete the details you shared with us.',
}

export default function DataDeletionPage() {
  return (
    <main style={pageStyle}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/static/brand/logo-full.png" alt="Malhar Realty" style={{ height: 64, width: 'auto' }} />
      <h1 style={{ fontSize: 27, margin: '18px 0 2px' }}>Delete your data</h1>
      <p>If you shared your details with Malhar Realty on Facebook, Instagram or our website, you can ask us to delete them.</p>
      <DeletionSteps />
      <p>Read our <a href="/privacy" style={{ color: '#157a6b', fontWeight: 600 }}>privacy policy</a>.</p>
    </main>
  )
}
