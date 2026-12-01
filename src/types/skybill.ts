export interface ProviderSettings {
  id: number;
  renderingProviderName: string;
  practiceName: string;
  npi: string;
  groupNpi: string;
  tin: string;
  address: string;
  phone: string;
  email: string;
  portalUrl: string;
  googleVoiceNumber: string;
  defaultRateTrack: 'therapy_65' | 'med_mgmt_60';
  therapyHourlyRate: number;
  medMgmtPayoutPercent: number;
  sharefileUsername?: string;
  sharefileFolder?: string;
  updatedAt: string;
}

export interface AuthorizedServiceRange {
  codeLow: string;
  codeHigh: string;
  description: string;
  qty: number;
  unitType: string;
}

export interface Patient {
  id: number;
  fullName: string;
  dob: string;
  phone: string;
  email: string;
  sponsorName: string;
  sponsorSsnLast4: string;
  dodId: string;
  dbnId: string;
  insurancePlan: string;
  groupNumber: string;
  primaryIcd10: string;
  primaryDxDesc: string;
  secondaryIcd10: string;
  clinicalNotes: string;
  referralPdfUrl: string;
  referralFilename: string;
  createdAt: string;
  updatedAt: string;
  authorizationsCount?: number;
  activeAuthNumber?: string | null;
  activeAuthValidTo?: string | null;
  visitsRemaining?: number | null;
  nextAppointmentDate?: string | null;
}

export interface Authorization {
  id: number;
  patientId: number;
  patientName?: string;
  triwestRefNumber: string;
  utn: string;
  mtfOrderNumber: string;
  dmisCode: string;
  dmisName: string;
  requestingProvider: string;
  requestingNpi: string;
  mtfPhone: string;
  mtfFax: string;
  validFrom: string;
  validTo: string;
  location: string;
  status: string;
  visitType: string;
  authorizedServices: AuthorizedServiceRange[];
  visitsAuthorized: number;
  visitsUsed: number;
  sourcePdfUrl: string;
  createdAt: string;
}

export interface Appointment {
  id: number;
  patientId: number;
  patientName?: string;
  patientPhone?: string;
  patientDbn?: string;
  patientPrimaryIcd10?: string;
  authorizationId: number | null;
  authNumber?: string | null;
  appointmentDate: string;
  appointmentTime: string;
  serviceType: string;
  cptCode: string;
  telehealth: boolean;
  status: 'scheduled' | 'completed' | 'cancelled' | 'billed';
  source: 'schedulevet_gmail' | 'schedulevet_outlook' | 'schedulevet_pdf' | 'manual';
  emailMessageId: string;
  attachmentFilename: string;
  attachmentUrl: string;
  reminderSentAt: string | null;
  notes: string;
  createdAt: string;
}

export interface ClaimLineItem {
  id?: number;
  claimId?: number;
  appointmentId?: number | null;
  serviceDate: string;
  cptCode: string;
  modifier: string;
  dxPointer: string;
  cmsRate: number;
  chargeAmount: number;
  payoutAmount: number;
  telehealth: boolean;
  units: number;
  description: string;
}

export interface Dsm5CodeEntry {
  id?: number;
  code: string;
  dsm5Label: string;
  category: string;
  modality: string;
  measurementTool: string;
  defaultFrequency: string;
  coreGoals: string[];
  coreInterventions: string[];
  dischargeCriteria: string;
  isCustom?: boolean;
}

export interface TreatmentPlanPhase {
  sessionRange: string;
  phaseTitle: string;
  focus: string;
}

export interface ClaimTreatmentPlan {
  slot: 'A' | 'B' | 'C' | 'D';
  dsm5Code: string;
  dsm5Label: string;
  category: string;
  authorizedAppointments: number;
  frequency: string;
  modality: string;
  measurementTool: string;
  primaryGoal: string;
  objectives: string[];
  sessionPhases: TreatmentPlanPhase[];
  dischargeCriteria: string;
}

export interface Claim {
  id: number;
  claimNumber: string;
  patientId: number;
  patientName?: string;
  patientDob?: string;
  patientInsurance?: string;
  patientDbn?: string;
  patientSponsorSsn?: string;
  authorizationId: number | null;
  authorizedAppointments: number;
  rateTrack: 'therapy_65' | 'med_mgmt_60';
  renderingProvider: string;
  practiceName: string;
  npi: string;
  tin: string;
  providerAddress: string;
  providerPhone: string;
  groupNumber: string;
  authNumber: string;
  primaryIcd10: string;
  secondaryIcd10: string;
  additionalIcd101: string;
  additionalIcd102: string;
  treatmentPlans: ClaimTreatmentPlan[];
  treatmentProgress: string;
  providerSignature: string;
  certificationDate: string;
  notes: string;
  totalBilled: number;
  estimatedPayout: number;
  status: 'draft' | 'ready' | 'submitted' | 'paid' | 'denied';
  portalSyncStatus: 'not_synced' | 'queued' | 'synced' | 'needs_review';
  portalClaimRef: string;
  portalSyncedAt: string | null;
  sharefileUploadStatus?: 'not_uploaded' | 'uploaded' | 'failed';
  sharefileRemotePath?: string;
  sharefileUploadedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  lineItems: ClaimLineItem[];
}

export interface RateSheetEntry {
  id: number;
  cptCode: string;
  description: string;
  category: 'med_mgmt' | 'therapy';
  cmsNonFacilityFee: number;
  payoutPercent: number;
  providerPayout: number;
  effectiveDate: string;
}

export interface EmailSyncLog {
  id: number;
  provider: 'gmail' | 'outlook' | 'pdf_import';
  messageId: string;
  subject: string;
  sender: string;
  receivedAt: string;
  patientsParsed: number;
  rawSummary: string;
  attachmentNames: string[];
  syncedAt: string;
}

export interface GoogleVoiceAccount {
  id: number;
  ownerUid: string;
  accountEmail: string;
  accountLabel: string;
  phoneNumber: string;
  googleUid: string;
  verifiedViaGoogle: boolean;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CommunicationLog {
  id: number;
  patientId: number;
  patientName?: string;
  appointmentId: number | null;
  channel: 'voice_call' | 'sms';
  phoneNumber: string;
  voiceAccountEmail?: string;
  voiceAccountNumber?: string;
  messageBody: string;
  status: 'launched_gv' | 'sent' | 'completed';
  createdAt: string;
}

export interface ParsedReferralResult {
  beneficiaryName: string;
  dob: string;
  phone: string;
  sponsorName: string;
  sponsorSsnLast4: string;
  dodId: string;
  dbnId: string;
  insurancePlan: string;
  triwestRefNumber: string;
  utn: string;
  mtfOrderNumber: string;
  dmisCode: string;
  dmisName: string;
  requestingProvider: string;
  requestingNpi: string;
  mtfPhone: string;
  mtfFax: string;
  validFrom: string;
  validTo: string;
  location: string;
  status: string;
  visitType: string;
  primaryIcd10: string;
  primaryDxDesc: string;
  clinicalNotes: string;
  authorizedServices: AuthorizedServiceRange[];
}

export interface ParsedScheduleVetEntry {
  patientName: string;
  appointmentDate: string;
  appointmentDateRaw: string;
  attachmentFilename: string;
}

export interface GmailAttachmentMeta {
  filename: string;
  attachmentId: string;
  mimeType: string;
  size: number;
}

export interface GmailScheduleVetMessage {
  messageId: string;
  threadId: string;
  subject: string;
  sender: string;
  receivedAt: string;
  snippet: string;
  bodyText: string;
  entries: ParsedScheduleVetEntry[];
  attachments: GmailAttachmentMeta[];
  alreadyImported: boolean;
}

export interface DashboardSummary {
  totalPatients: number;
  activeAuthorizations: number;
  upcomingAppointments: number;
  readyClaimsCount: number;
  submittedClaimsCount: number;
  totalBilledAmount: number;
  estimatedPayoutAmount: number;
  remindersSentCount: number;
}
