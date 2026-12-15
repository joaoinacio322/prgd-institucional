export type ModulePermission = {
  view: boolean;
  edit: boolean;
  approve: boolean;
  export: boolean;
};
export type EffectivePermissions = {
  profileSlug: string;
  profileName: string;
  scope: 'global' | 'organization' | 'sector' | 'public';
  homeView: 'admin' | 'agency_manager' | 'sector_manager' | 'operator' | 'participant';
  eventos: ModulePermission;
  checkin: ModulePermission;
  orgaos: ModulePermission;
  doe: ModulePermission;
  acessos: ModulePermission;
};
export type Membership = {
  id: string;
  organization_id: string;
  organization_name: string;
  sector_id: string | null;
  sector_name: string | null;
  role: 'admin' | 'grgd' | 'manager';
  valid_until: string | null;
};
export type Session = {
  needsLdapProfile?: boolean;
  registrationStatus?: { status: string; approved_kind: string | null } | null;
  authenticated: boolean;
  expiresInSeconds: number | null;
  mfaVerified: boolean;
  identityPilot: boolean;
  passwordLogin?: boolean;
  ldapEnabled?: boolean;
  emailConfigured?: boolean;
  authMode: 'disabled' | 'development' | 'oidc' | 'google' | 'ldap';
  person: { id: string; name: string } | null;
  csrfToken?: string;
  memberships: Membership[];
  activeMembershipId: string | null;
  permissions?: EffectivePermissions | null;
  developmentUsers: { id: string; full_name: string }[];
};
export type Context = {
  personId: string;
  name: string;
  membershipId: string;
  organizationId: string;
  organizationName: string;
  sectorId: string | null;
  role: 'admin' | 'grgd' | 'manager';
  permissions?: EffectivePermissions;
};
export type Organization = { id: string; code: string; name: string };
export type Sector = {
  id: string;
  organization_id: string;
  name: string;
  organization_name: string;
};
export type Participant = {
  access_status: AccessStatus;
  access_profiles: AccessProfile[];
  affiliation_verified?: boolean;
  job_title: string;
  id: string;
  person_id: string;
  full_name: string;
  work_email: string;
  organization_id: string;
  sector_id: string;
  organization_name: string;
  sector_name: string;
};
export type Event = {
  event_format?: 'presencial' | 'online' | 'hibrido' | null;
  ticket_check_in_enabled?: boolean;
  rotating_attendance_enabled?: boolean;
  presence_button_enabled?: boolean;
  additional_days?: string[];
  day_schedule?: { startsAt: string; endsAt: string | null }[] | null;
  venue_id?: string | null;
  venue_address?: string | null;
  stream_url?: string | null;
  cover_image?: string | null;
  public_slug?: string | null;
  effective_ends_at?: string;
  registration_id?: string | null;
  registration_status?: string | null;
  ends_at?: string | null;
  lifecycle?: string;
  eligible_profiles?: AccessProfile[];
  id: string;
  title: string;
  description: string;
  starts_at: string;
  registration_opens_at: string;
  registration_closes_at: string;
  location: string;
  capacity?: number | null;
  organization_quota_enabled?: boolean;
  organization_quotas?: {
    organizationId: string;
    organizationName: string;
    capacity: number;
    occupied: number;
  }[];
  release_mode?: 'shared' | 'sector' | null;
  quota_capacity?: number | null;
  quota_occupied?: number;
  direct_available?: number | null;
  occupied?: number;
  full?: boolean;
  status: string;
  audience: string;
  responsible_name?: string;
  audience_organizations?: string[];
  audience_sectors?: string[];
  audience_job_titles?: string[];
};
export type Registration = {
  person_id: string;
  rotating_attendance_enabled?: boolean;
  attended_at: string | null;
  attended_by_code?: boolean;
  attendance_finalized?: boolean;
  attendance_closed: boolean;
  id: string;
  event_id: string;
  event_title: string;
  event_status: string;
  receipt_email_status: ReceiptEmailStatus | null;
  participant_id: string;
  participant_name: string;
  work_email: string;
  organization_name: string;
  organization_code?: string;
  sector_name: string;
  status: string;
  operator_name: string;
  created_at: string;
};
export type ReceiptEmailStatus = 'pending' | 'sending' | 'sent' | 'failed' | 'unavailable';
export type EffectiveStatus =
  | 'account_blocked'
  | 'active'
  | 'pending'
  | 'scheduled'
  | 'expired'
  | 'revoked'
  | 'person_inactive'
  | 'identity_inactive'
  | 'organization_inactive'
  | 'sector_inactive';
export type Grant = Membership & {
  person_id: string;
  full_name: string;
  status: 'pending' | 'active' | 'revoked';
  effective_status: EffectiveStatus;
  valid_from: string;
  created_at: string;
  approver_name: string | null;
  person_active: boolean;
  identity_active: boolean;
};
export type Audit = {
  id: string;
  action: string;
  actor_name: string | null;
  person_name: string | null;
  organization_name: string | null;
  details: Record<string, unknown>;
  resource_type: string;
  resource_id: string;
  created_at: string;
};
export type Page<T> = { items: T[]; nextOffset: number | null };
export type AccessAccount = {
  access_status: AccessStatus;
  access_profiles: AccessProfile[];
  google_email: string | null;
  password_email?: string | null;
  institutional_email?: string | null;
  login_methods?: ('institutional' | 'google' | 'password' | 'development')[];
  invitation_pending?: boolean;
  google_last_login_at: string | null;
  person_id: string;
  full_name: string;
  status: 'active' | 'blocked';
  person_active: boolean;
  identity_active: boolean;
  valid_memberships: number;
  active_sessions: number;
  created_at: string;
  status_changed_at: string;
  changed_by_name: string | null;
  change_reason: string;
  last_login_at?: string | null;
  custom_profile_id?: string | null;
  custom_profile_name?: string | null;
  module_overrides?: {
    eventos?: boolean;
    checkin?: boolean;
    orgaos?: boolean;
    doe?: boolean;
    acessos?: boolean;
    stakeholder?: boolean;
  } | null;
  organization_code?: string | null;
  organization_name?: string | null;
  stakeholder_monitored?: boolean;
};
export type AccountDetails = AccessAccount & {
  duplicate_login_email?: boolean;
  consolidation?: {
    sourceId: string;
    sourceName: string;
    targetId: string;
    targetName: string;
    email: string;
    keepId: string | null;
    sourceData: string[];
    targetData: string[];
    blocked: string | null;
  } | null;
  identities?: { id: string; issuer: string; subject: string; active: boolean }[];
};

export type AccessProfile = 'common' | 'sector_manager' | 'nsi_manager' | 'grgd' | 'admin';
export type AccessStatus = 'enabled' | 'no_account' | 'blocked' | 'unavailable';
export type ProfileProposal = {
  profile: AccessProfile;
  organizationId: string | null;
  sectorId: string | null;
  validUntil: string | null;
  designation: 'titular' | 'substituto' | null;
};
export type ProfileState = {
  version: string;
  account: {
    person_id: string;
    full_name: string;
    status: string;
    person_active: boolean;
    access_status: AccessStatus;
    access_profiles: AccessProfile[];
  };
  memberships: (Membership & {
    status: string;
    valid_from: string;
    approved_by: string | null;
    organization_active: boolean;
    sector_active: boolean | null;
    manager_designation: string | null;
  })[];
};
export type AccessReview = {
  proposal_organization_name: string | null;
  proposal_sector_name: string | null;
  applied_organization_name: string | null;
  applied_sector_name: string | null;
  id: string;
  person_id: string;
  full_name: string;
  requested_by: string;
  requester_name: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  before_data: ProfileState;
  proposed_data: ProfileProposal;
  applied_data: ProfileProposal | null;
  created_at: string;
  reviewed_at: string | null;
  reviewer_name: string | null;
  review_reason: string | null;
};

export type AccessSession = {
  id: string;
  created_at: string;
  expires_at: string;
  authenticated_at: string | null;
  organization_name: string | null;
  role: Membership['role'] | null;
  is_current: boolean;
};
