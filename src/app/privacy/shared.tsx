// Shared by the public /privacy and /data-deletion pages.
const EMAIL = 'mallharrealty@gmail.com'

export const pageStyle = { maxWidth: 720, margin: '0 auto', padding: '32px 20px 60px', color: '#17302b', fontSize: 15.5, lineHeight: 1.65 }

export function Mail() {
  return <a href={`mailto:${EMAIL}`} style={{ color: '#157a6b', fontWeight: 600 }}>{EMAIL}</a>
}

export function DeletionSteps() {
  return (
    <ol>
      <li>Email <Mail /> with the subject &ldquo;Delete my data&rdquo;.</li>
      <li>Write the name and mobile number you used in the enquiry.</li>
      <li>We will delete your details within 30 days and reply to confirm. Records the law requires us to keep, such as invoices, are kept only for that purpose.</li>
    </ol>
  )
}
