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

export type LeadStatus = 'New' | 'Warm' | 'Cold' | 'Win' | 'Lost'
export const LEAD_STATUSES: LeadStatus[] = ['New', 'Warm', 'Cold', 'Win', 'Lost']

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
  system_key?: 'meta' | null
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
  property_interest: string
  remarks: string
  pipeline_id: number
  channel: 'manual' | 'meta'
  meta?: LeadMetaInfo | null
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
  type: 'General' | 'Remark' | 'Followup' | 'Call' | 'Integration'
  title: string
  detail: string | null
  meta: string | null
  created_at: string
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
  type: 'lead_new' | 'lead_assigned' | 'followup_due' | 'meta_lead' | 'system'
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
  status: 'created' | 'duplicate' | 'error' | 'ignored'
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
