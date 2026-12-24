// Initial catalog inserted only into an EMPTY database. Everything here can be
// edited or deactivated from the Admin screens afterwards.

export const SEED_PIPELINES = [
  { id: 1, name: 'Presales Pipeline', code: '55', color: '#157a6b' },
  { id: 2, name: 'Sales Pipeline', code: '56', color: '#0f9d55' },
]

type SeedSource = { id: number; name: string; system_key?: 'meta' | 'website' | 'instagram_bio' | 'facebook_bio'; kind: 'digital' | 'manual'; icon: string }

/** Digital sources are fed by integrations; manual ones are picked when someone adds a lead by hand. */
export const SEED_SOURCES: SeedSource[] = [
  { id: 1, name: 'Manual Entry', kind: 'manual', icon: 'manual' },
  { id: 2, name: 'Channel Partner', kind: 'manual', icon: 'broker' },
  { id: 3, name: 'Meta Ads', system_key: 'meta', kind: 'digital', icon: 'meta' },
  { id: 4, name: 'Google Ads', kind: 'manual', icon: 'google' },
  { id: 5, name: 'Website', system_key: 'website', kind: 'digital', icon: 'website' },
  { id: 6, name: 'Walk-in', kind: 'manual', icon: 'walkin' },
  { id: 7, name: 'Instagram Bio', system_key: 'instagram_bio', kind: 'digital', icon: 'instagram' },
  { id: 8, name: 'Facebook Bio', system_key: 'facebook_bio', kind: 'digital', icon: 'facebook' },
  { id: 9, name: 'Phone Call', kind: 'manual', icon: 'phone' },
  { id: 10, name: 'Referral', kind: 'manual', icon: 'referral' },
  { id: 11, name: 'WhatsApp', kind: 'manual', icon: 'whatsapp' },
  { id: 12, name: 'Hoarding / Banner', kind: 'manual', icon: 'hoarding' },
  { id: 13, name: 'Newspaper', kind: 'manual', icon: 'newspaper' },
  { id: 14, name: 'YouTube', kind: 'manual', icon: 'youtube' },
]

/** System sources every database must have (added by migration when missing). */
export const SYSTEM_SOURCES = SEED_SOURCES.filter((s) => s.system_key)

export const SEED_PROJECTS = [
  { id: 1, name: 'Malhar Tiara', location: 'Punawale, Pune' },
  { id: 2, name: 'Malhar Millennium', location: 'Wakad, Pune' },
  { id: 3, name: 'Malhar Aqua', location: 'Tathawade, Pune' },
  { id: 4, name: 'Malhar Serene', location: 'Ravet, Pune' },
  { id: 5, name: 'Malhar Grandeur', location: 'Baner, Pune' },
]
