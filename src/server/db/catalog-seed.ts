// Initial catalog inserted only into an EMPTY database. Everything here can be
// edited or deactivated from the Admin screens afterwards.

export const SEED_PIPELINES = [
  { id: 1, name: 'Presales Pipeline', code: '55', color: '#157a6b' },
  { id: 2, name: 'Sales Pipeline', code: '56', color: '#0f9d55' },
]

export const SEED_SOURCES: { id: number; name: string; system_key?: 'meta' }[] = [
  { id: 1, name: 'Malhar Realty' },
  { id: 2, name: 'CP' },
  { id: 3, name: 'Facebook Ads', system_key: 'meta' },
  { id: 4, name: 'Google Ads' },
  { id: 5, name: 'Website' },
  { id: 6, name: 'Walk-in' },
]

export const SEED_SUB_SOURCES: { id: number; source_id: number; name: string; system_key?: 'meta_lead_form' }[] = [
  { id: 1, source_id: 1, name: 'Portal Enquiry' },
  { id: 2, source_id: 1, name: 'Referral' },
  { id: 3, source_id: 2, name: 'Channel Partner' },
  { id: 4, source_id: 3, name: 'Lead Form', system_key: 'meta_lead_form' },
  { id: 5, source_id: 3, name: 'WhatsApp Click' },
  { id: 6, source_id: 4, name: 'Search Campaign' },
  { id: 7, source_id: 5, name: 'Website Form' },
  { id: 8, source_id: 5, name: 'Chat Widget' },
  { id: 9, source_id: 6, name: 'Site Office' },
  { id: 10, source_id: 2, name: 'Broker Meet' },
]

export const SEED_PROJECTS = [
  { id: 1, name: 'Malhar Tiara', location: 'Punawale, Pune' },
  { id: 2, name: 'Malhar Millennium', location: 'Wakad, Pune' },
  { id: 3, name: 'Malhar Aqua', location: 'Tathawade, Pune' },
  { id: 4, name: 'Malhar Serene', location: 'Ravet, Pune' },
  { id: 5, name: 'Malhar Grandeur', location: 'Baner, Pune' },
]
