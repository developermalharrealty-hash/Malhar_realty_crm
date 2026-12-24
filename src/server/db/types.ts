// ===========================================================================
// MongoDB document shapes. Numeric `id`s are kept (instead of exposing
// ObjectIds) so URLs stay short and the existing UI contract is unchanged.
// Timestamps are UTC strings 'YYYY-MM-DD HH:MM:SS'; `createdAt` Date fields
// exist only where TTL indexes need them.
// ===========================================================================

export type Role = 'admin' | 'presales' | 'sales'
export const ROLES: Role[] = ['admin', 'presales', 'sales']
export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Administrator',
  presales: 'Presales Employee',
  sales: 'Sales Employee',
}

export type LeadStatus = 'New' | 'Hot' | 'Warm' | 'Cold' | 'Ringing' | 'Out of Service' | 'Not Searching' | 'Win' | 'Lost'
export const LEAD_STATUSES: LeadStatus[] = ['New', 'Hot', 'Warm', 'Cold', 'Ringing', 'Out of Service', 'Not Searching', 'Win', 'Lost']
/** Statuses that end the sales cycle (pending follow-ups are cancelled). */
export const CLOSED_STATUSES: LeadStatus[] = ['Win', 'Lost', 'Not Searching']
/** Closing a lead as one of these requires a reason. */
export const NOTE_REQUIRED_STATUSES: LeadStatus[] = ['Lost', 'Not Searching']

/** Dropdown choices on the lead form (kept in step with ui.js). */
export const BUDGETS = ['30-35 Lakh', '40-45 Lakh', '50 Lakh+', '60-70 Lakh', '70-80 Lakh', '90 Lakh+']
export const CONFIGURATIONS = ['1 BHK', '2 BHK', '3 BHK', '4 BHK', 'Shop', 'Plot', 'Bungalow', 'Jodi Flat']

export type LeadChannel = 'manual' | 'meta' | 'website' | 'instagram_bio' | 'facebook_bio'
export const CHANNEL_LABELS: Record<LeadChannel, string> = {
  manual: 'Manual entry',
  meta: 'Meta Lead Ads',
  website: 'Website form',
  instagram_bio: 'Instagram bio form',
  facebook_bio: 'Facebook bio form',
}

export const CALL_OUTCOMES = ['Connected', 'Ringing', 'Busy', 'Switched Off', 'Out of Service', 'Wrong Number', 'Call Back Later'] as const
/** Statuses offered after a connected call; any other outcome only offers Lost. */
export const CONNECTED_CALL_STATUSES: LeadStatus[] = ['Hot', 'Warm', 'Cold', 'Not Searching', 'Lost']
export type CallOutcome = (typeof CALL_OUTCOMES)[number]

export const VISIT_CATEGORIES = ['Hot Visit', 'Warm Visit', 'Cold Visit', 'Follow-up'] as const
export type VisitCategory = (typeof VISIT_CATEGORIES)[number]

/** Brand / logo keys the UI knows how to draw for a source. */
export const SOURCE_ICONS = ['meta', 'facebook', 'instagram', 'website', 'google', 'whatsapp', 'youtube', 'manual', 'walkin', 'phone', 'referral', 'broker', 'hoarding', 'newspaper', 'other'] as const

export interface UserDoc {
  id: number
  name: string
  username: string
  username_lc: string
  email: string
  phone: string
  role: Role
  active: boolean
  pipeline_id: number
  /** Included in automatic lead distribution (default true for presales). */
  receives_leads?: boolean
  password_hash: string
  token_version: number
  must_change_password?: boolean
  last_login_at: string | null
  created_at: string
  updated_at: string
  created_by: number | null
}

export interface PipelineDoc {
  id: number
  name: string
  code: string
  color: string
  active: boolean
  created_at: string
}

export interface SourceDoc {
  id: number
  name: string
  active: boolean
  /** Fixed sources used by integrations. */
  system_key?: 'meta' | 'website' | 'instagram_bio' | 'facebook_bio' | null
  /** 'digital' = arrives through an integration; 'manual' = chosen when a person adds a lead. */
  kind?: 'digital' | 'manual'
  icon?: string
  created_at: string
}

export interface SubSourceDoc {
  id: number
  source_id: number
  name: string
  active: boolean
  system_key?: 'meta_lead_form' | null
  created_at: string
}

export interface ProjectDoc {
  id: number
  name: string
  location: string
  active: boolean
  created_at: string
}

export interface LeadMetaInfo {
  leadgen_id: string
  page_id: string | null
  form_id: string | null
  form_name: string | null
  ad_id: string | null
  ad_name: string | null
  adset_name: string | null
  campaign_name: string | null
  platform: string | null
  meta_created_time: string | null
  field_data: { name: string; values: string[] }[]
}

export interface LeadDoc {
  id: number
  lead_code: string
  name: string
  email: string
  mobile: string
  mobile_norm: string
  alt_mobile?: string
  status: LeadStatus
  avatar_color: string
  source_id: number | null
  sub_source_id: number | null
  project_id: number | null
  presales_owner_id: number | null
  sales_owner_id: number | null
  requirements: string
  budget?: string
  configuration?: string
  property_interest: string
  remarks: string
  pipeline_id: number
  channel: LeadChannel
  meta?: LeadMetaInfo | null
  /** Extra details captured by website / bio forms. */
  form_info?: { form: string; page_url?: string | null; message?: string | null; utm?: Record<string, string> | null } | null
  visit_count?: number
  last_visit_at?: string | null
  last_visit_category?: VisitCategory | null
  last_call_at?: string | null
  last_call_outcome?: CallOutcome | null
  /** Last time the owner did something on the lead (call, remark, status, follow-up, visit). */
  last_action_at?: string | null
  /** How the presales owner was chosen. */
  assigned_via?: 'auto' | 'manual' | 'self' | null
  assigned_at?: string | null
  created_by: number | null
  created_at: string
  updated_at: string
}

export interface FollowupDoc {
  id: number
  lead_id: number
  assigned_to: number
  due_at: string
  note: string
  status: 'pending' | 'done' | 'cancelled'
  outcome: string | null
  completed_at: string | null
  reminded_at: string | null
  created_by: number
  created_at: string
}

export interface ActivityDoc {
  id: number
  lead_id: number
  user_id: number | null
  user_name: string
  type: 'General' | 'Remark' | 'Followup' | 'Call' | 'Integration' | 'Visit' | 'Booking'
  title: string
  detail: string | null
  meta: string | null
  /** Meta lead ids of later enquiries merged into this lead (so a sync never repeats them). */
  meta_repeat_ids?: string[]
  created_at: string
}

export interface CallDoc {
  id: number
  lead_id: number
  user_id: number
  outcome: CallOutcome
  note: string
  created_at: string
}

export interface SiteVisitDoc {
  id: number
  lead_id: number
  visited_at: string
  project_ids: number[]
  category: VisitCategory
  remark: string
  next_followup_at: string | null
  created_by: number
  created_at: string
}

export interface BookingClient {
  name: string
  mobile: string
  email: string
  address: string
  company_name: string
  gstin: string
  state: string
}

export interface BookingDoc {
  id: number
  invoice_no: string
  invoice_date: string // YYYY-MM-DD (IST)
  lead_id: number | null
  client: BookingClient
  project_id: number | null
  project_name: string
  unit_no: string
  configuration: string
  carpet_area: string
  agreement_value: number
  brokerage_percent: number
  brokerage_amount: number
  gst_rate: number
  gst_type: 'intra' | 'inter' // intra = CGST+SGST, inter = IGST
  taxable_value: number
  cgst: number
  sgst: number
  igst: number
  total: number
  amount_received: number
  balance: number
  payment_mode: string
  /** Optional payment due date (YYYY-MM-DD) printed on the invoice. */
  due_date?: string
  notes: string
  status: 'Issued' | 'Paid' | 'Cancelled'
  created_by: number
  created_at: string
  updated_at: string
}

export interface SaleDoc {
  id: number
  lead_id: number
  outcome: 'Won' | 'Lost'
  deal_value: number
  notes: string
  sales_owner_id: number | null
  recorded_by: number
  recorded_at: string
}

export interface NotificationDoc {
  id: number
  user_id: number
  type: 'lead_new' | 'lead_assigned' | 'followup_due' | 'meta_lead' | 'form_lead' | 'visit' | 'booking' | 'system'
  title: string
  body: string
  url: string
  lead_id: number | null
  read_at: string | null
  created_at: string
  createdAt: Date
}

export interface PushSubscriptionDoc {
  endpoint: string
  keys: { p256dh: string; auth: string }
  user_id: number
  user_agent: string
  created_at: string
  last_success_at: string | null
  failures: number
}

export interface MetaEventDoc {
  received_at: string
  createdAt: Date
  kind: 'webhook' | 'sync' | 'test'
  leadgen_id: string | null
  form_id: string | null
  page_id: string | null
  status: 'created' | 'duplicate' | 'error' | 'ignored' | 'test'
  lead_id: number | null
  error: string | null
}

export interface AuditDoc {
  user_id: number | null
  user_name: string
  action: string
  target: string | null
  detail: string | null
  ip: string
  created_at: string
  createdAt: Date
}

export interface SettingDoc {
  _id: string
  [key: string]: any
}
