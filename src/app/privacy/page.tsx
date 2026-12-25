// Public privacy policy + data deletion instructions (required by Meta to publish the app).
import type { Metadata } from 'next'
import { DeletionSteps, Mail, pageStyle } from './shared'

export const metadata: Metadata = {
  title: 'Privacy Policy · Malhar Realty',
  description: 'How Malhar Realty uses the details you share in our enquiry forms, and how to have them deleted.',
}

const h2 = { fontSize: 18, margin: '26px 0 6px', color: '#0f5d52' }

export default function PrivacyPage() {
  return (
    <main style={pageStyle}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/static/brand/logo-full.png" alt="Malhar Realty" style={{ height: 64, width: 'auto' }} />
      <h1 style={{ fontSize: 27, margin: '18px 0 2px' }}>Privacy Policy</h1>
      <p style={{ margin: 0, color: '#5d746f' }}>Last updated: 25 December 2026</p>

      <p>This policy explains how Malhar Realty uses the details you share when you enquire about a property with us.</p>

      <h2 style={h2}>What we collect</h2>
      <ul>
        <li>Details you enter in our enquiry forms on Facebook, Instagram or our website: name, mobile number, email and your answers, such as budget, property type or message.</li>
        <li>Where the enquiry came from, such as the form, advertisement or campaign name.</li>
        <li>Notes from our calls, follow-ups, site visits and bookings with you.</li>
      </ul>

      <h2 style={h2}>How we use it</h2>
      <p>We use these details to contact you about your enquiry by phone, WhatsApp or email, to arrange site visits, and to help you with a booking.</p>

      <h2 style={h2}>Who can see it</h2>
      <p>Your details are stored in our private customer system. Our team can see them only after signing in. Our hosting provider stores the data for us. If you ask to visit or book a property, we may share the details needed with that project&rsquo;s developer. We do not sell your details.</p>

      <h2 style={h2}>Facebook and Instagram</h2>
      <p>When you submit a lead form on Facebook or Instagram, Meta sends us the details you entered in that form. We do not receive your password, messages or friends list. Meta&rsquo;s own use of your data is covered by Meta&rsquo;s privacy policy.</p>

      <h2 style={h2}>How long we keep it</h2>
      <p>We keep your details while we are helping you with your enquiry or booking, and as long as the law requires for booking and invoice records.</p>

      <h2 id="data-deletion" style={h2}>How to delete your data</h2>
      <DeletionSteps />
      <p>You can also email us to see or correct the details we hold about you.</p>

      <h2 style={h2}>Contact</h2>
      <p>Malhar Realty, <Mail /></p>
    </main>
  )
}
