import fs from 'fs';
import { DatabaseSync } from 'node:sqlite';
import path from 'path';
import {
  DEFAULT_DSM5_CATALOG,
  generateBasicTreatmentPlan,
  normalizeDsm5Code,
} from '../shared/dsm5Catalog.ts';
import type {
  Appointment,
  Authorization,
  AuthorizedServiceRange,
  Claim,
  ClaimLineItem,
  ClaimTreatmentPlan,
  CommunicationLog,
  DashboardSummary,
  Dsm5CodeEntry,
  EmailSyncLog,
  GoogleVoiceAccount,
  Patient,
  ProviderSettings,
  RateSheetEntry,
} from '../types/skybill.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'skybill.db');
const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

function runTransaction<T>(fn: () => T): T {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// Initialize relational schema
db.exec(`
  CREATE TABLE IF NOT EXISTS provider_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    rendering_provider_name TEXT NOT NULL,
    practice_name TEXT NOT NULL,
    npi TEXT NOT NULL,
    group_npi TEXT NOT NULL DEFAULT '',
    tin TEXT NOT NULL,
    address TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT NOT NULL DEFAULT '',
    portal_url TEXT NOT NULL,
    google_voice_number TEXT NOT NULL DEFAULT '',
    default_rate_track TEXT NOT NULL DEFAULT 'therapy_65',
    therapy_hourly_rate REAL NOT NULL DEFAULT 65.00,
    med_mgmt_payout_percent REAL NOT NULL DEFAULT 60.0,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS rate_sheet (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cpt_code TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('med_mgmt', 'therapy')),
    cms_non_facility_fee REAL NOT NULL,
    payout_percent REAL NOT NULL,
    provider_payout REAL NOT NULL,
    effective_date TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS patients (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    full_name TEXT NOT NULL,
    dob TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    sponsor_name TEXT NOT NULL DEFAULT '',
    sponsor_ssn_last4 TEXT NOT NULL DEFAULT '',
    dod_id TEXT NOT NULL DEFAULT '',
    dbn_id TEXT NOT NULL DEFAULT '',
    insurance_plan TEXT NOT NULL DEFAULT 'TRICARE West',
    group_number TEXT NOT NULL DEFAULT '',
    primary_icd10 TEXT NOT NULL DEFAULT '',
    primary_dx_desc TEXT NOT NULL DEFAULT '',
    secondary_icd10 TEXT NOT NULL DEFAULT '',
    clinical_notes TEXT NOT NULL DEFAULT '',
    referral_pdf_url TEXT NOT NULL DEFAULT '',
    referral_filename TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS authorizations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    triwest_ref_number TEXT NOT NULL DEFAULT '',
    utn TEXT NOT NULL DEFAULT '',
    mtf_order_number TEXT NOT NULL DEFAULT '',
    dmis_code TEXT NOT NULL DEFAULT '',
    dmis_name TEXT NOT NULL DEFAULT '',
    requesting_provider TEXT NOT NULL DEFAULT '',
    requesting_npi TEXT NOT NULL DEFAULT '',
    mtf_phone TEXT NOT NULL DEFAULT '',
    mtf_fax TEXT NOT NULL DEFAULT '',
    valid_from TEXT NOT NULL DEFAULT '',
    valid_to TEXT NOT NULL DEFAULT '',
    location TEXT NOT NULL DEFAULT 'Office',
    status TEXT NOT NULL DEFAULT 'Approved',
    visit_type TEXT NOT NULL DEFAULT 'EVALUATE AND TREAT',
    authorized_services_json TEXT NOT NULL DEFAULT '[]',
    visits_authorized INTEGER NOT NULL DEFAULT 0,
    visits_used INTEGER NOT NULL DEFAULT 0,
    source_pdf_url TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS appointments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    authorization_id INTEGER REFERENCES authorizations(id) ON DELETE SET NULL,
    appointment_date TEXT NOT NULL,
    appointment_time TEXT NOT NULL DEFAULT '09:00',
    service_type TEXT NOT NULL DEFAULT 'Psychotherapy',
    cpt_code TEXT NOT NULL DEFAULT '90834',
    telehealth INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'completed', 'cancelled', 'billed')),
    source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('schedulevet_gmail', 'schedulevet_outlook', 'schedulevet_pdf', 'manual')),
    email_message_id TEXT NOT NULL DEFAULT '',
    attachment_filename TEXT NOT NULL DEFAULT '',
    attachment_url TEXT NOT NULL DEFAULT '',
    reminder_sent_at TEXT,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS claims (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    claim_number TEXT NOT NULL UNIQUE,
    patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    authorization_id INTEGER REFERENCES authorizations(id) ON DELETE SET NULL,
    rate_track TEXT NOT NULL DEFAULT 'therapy_65' CHECK (rate_track IN ('therapy_65', 'med_mgmt_60')),
    rendering_provider TEXT NOT NULL,
    practice_name TEXT NOT NULL,
    npi TEXT NOT NULL,
    tin TEXT NOT NULL,
    provider_address TEXT NOT NULL,
    provider_phone TEXT NOT NULL,
    group_number TEXT NOT NULL DEFAULT '',
    auth_number TEXT NOT NULL DEFAULT '',
    primary_icd10 TEXT NOT NULL DEFAULT '',
    secondary_icd10 TEXT NOT NULL DEFAULT '',
    additional_icd10_1 TEXT NOT NULL DEFAULT '',
    additional_icd10_2 TEXT NOT NULL DEFAULT '',
    treatment_progress TEXT NOT NULL DEFAULT '',
    provider_signature TEXT NOT NULL DEFAULT '',
    certification_date TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    total_billed REAL NOT NULL DEFAULT 0,
    estimated_payout REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'ready', 'submitted', 'paid', 'denied')),
    portal_sync_status TEXT NOT NULL DEFAULT 'not_synced' CHECK (portal_sync_status IN ('not_synced', 'queued', 'synced', 'needs_review')),
    portal_claim_ref TEXT NOT NULL DEFAULT '',
    portal_synced_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS claim_line_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    claim_id INTEGER NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
    appointment_id INTEGER REFERENCES appointments(id) ON DELETE SET NULL,
    service_date TEXT NOT NULL,
    cpt_code TEXT NOT NULL,
    modifier TEXT NOT NULL DEFAULT '95',
    dx_pointer TEXT NOT NULL DEFAULT 'A',
    cms_rate REAL NOT NULL DEFAULT 0,
    charge_amount REAL NOT NULL DEFAULT 0,
    payout_amount REAL NOT NULL DEFAULT 0,
    telehealth INTEGER NOT NULL DEFAULT 1,
    units INTEGER NOT NULL DEFAULT 1,
    description TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS email_sync_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    provider TEXT NOT NULL CHECK (provider IN ('gmail', 'outlook', 'pdf_import')),
    message_id TEXT NOT NULL,
    subject TEXT NOT NULL,
    sender TEXT NOT NULL,
    received_at TEXT NOT NULL,
    patients_parsed INTEGER NOT NULL DEFAULT 0,
    raw_summary TEXT NOT NULL DEFAULT '',
    attachment_names_json TEXT NOT NULL DEFAULT '[]',
    synced_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS communications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    appointment_id INTEGER REFERENCES appointments(id) ON DELETE SET NULL,
    channel TEXT NOT NULL CHECK (channel IN ('voice_call', 'sms')),
    phone_number TEXT NOT NULL,
    message_body TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'launched_gv' CHECK (status IN ('launched_gv', 'sent', 'completed')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS dsm5_codes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    dsm5_label TEXT NOT NULL,
    category TEXT NOT NULL,
    modality TEXT NOT NULL,
    measurement_tool TEXT NOT NULL,
    default_frequency TEXT NOT NULL,
    core_goals_json TEXT NOT NULL DEFAULT '[]',
    core_interventions_json TEXT NOT NULL DEFAULT '[]',
    discharge_criteria TEXT NOT NULL DEFAULT '',
    is_custom INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS google_voice_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_uid TEXT NOT NULL,
    account_email TEXT NOT NULL,
    account_label TEXT NOT NULL DEFAULT '',
    phone_number TEXT NOT NULL DEFAULT '',
    google_uid TEXT NOT NULL DEFAULT '',
    verified_via_google INTEGER NOT NULL DEFAULT 0,
    is_default INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(owner_uid, account_email)
  );

  CREATE INDEX IF NOT EXISTS idx_authorizations_patient ON authorizations(patient_id);
  CREATE INDEX IF NOT EXISTS idx_appointments_patient ON appointments(patient_id);
  CREATE INDEX IF NOT EXISTS idx_appointments_date ON appointments(appointment_date);
  CREATE INDEX IF NOT EXISTS idx_claims_patient ON claims(patient_id);
  CREATE INDEX IF NOT EXISTS idx_claim_lines_claim ON claim_line_items(claim_id);
  CREATE INDEX IF NOT EXISTS idx_comms_patient ON communications(patient_id);
  CREATE INDEX IF NOT EXISTS idx_dsm5_category ON dsm5_codes(category);
  CREATE INDEX IF NOT EXISTS idx_gv_accounts_owner ON google_voice_accounts(owner_uid);
`);

// Safe incremental schema migrations for existing SQLite files
function ensureClaimColumns() {
  const claimCols = db.prepare('PRAGMA table_info(claims)').all() as Array<{ name: string }>;
  const claimNames = new Set(claimCols.map((c) => c.name));
  if (!claimNames.has('authorized_appointments')) {
    db.exec('ALTER TABLE claims ADD COLUMN authorized_appointments INTEGER NOT NULL DEFAULT 0');
  }
  if (!claimNames.has('treatment_plans_json')) {
    db.exec("ALTER TABLE claims ADD COLUMN treatment_plans_json TEXT NOT NULL DEFAULT '[]'");
  }
  if (!claimNames.has('sharefile_upload_status')) {
    db.exec("ALTER TABLE claims ADD COLUMN sharefile_upload_status TEXT NOT NULL DEFAULT 'not_uploaded'");
  }
  if (!claimNames.has('sharefile_remote_path')) {
    db.exec("ALTER TABLE claims ADD COLUMN sharefile_remote_path TEXT NOT NULL DEFAULT ''");
  }
  if (!claimNames.has('sharefile_uploaded_at')) {
    db.exec('ALTER TABLE claims ADD COLUMN sharefile_uploaded_at TEXT');
  }

  const settingCols = db.prepare('PRAGMA table_info(provider_settings)').all() as Array<{ name: string }>;
  const settingNames = new Set(settingCols.map((c) => c.name));
  if (!settingNames.has('sharefile_username')) {
    db.exec("ALTER TABLE provider_settings ADD COLUMN sharefile_username TEXT NOT NULL DEFAULT 'u56f28bf6f'");
  }
  if (!settingNames.has('sharefile_folder')) {
    db.exec("ALTER TABLE provider_settings ADD COLUMN sharefile_folder TEXT NOT NULL DEFAULT '/'");
  }

  const commCols = db.prepare('PRAGMA table_info(communications)').all() as Array<{ name: string }>;
  const commNames = new Set(commCols.map((c) => c.name));
  if (!commNames.has('voice_account_email')) {
    db.exec("ALTER TABLE communications ADD COLUMN voice_account_email TEXT NOT NULL DEFAULT ''");
  }
  if (!commNames.has('voice_account_number')) {
    db.exec("ALTER TABLE communications ADD COLUMN voice_account_number TEXT NOT NULL DEFAULT ''");
  }
}
ensureClaimColumns();

function seedInitialData() {
  // 1. Provider settings (Dr. Jason Smith — Sky Therapist MSO LLC)
  const settingsCount = db.prepare('SELECT COUNT(*) as c FROM provider_settings').get() as { c: number };
  if (settingsCount.c === 0) {
    db.prepare(`
      INSERT INTO provider_settings (
        id, rendering_provider_name, practice_name, npi, group_npi, tin,
        address, phone, email, portal_url, google_voice_number,
        default_rate_track, therapy_hourly_rate, med_mgmt_payout_percent
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'Dr. Jason Smith, PsyD',
      'Sky Therapist MSO LLC',
      '1689363368',
      '1508581661 ; 1689363368',
      '923614318',
      '5960 South Land Park Drive, Sacramento, CA 95822',
      '463-666-0887',
      'psychologistdr.jasonsmith@outlook.com',
      'https://portal.skytherapist.io',
      '463-666-0887',
      'therapy_65',
      65.0,
      60.0
    );
  }

  // 2. September 2026 TRICARE Med Management (60% CMS) & Therapy ($65/hr) Rate Sheet
  const rateCount = db.prepare('SELECT COUNT(*) as c FROM rate_sheet').get() as { c: number };
  if (rateCount.c === 0) {
    const medMgmtRates: Array<[string, string, number]> = [
      ['99202', 'New Office/Outpatient Visit (15-29 mins)', 91.48],
      ['99203', 'New Office/Outpatient Visit (30-44 mins)', 129.60],
      ['99204', 'New Office/Outpatient Visit (45-59 mins)', 195.30],
      ['99205', 'New Office/Outpatient Visit (60-74 mins)', 244.14],
      ['99211', 'Established Office/Outpatient Visit (5 mins)', 27.63],
      ['99212', 'Established Office/Outpatient Visit (10-19 mins)', 54.37],
      ['99213', 'Established Office/Outpatient Visit (20-29 mins)', 88.51],
      ['99214', 'Established Office/Outpatient Visit (30-39 mins)', 130.07],
      ['99215', 'Established Office/Outpatient Visit (40 mins)', 174.05],
      ['90792', 'Psych Diagnostic Evaluation With Medical Services (20-90 mins)', 169.75],
      ['90832', 'Psychotherapy (30 minutes)', 73.32],
      ['90833', 'Psychotherapy with Patient E/M (30 minutes)', 76.52],
      ['90834', 'Psychotherapy (45 minutes)', 97.96],
      ['90836', 'Psychotherapy with Patient E/M (45 minutes)', 96.64],
      ['90837', 'Psychotherapy with Patient (60 minutes)', 146.77],
      ['90838', 'Psychotherapy with Patient E/M (60 minutes)', 127.76],
    ];

    const therapyRates: Array<[string, string, number, number]> = [
      ['90791', 'Psychiatric Diagnostic Evaluation (Therapy Track - 45 min + 15 min paperwork)', 65.00, 65.00],
      ['90853', 'Group Psychotherapy (Therapy Track)', 65.00, 65.00],
      ['90785', 'Interactive Complexity Add-on (Use with primary CPT)', 15.00, 15.00],
    ];

    const insertRate = db.prepare(`
      INSERT INTO rate_sheet (
        cpt_code, description, category, cms_non_facility_fee,
        payout_percent, provider_payout, effective_date
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    runTransaction(() => {
      for (const [code, desc, fee] of medMgmtRates) {
        const payout = Math.round(fee * 0.6 * 100) / 100;
        insertRate.run(code, desc, 'med_mgmt', fee, 60.0, payout, '2026-09-01');
      }
      for (const [code, desc, fee, payout] of therapyRates) {
        insertRate.run(code, desc, 'therapy', fee, 100.0, payout, '2026-09-01');
      }
    });
  }

  // 3. Seed records directly from the user's attached TriWest Referral & ScheduleVet Email PDFs
  const patientCount = db.prepare('SELECT COUNT(*) as c FROM patients').get() as { c: number };
  if (patientCount.c === 0) {
    runTransaction(() => {
      // Patient 1: ERNESTO ACEBO (from attached R._ACEBO_Patient_Referral_39e7c284.pdf)
      const p1 = db.prepare(`
        INSERT INTO patients (
          full_name, dob, phone, email, sponsor_name, sponsor_ssn_last4,
          dod_id, dbn_id, insurance_plan, group_number, primary_icd10,
          primary_dx_desc, clinical_notes, referral_pdf_url, referral_filename
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        'ERNESTO ACEBO',
        '02/04/1970',
        '925-381-7152',
        '',
        'SELF',
        'XXX-XX-4740',
        '1167290635',
        '00652820300',
        'TRICARE Prime-Active Duty Sponsors',
        'DMIS 0014',
        'R45.82',
        'Worries',
        '56 yo M CCATT nurse with worries and feeling anxious s/p deployment & decreased health & personal losses at home (Behavioral Health). MTF: 0014C-DAVID GRANT MEDICAL CENTER.',
        '/assets/aistudio/R._ACEBO_Patient_Referral_39e7c284.pdf',
        'R. ACEBO.pdf'
      );
      const p1Id = Number(p1.lastInsertRowid);

      const aceboServices: AuthorizedServiceRange[] = [
        { codeLow: '90791', codeHigh: '90792', description: 'Psych diagnostic evaluation / w/med srvcs', qty: 1, unitType: 'Visit' },
        { codeLow: '99202', codeHigh: '99205', description: 'Office O/P new 15-60 min', qty: 1, unitType: 'Visit' },
        { codeLow: '99211', codeHigh: '99215', description: 'Office O/P established', qty: 26, unitType: 'Visits' },
        { codeLow: '90832', codeHigh: '90853', description: 'Psychotherapy 30-60 min / group psychotherapy', qty: 26, unitType: 'Visits' },
        { codeLow: '90785', codeHigh: '90785', description: 'Psychotherapy complex interactive', qty: 26, unitType: 'Visits' },
      ];

      const auth1 = db.prepare(`
        INSERT INTO authorizations (
          patient_id, triwest_ref_number, utn, mtf_order_number, dmis_code, dmis_name,
          requesting_provider, requesting_npi, mtf_phone, mtf_fax,
          valid_from, valid_to, location, status, visit_type,
          authorized_services_json, visits_authorized, visits_used, source_pdf_url
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        p1Id,
        '0012930121',
        'Q10054264508T11699268467',
        '000000731239731',
        '0014',
        '0014C-DAVID GRANT MEDICAL CENTER',
        'PAUL DANDREA',
        '1750381109',
        '707-423-7641',
        '707-423-7535',
        '2026-10-13',
        '2027-04-11',
        'Office',
        'Approved',
        'EVALUATE AND TREAT',
        JSON.stringify(aceboServices),
        27,
        1,
        '/assets/aistudio/R._ACEBO_Patient_Referral_39e7c284.pdf'
      );
      const auth1Id = Number(auth1.lastInsertRowid);

      // Additional patients from attached ScheduleVet email (Appt_Email_e9f233b7.pdf)
      const p2 = db.prepare(`
        INSERT INTO patients (full_name, insurance_plan, referral_filename, clinical_notes)
        VALUES (?, ?, ?, ?)
      `).run('CLINTON JELKS', 'TRICARE West', 'UPDATED C JELKS.pdf', 'Scheduled via ScheduleVet email (10/16/2026). Upload UPDATED C JELKS.pdf to extract full TriWest authorization.');

      const p3 = db.prepare(`
        INSERT INTO patients (full_name, insurance_plan, referral_filename, clinical_notes)
        VALUES (?, ?, ?, ?)
      `).run('ADAM PORRAS', 'TRICARE West', 'UPDATED A PORRAS.pdf', 'Scheduled via ScheduleVet email (10/16/2026). Upload UPDATED A PORRAS.pdf to extract full TriWest authorization.');

      const p4 = db.prepare(`
        INSERT INTO patients (full_name, insurance_plan, referral_filename, clinical_notes)
        VALUES (?, ?, ?, ?)
      `).run('YASMIM QUEIROZ', 'TRICARE West', 'UPDATED Y QUEIROZ.pdf', 'Scheduled via ScheduleVet email (10/16/2026). Upload UPDATED Y QUEIROZ.pdf to extract full TriWest authorization.');

      // Appointments parsed from attached ScheduleVet email (10/21/2026)
      const appt1 = db.prepare(`
        INSERT INTO appointments (
          patient_id, authorization_id, appointment_date, appointment_time,
          service_type, cpt_code, telehealth, status, source,
          email_message_id, attachment_filename, attachment_url, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        p1Id,
        auth1Id,
        '2026-10-21',
        '10:00',
        'Initial Psych Diagnostic Eval',
        '90791',
        1,
        'completed',
        'schedulevet_pdf',
        'seed-schedulevet-2026-10-16',
        'R. ACEBO.pdf',
        '/assets/aistudio/R._ACEBO_Patient_Referral_39e7c284.pdf',
        'Imported from ScheduleVet email sent Fri 10/16/2026 by Jessica Bowden.'
      );
      const appt1Id = Number(appt1.lastInsertRowid);

      const insertScheduledAppt = db.prepare(`
        INSERT INTO appointments (
          patient_id, appointment_date, appointment_time, service_type, cpt_code,
          telehealth, status, source, email_message_id, attachment_filename, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      insertScheduledAppt.run(Number(p2.lastInsertRowid), '2026-10-21', '11:00', 'Psychotherapy (45 min)', '90834', 1, 'scheduled', 'schedulevet_pdf', 'seed-schedulevet-2026-10-16', 'UPDATED C JELKS.pdf', 'Imported from ScheduleVet email (10/16/2026).');
      insertScheduledAppt.run(Number(p3.lastInsertRowid), '2026-10-21', '13:00', 'Psychotherapy (45 min)', '90834', 1, 'scheduled', 'schedulevet_pdf', 'seed-schedulevet-2026-10-16', 'UPDATED A PORRAS.pdf', 'Imported from ScheduleVet email (10/16/2026).');
      insertScheduledAppt.run(Number(p4.lastInsertRowid), '2026-10-21', '14:00', 'Psychotherapy (45 min)', '90834', 1, 'scheduled', 'schedulevet_pdf', 'seed-schedulevet-2026-10-16', 'UPDATED Y QUEIROZ.pdf', 'Imported from ScheduleVet email (10/16/2026).');

      // Seed ScheduleVet email import log
      db.prepare(`
        INSERT INTO email_sync_logs (
          provider, message_id, subject, sender, received_at,
          patients_parsed, raw_summary, attachment_names_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        'pdf_import',
        'seed-schedulevet-2026-10-16',
        'New Skytherapist Appointment',
        'ScheduleVet skytherapist.com <schedulevet@skytherapist.com>',
        '2026-10-16T09:06:00',
        4,
        'ERNESTO ACEBO 10/21 · CLINTON JELKS 10/21 · ADAM PORRAS 10/21 · YASMIM QUEIROZ 10/21',
        JSON.stringify(['R. ACEBO.pdf', 'UPDATED C JELKS.pdf', 'UPDATED A PORRAS.pdf', 'UPDATED Y QUEIROZ.pdf'])
      );

      // Seed a ready-to-export Superbill Claim for Ernesto Acebo
      const claim1 = db.prepare(`
        INSERT INTO claims (
          claim_number, patient_id, authorization_id, rate_track,
          rendering_provider, practice_name, npi, tin, provider_address, provider_phone,
          group_number, auth_number, primary_icd10, secondary_icd10,
          treatment_progress, provider_signature, certification_date, notes,
          total_billed, estimated_payout, status, portal_sync_status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        'SB-2026-0001',
        p1Id,
        auth1Id,
        'therapy_65',
        'Dr. Jason Smith, PsyD',
        'Sky Therapist MSO LLC',
        '1689363368',
        '923614318',
        '5960 South Land Park Drive, Sacramento, CA 95822',
        '463-666-0887',
        'DMIS 0014',
        '0012930121',
        'R45.82',
        '',
        'Completed initial telehealth psychiatric diagnostic evaluation (45 min session + 15 min clinical documentation). Patient presents with post-deployment anxiety and life transition stressors. Initiated CBT treatment plan; weekly 45-min psychotherapy sessions recommended under TriWest Auth #0012930121.',
        'Dr. Jason Smith, PsyD',
        '10/21/2026',
        'UTN: Q10054264508T11699268467 | MTF: 0014C-David Grant Medical Center (Return clinical notes within 10 days per Info Code 76).',
        65.00,
        65.00,
        'ready',
        'not_synced'
      );

      db.prepare(`
        INSERT INTO claim_line_items (
          claim_id, appointment_id, service_date, cpt_code, modifier, dx_pointer,
          cms_rate, charge_amount, payout_amount, telehealth, units, description
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        Number(claim1.lastInsertRowid),
        appt1Id,
        '10/21/2026',
        '90791',
        '95',
        'A',
        65.00,
        65.00,
        65.00,
        1,
        1,
        'Psychiatric Diagnostic Evaluation (Therapy Track $65/hr)'
      );
    });
  }

  // 4. Seed DSM-5 / ICD-10-CM clinical reference catalog
  const dsmCount = db.prepare('SELECT COUNT(*) as c FROM dsm5_codes').get() as { c: number };
  if (dsmCount.c === 0) {
    const insertDsm = db.prepare(`
      INSERT OR IGNORE INTO dsm5_codes (
        code, dsm5_label, category, modality, measurement_tool, default_frequency,
        core_goals_json, core_interventions_json, discharge_criteria, is_custom
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
    `);
    runTransaction(() => {
      for (const entry of DEFAULT_DSM5_CATALOG) {
        insertDsm.run(
          entry.code,
          entry.dsm5Label,
          entry.category,
          entry.modality,
          entry.measurementTool,
          entry.defaultFrequency,
          JSON.stringify(entry.coreGoals),
          JSON.stringify(entry.coreInterventions),
          entry.dischargeCriteria
        );
      }
    });
  }

  // 5. Backfill authorized_appointments & per-DSM-5 treatment plans for existing claims missing them
  const existingClaims = db.prepare(`
    SELECT c.id, c.authorization_id, c.patient_id, c.authorized_appointments, c.treatment_plans_json,
           c.primary_icd10, c.secondary_icd10, c.additional_icd10_1, c.additional_icd10_2,
           COALESCE(a.visits_authorized, (SELECT visits_authorized FROM authorizations WHERE patient_id = c.patient_id ORDER BY id DESC LIMIT 1), 12) as resolved_visits
    FROM claims c
    LEFT JOIN authorizations a ON a.id = c.authorization_id
  `).all() as Array<any>;

  for (const row of existingClaims) {
    let parsedPlans: ClaimTreatmentPlan[] = [];
    try {
      parsedPlans = JSON.parse(row.treatment_plans_json || '[]');
    } catch {
      parsedPlans = [];
    }
    const visits = Number(row.authorized_appointments || 0) > 0
      ? Number(row.authorized_appointments)
      : Math.max(1, Number(row.resolved_visits || 12));

    const rawSlots: Array<{ slot: 'A' | 'B' | 'C' | 'D'; code: string }> = [
      { slot: 'A', code: String(row.primary_icd10 || '').trim() },
      { slot: 'B', code: String(row.secondary_icd10 || '').trim() },
      { slot: 'C', code: String(row.additional_icd10_1 || '').trim() },
      { slot: 'D', code: String(row.additional_icd10_2 || '').trim() },
    ];
    const slots = rawSlots.filter((s) => Boolean(s.code));

    if (parsedPlans.length === 0 && slots.length > 0) {
      const generated = slots.map((s) =>
        generateBasicTreatmentPlan({
          slot: s.slot,
          code: s.code,
          authorizedAppointments: visits,
        })
      );
      db.prepare(
        'UPDATE claims SET authorized_appointments = ?, treatment_plans_json = ? WHERE id = ?'
      ).run(visits, JSON.stringify(generated), row.id);
    } else if (Number(row.authorized_appointments || 0) === 0 && visits > 0) {
      db.prepare('UPDATE claims SET authorized_appointments = ? WHERE id = ?').run(visits, row.id);
    }
  }
}

seedInitialData();

// Helper mappers
function mapProviderSettings(row: any): ProviderSettings {
  return {
    id: row.id,
    renderingProviderName: row.rendering_provider_name,
    practiceName: row.practice_name,
    npi: row.npi,
    groupNpi: row.group_npi,
    tin: row.tin,
    address: row.address,
    phone: row.phone,
    email: row.email,
    portalUrl: row.portal_url,
    googleVoiceNumber: row.google_voice_number,
    defaultRateTrack: row.default_rate_track,
    therapyHourlyRate: Number(row.therapy_hourly_rate),
    medMgmtPayoutPercent: Number(row.med_mgmt_payout_percent),
    sharefileUsername: row.sharefile_username || 'u56f28bf6f',
    sharefileFolder: row.sharefile_folder || '/',
    updatedAt: row.updated_at,
  };
}

function mapPatient(row: any): Patient {
  return {
    id: row.id,
    fullName: row.full_name,
    dob: row.dob,
    phone: row.phone,
    email: row.email,
    sponsorName: row.sponsor_name,
    sponsorSsnLast4: row.sponsor_ssn_last4,
    dodId: row.dod_id,
    dbnId: row.dbn_id,
    insurancePlan: row.insurance_plan,
    groupNumber: row.group_number,
    primaryIcd10: row.primary_icd10,
    primaryDxDesc: row.primary_dx_desc,
    secondaryIcd10: row.secondary_icd10,
    clinicalNotes: row.clinical_notes,
    referralPdfUrl: row.referral_pdf_url,
    referralFilename: row.referral_filename,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    authorizationsCount: row.authorizations_count !== undefined ? Number(row.authorizations_count) : undefined,
    activeAuthNumber: row.active_auth_number ?? null,
    activeAuthValidTo: row.active_auth_valid_to ?? null,
    visitsRemaining: row.visits_remaining !== undefined && row.visits_remaining !== null ? Number(row.visits_remaining) : null,
    nextAppointmentDate: row.next_appointment_date ?? null,
  };
}

function mapAuthorization(row: any): Authorization {
  let services: AuthorizedServiceRange[] = [];
  try {
    services = JSON.parse(row.authorized_services_json || '[]');
  } catch {
    services = [];
  }
  return {
    id: row.id,
    patientId: row.patient_id,
    patientName: row.patient_name,
    triwestRefNumber: row.triwest_ref_number,
    utn: row.utn,
    mtfOrderNumber: row.mtf_order_number,
    dmisCode: row.dmis_code,
    dmisName: row.dmis_name,
    requestingProvider: row.requesting_provider,
    requestingNpi: row.requesting_npi,
    mtfPhone: row.mtf_phone,
    mtfFax: row.mtf_fax,
    validFrom: row.valid_from,
    validTo: row.valid_to,
    location: row.location,
    status: row.status,
    visitType: row.visit_type,
    authorizedServices: services,
    visitsAuthorized: Number(row.visits_authorized || 0),
    visitsUsed: Number(row.visits_used || 0),
    sourcePdfUrl: row.source_pdf_url,
    createdAt: row.created_at,
  };
}

function mapAppointment(row: any): Appointment {
  return {
    id: row.id,
    patientId: row.patient_id,
    patientName: row.patient_name,
    patientPhone: row.patient_phone,
    patientDbn: row.patient_dbn,
    patientPrimaryIcd10: row.patient_primary_icd10,
    authorizationId: row.authorization_id ?? null,
    authNumber: row.auth_number ?? null,
    appointmentDate: row.appointment_date,
    appointmentTime: row.appointment_time,
    serviceType: row.service_type,
    cptCode: row.cpt_code,
    telehealth: Boolean(row.telehealth),
    status: row.status,
    source: row.source,
    emailMessageId: row.email_message_id,
    attachmentFilename: row.attachment_filename,
    attachmentUrl: row.attachment_url,
    reminderSentAt: row.reminder_sent_at ?? null,
    notes: row.notes,
    createdAt: row.created_at,
  };
}

function mapClaimLineItem(row: any): ClaimLineItem {
  return {
    id: row.id,
    claimId: row.claim_id,
    appointmentId: row.appointment_id ?? null,
    serviceDate: row.service_date,
    cptCode: row.cpt_code,
    modifier: row.modifier,
    dxPointer: row.dx_pointer,
    cmsRate: Number(row.cms_rate),
    chargeAmount: Number(row.charge_amount),
    payoutAmount: Number(row.payout_amount),
    telehealth: Boolean(row.telehealth),
    units: Number(row.units),
    description: row.description,
  };
}

function mapClaim(row: any, lineItems: ClaimLineItem[]): Claim {
  let treatmentPlans: ClaimTreatmentPlan[] = [];
  try {
    const parsed = JSON.parse(row.treatment_plans_json || '[]');
    if (Array.isArray(parsed)) treatmentPlans = parsed;
  } catch {
    treatmentPlans = [];
  }
  return {
    id: row.id,
    claimNumber: row.claim_number,
    patientId: row.patient_id,
    patientName: row.patient_name,
    patientDob: row.patient_dob,
    patientInsurance: row.patient_insurance,
    patientDbn: row.patient_dbn,
    patientSponsorSsn: row.patient_sponsor_ssn,
    authorizationId: row.authorization_id ?? null,
    authorizedAppointments: Number(row.authorized_appointments || 0),
    rateTrack: row.rate_track,
    renderingProvider: row.rendering_provider,
    practiceName: row.practice_name,
    npi: row.npi,
    tin: row.tin,
    providerAddress: row.provider_address,
    providerPhone: row.provider_phone,
    groupNumber: row.group_number,
    authNumber: row.auth_number,
    primaryIcd10: row.primary_icd10,
    secondaryIcd10: row.secondary_icd10,
    additionalIcd101: row.additional_icd10_1,
    additionalIcd102: row.additional_icd10_2,
    treatmentPlans,
    treatmentProgress: row.treatment_progress,
    providerSignature: row.provider_signature,
    certificationDate: row.certification_date,
    notes: row.notes,
    totalBilled: Number(row.total_billed),
    estimatedPayout: Number(row.estimated_payout),
    status: row.status,
    portalSyncStatus: row.portal_sync_status,
    portalClaimRef: row.portal_claim_ref,
    portalSyncedAt: row.portal_synced_at ?? null,
    sharefileUploadStatus: row.sharefile_upload_status || 'not_uploaded',
    sharefileRemotePath: row.sharefile_remote_path || '',
    sharefileUploadedAt: row.sharefile_uploaded_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lineItems,
  };
}

// Repository functions (strictly parameterized queries)
export function getProviderSettings(): ProviderSettings {
  const row = db.prepare('SELECT * FROM provider_settings WHERE id = 1').get();
  return mapProviderSettings(row);
}

export function updateProviderSettings(input: Partial<ProviderSettings>): ProviderSettings {
  const current = getProviderSettings();
  db.prepare(`
    UPDATE provider_settings SET
      rendering_provider_name = ?,
      practice_name = ?,
      npi = ?,
      group_npi = ?,
      tin = ?,
      address = ?,
      phone = ?,
      email = ?,
      portal_url = ?,
      google_voice_number = ?,
      default_rate_track = ?,
      therapy_hourly_rate = ?,
      med_mgmt_payout_percent = ?,
      sharefile_username = ?,
      sharefile_folder = ?,
      updated_at = datetime('now')
    WHERE id = 1
  `).run(
    input.renderingProviderName ?? current.renderingProviderName,
    input.practiceName ?? current.practiceName,
    input.npi ?? current.npi,
    input.groupNpi ?? current.groupNpi,
    input.tin ?? current.tin,
    input.address ?? current.address,
    input.phone ?? current.phone,
    input.email ?? current.email,
    input.portalUrl ?? current.portalUrl,
    input.googleVoiceNumber ?? current.googleVoiceNumber,
    input.defaultRateTrack ?? current.defaultRateTrack,
    input.therapyHourlyRate ?? current.therapyHourlyRate,
    input.medMgmtPayoutPercent ?? current.medMgmtPayoutPercent,
    input.sharefileUsername ?? current.sharefileUsername ?? 'u56f28bf6f',
    input.sharefileFolder ?? current.sharefileFolder ?? '/'
  );
  return getProviderSettings();
}

export function getRateSheet(): RateSheetEntry[] {
  const rows = db.prepare('SELECT * FROM rate_sheet ORDER BY category ASC, cpt_code ASC').all();
  return rows.map((r: any) => ({
    id: r.id,
    cptCode: r.cpt_code,
    description: r.description,
    category: r.category,
    cmsNonFacilityFee: Number(r.cms_non_facility_fee),
    payoutPercent: Number(r.payout_percent),
    providerPayout: Number(r.provider_payout),
    effectiveDate: r.effective_date,
  }));
}

function mapDsm5Row(r: any): Dsm5CodeEntry {
  let coreGoals: string[] = [];
  let coreInterventions: string[] = [];
  try {
    coreGoals = JSON.parse(r.core_goals_json || '[]');
  } catch {
    coreGoals = [];
  }
  try {
    coreInterventions = JSON.parse(r.core_interventions_json || '[]');
  } catch {
    coreInterventions = [];
  }
  return {
    id: r.id,
    code: r.code,
    dsm5Label: r.dsm5_label,
    category: r.category,
    modality: r.modality,
    measurementTool: r.measurement_tool,
    defaultFrequency: r.default_frequency,
    coreGoals,
    coreInterventions,
    dischargeCriteria: r.discharge_criteria || '',
    isCustom: Boolean(r.is_custom),
  };
}

export function listDsm5Codes(filters?: { search?: string; category?: string }): Dsm5CodeEntry[] {
  const clauses: string[] = [];
  const params: any[] = [];
  if (filters?.category && filters.category !== 'all') {
    clauses.push('category = ?');
    params.push(filters.category);
  }
  if (filters?.search && filters.search.trim()) {
    const q = `%${filters.search.trim().toLowerCase()}%`;
    clauses.push('(LOWER(code) LIKE ? OR LOWER(dsm5_label) LIKE ? OR LOWER(category) LIKE ? OR LOWER(modality) LIKE ?)');
    params.push(q, q, q, q);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db.prepare(`SELECT * FROM dsm5_codes ${where} ORDER BY category ASC, code ASC`).all(...params);
  return rows.map(mapDsm5Row);
}

export function upsertDsm5Code(input: {
  code: string;
  dsm5Label: string;
  category: string;
  modality?: string;
  measurementTool?: string;
  defaultFrequency?: string;
  coreGoals?: string[];
  coreInterventions?: string[];
  dischargeCriteria?: string;
}): Dsm5CodeEntry {
  const normalized = normalizeDsm5Code(input.code);
  if (!normalized || !input.dsm5Label?.trim()) {
    throw new Error('DSM-5 code and disorder description are required.');
  }
  const modality = (input.modality || 'Evidence-Based Cognitive Behavioral Therapy (CBT)').trim();
  const measurementTool = (input.measurementTool || 'PHQ-9 / GAD-7').trim();
  const defaultFrequency = (input.defaultFrequency || 'Weekly (45 min)').trim();
  const coreGoals = Array.isArray(input.coreGoals) && input.coreGoals.length > 0
    ? input.coreGoals.map((g) => String(g).trim()).filter(Boolean)
    : [
        `Reduce symptom severity and functional impairment associated with ${normalized}.`,
        'Build practical cognitive and behavioral self-regulation strategies.',
        'Sustain progress through a documented relapse-prevention plan.',
      ];
  const coreInterventions = Array.isArray(input.coreInterventions) && input.coreInterventions.length > 0
    ? input.coreInterventions.map((i) => String(i).trim()).filter(Boolean)
    : [
        'Diagnostic assessment, baseline measurement, and collaborative goal setting',
        'Structured CBT skills training and targeted clinical interventions',
        'Relapse prevention and transition/discharge review',
      ];
  const dischargeCriteria = (
    input.dischargeCriteria ||
    `Clinically meaningful improvement on ${measurementTool} and stable self-management.`
  ).trim();

  const existing = db.prepare('SELECT id FROM dsm5_codes WHERE code = ?').get(normalized) as { id: number } | undefined;
  if (existing) {
    db.prepare(`
      UPDATE dsm5_codes SET
        dsm5_label = ?, category = ?, modality = ?, measurement_tool = ?,
        default_frequency = ?, core_goals_json = ?, core_interventions_json = ?,
        discharge_criteria = ?, is_custom = 1
      WHERE id = ?
    `).run(
      input.dsm5Label.trim(),
      input.category.trim() || 'Clinical Behavioral Health',
      modality,
      measurementTool,
      defaultFrequency,
      JSON.stringify(coreGoals),
      JSON.stringify(coreInterventions),
      dischargeCriteria,
      existing.id
    );
    const row = db.prepare('SELECT * FROM dsm5_codes WHERE id = ?').get(existing.id);
    return mapDsm5Row(row);
  }

  const res = db.prepare(`
    INSERT INTO dsm5_codes (
      code, dsm5_label, category, modality, measurement_tool, default_frequency,
      core_goals_json, core_interventions_json, discharge_criteria, is_custom
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `).run(
    normalized,
    input.dsm5Label.trim(),
    input.category.trim() || 'Clinical Behavioral Health',
    modality,
    measurementTool,
    defaultFrequency,
    JSON.stringify(coreGoals),
    JSON.stringify(coreInterventions),
    dischargeCriteria
  );
  const row = db.prepare('SELECT * FROM dsm5_codes WHERE id = ?').get(Number(res.lastInsertRowid));
  return mapDsm5Row(row);
}

export function getDashboardSummary(): DashboardSummary {
  const patients = db.prepare('SELECT COUNT(*) as c FROM patients').get() as { c: number };
  const activeAuths = db.prepare("SELECT COUNT(*) as c FROM authorizations WHERE status = 'Approved'").get() as { c: number };
  const upcomingAppts = db.prepare("SELECT COUNT(*) as c FROM appointments WHERE status IN ('scheduled', 'completed')").get() as { c: number };
  const readyClaims = db.prepare("SELECT COUNT(*) as c FROM claims WHERE status IN ('draft', 'ready')").get() as { c: number };
  const submittedClaims = db.prepare("SELECT COUNT(*) as c FROM claims WHERE status IN ('submitted', 'paid')").get() as { c: number };
  const totals = db.prepare('SELECT COALESCE(SUM(total_billed), 0) as billed, COALESCE(SUM(estimated_payout), 0) as payout FROM claims').get() as { billed: number; payout: number };
  const reminders = db.prepare('SELECT COUNT(*) as c FROM communications').get() as { c: number };

  return {
    totalPatients: patients.c,
    activeAuthorizations: activeAuths.c,
    upcomingAppointments: upcomingAppts.c,
    readyClaimsCount: readyClaims.c,
    submittedClaimsCount: submittedClaims.c,
    totalBilledAmount: Math.round(Number(totals.billed) * 100) / 100,
    estimatedPayoutAmount: Math.round(Number(totals.payout) * 100) / 100,
    remindersSentCount: reminders.c,
  };
}

export function listPatients(search?: string): Patient[] {
  const q = search?.trim() ? `%${search.trim().toLowerCase()}%` : null;
  const rows = db.prepare(`
    SELECT
      p.*,
      (SELECT COUNT(*) FROM authorizations a WHERE a.patient_id = p.id) as authorizations_count,
      (SELECT a.triwest_ref_number FROM authorizations a WHERE a.patient_id = p.id ORDER BY a.id DESC LIMIT 1) as active_auth_number,
      (SELECT a.valid_to FROM authorizations a WHERE a.patient_id = p.id ORDER BY a.id DESC LIMIT 1) as active_auth_valid_to,
      (SELECT MAX(a.visits_authorized - a.visits_used, 0) FROM authorizations a WHERE a.patient_id = p.id ORDER BY a.id DESC LIMIT 1) as visits_remaining,
      (SELECT ap.appointment_date FROM appointments ap WHERE ap.patient_id = p.id AND ap.status != 'cancelled' ORDER BY ap.appointment_date DESC LIMIT 1) as next_appointment_date
    FROM patients p
    ${q ? 'WHERE LOWER(p.full_name) LIKE ? OR LOWER(p.dbn_id) LIKE ? OR LOWER(p.dod_id) LIKE ? OR LOWER(p.primary_icd10) LIKE ?' : ''}
    ORDER BY p.updated_at DESC, p.id DESC
  `).all(...(q ? [q, q, q, q] : []));
  return rows.map(mapPatient);
}

export function getPatientById(id: number): Patient | null {
  const row = db.prepare('SELECT * FROM patients WHERE id = ?').get(id);
  return row ? mapPatient(row) : null;
}

export function findPatientByNameOrDbn(fullName: string, dbnId?: string): Patient | null {
  if (dbnId && dbnId.trim()) {
    const byDbn = db.prepare('SELECT * FROM patients WHERE dbn_id = ?').get(dbnId.trim());
    if (byDbn) return mapPatient(byDbn);
  }
  const normalized = fullName.trim().toUpperCase();
  if (!normalized) return null;
  const byName = db.prepare('SELECT * FROM patients WHERE UPPER(TRIM(full_name)) = ?').get(normalized);
  return byName ? mapPatient(byName) : null;
}

export function upsertPatient(data: Partial<Patient> & { fullName: string }): Patient {
  const existing = data.id
    ? getPatientById(data.id)
    : findPatientByNameOrDbn(data.fullName, data.dbnId);

  if (existing) {
    db.prepare(`
      UPDATE patients SET
        full_name = ?,
        dob = ?,
        phone = ?,
        email = ?,
        sponsor_name = ?,
        sponsor_ssn_last4 = ?,
        dod_id = ?,
        dbn_id = ?,
        insurance_plan = ?,
        group_number = ?,
        primary_icd10 = ?,
        primary_dx_desc = ?,
        secondary_icd10 = ?,
        clinical_notes = ?,
        referral_pdf_url = ?,
        referral_filename = ?,
        updated_at = datetime('now')
      WHERE id = ?
    `).run(
      data.fullName.trim() || existing.fullName,
      data.dob || existing.dob,
      data.phone || existing.phone,
      data.email || existing.email,
      data.sponsorName || existing.sponsorName,
      data.sponsorSsnLast4 || existing.sponsorSsnLast4,
      data.dodId || existing.dodId,
      data.dbnId || existing.dbnId,
      data.insurancePlan || existing.insurancePlan,
      data.groupNumber || existing.groupNumber,
      data.primaryIcd10 || existing.primaryIcd10,
      data.primaryDxDesc || existing.primaryDxDesc,
      data.secondaryIcd10 || existing.secondaryIcd10,
      data.clinicalNotes || existing.clinicalNotes,
      data.referralPdfUrl || existing.referralPdfUrl,
      data.referralFilename || existing.referralFilename,
      existing.id
    );
    return getPatientById(existing.id)!;
  }

  const res = db.prepare(`
    INSERT INTO patients (
      full_name, dob, phone, email, sponsor_name, sponsor_ssn_last4,
      dod_id, dbn_id, insurance_plan, group_number, primary_icd10,
      primary_dx_desc, secondary_icd10, clinical_notes, referral_pdf_url, referral_filename
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    data.fullName.trim(),
    data.dob || '',
    data.phone || '',
    data.email || '',
    data.sponsorName || '',
    data.sponsorSsnLast4 || '',
    data.dodId || '',
    data.dbnId || '',
    data.insurancePlan || 'TRICARE West',
    data.groupNumber || '',
    data.primaryIcd10 || '',
    data.primaryDxDesc || '',
    data.secondaryIcd10 || '',
    data.clinicalNotes || '',
    data.referralPdfUrl || '',
    data.referralFilename || ''
  );

  return getPatientById(Number(res.lastInsertRowid))!;
}

export function deletePatient(id: number): boolean {
  const res = db.prepare('DELETE FROM patients WHERE id = ?').run(id);
  return res.changes > 0;
}

export function listAuthorizations(patientId?: number): Authorization[] {
  const rows = db.prepare(`
    SELECT a.*, p.full_name as patient_name
    FROM authorizations a
    INNER JOIN patients p ON p.id = a.patient_id
    ${patientId ? 'WHERE a.patient_id = ?' : ''}
    ORDER BY a.id DESC
  `).all(...(patientId ? [patientId] : []));
  return rows.map(mapAuthorization);
}

export function upsertAuthorization(data: Omit<Authorization, 'id' | 'createdAt' | 'patientName'>): Authorization {
  const existing = data.triwestRefNumber
    ? (db.prepare('SELECT id FROM authorizations WHERE patient_id = ? AND triwest_ref_number = ?').get(data.patientId, data.triwestRefNumber) as { id: number } | undefined)
    : undefined;

  if (existing) {
    db.prepare(`
      UPDATE authorizations SET
        utn = ?, mtf_order_number = ?, dmis_code = ?, dmis_name = ?,
        requesting_provider = ?, requesting_npi = ?, mtf_phone = ?, mtf_fax = ?,
        valid_from = ?, valid_to = ?, location = ?, status = ?, visit_type = ?,
        authorized_services_json = ?, visits_authorized = ?, source_pdf_url = ?
      WHERE id = ?
    `).run(
      data.utn,
      data.mtfOrderNumber,
      data.dmisCode,
      data.dmisName,
      data.requestingProvider,
      data.requestingNpi,
      data.mtfPhone,
      data.mtfFax,
      data.validFrom,
      data.validTo,
      data.location,
      data.status,
      data.visitType,
      JSON.stringify(data.authorizedServices || []),
      data.visitsAuthorized,
      data.sourcePdfUrl,
      existing.id
    );
    const updated = db.prepare('SELECT a.*, p.full_name as patient_name FROM authorizations a JOIN patients p ON p.id = a.patient_id WHERE a.id = ?').get(existing.id);
    return mapAuthorization(updated);
  }

  const res = db.prepare(`
    INSERT INTO authorizations (
      patient_id, triwest_ref_number, utn, mtf_order_number, dmis_code, dmis_name,
      requesting_provider, requesting_npi, mtf_phone, mtf_fax,
      valid_from, valid_to, location, status, visit_type,
      authorized_services_json, visits_authorized, visits_used, source_pdf_url
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    data.patientId,
    data.triwestRefNumber,
    data.utn,
    data.mtfOrderNumber,
    data.dmisCode,
    data.dmisName,
    data.requestingProvider,
    data.requestingNpi,
    data.mtfPhone,
    data.mtfFax,
    data.validFrom,
    data.validTo,
    data.location,
    data.status,
    data.visitType,
    JSON.stringify(data.authorizedServices || []),
    data.visitsAuthorized,
    data.visitsUsed || 0,
    data.sourcePdfUrl
  );
  const created = db.prepare('SELECT a.*, p.full_name as patient_name FROM authorizations a JOIN patients p ON p.id = a.patient_id WHERE a.id = ?').get(Number(res.lastInsertRowid));
  return mapAuthorization(created);
}

export function listAppointments(filters?: { status?: string; patientId?: number }): Appointment[] {
  const clauses: string[] = [];
  const params: any[] = [];
  if (filters?.status && filters.status !== 'all') {
    clauses.push('ap.status = ?');
    params.push(filters.status);
  }
  if (filters?.patientId) {
    clauses.push('ap.patient_id = ?');
    params.push(filters.patientId);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db.prepare(`
    SELECT
      ap.*,
      p.full_name as patient_name,
      p.phone as patient_phone,
      p.dbn_id as patient_dbn,
      p.primary_icd10 as patient_primary_icd10,
      a.triwest_ref_number as auth_number
    FROM appointments ap
    INNER JOIN patients p ON p.id = ap.patient_id
    LEFT JOIN authorizations a ON a.id = ap.authorization_id
    ${where}
    ORDER BY ap.appointment_date DESC, ap.appointment_time ASC, ap.id DESC
  `).all(...params);
  return rows.map(mapAppointment);
}

export function createAppointment(input: {
  patientId: number;
  authorizationId?: number | null;
  appointmentDate: string;
  appointmentTime?: string;
  serviceType?: string;
  cptCode?: string;
  telehealth?: boolean;
  status?: Appointment['status'];
  source?: Appointment['source'];
  emailMessageId?: string;
  attachmentFilename?: string;
  attachmentUrl?: string;
  notes?: string;
}): Appointment {
  // De-duplicate same patient + date + email_message_id when syncing emails
  if (input.emailMessageId) {
    const existing = db.prepare(
      'SELECT id FROM appointments WHERE patient_id = ? AND appointment_date = ? AND email_message_id = ?'
    ).get(input.patientId, input.appointmentDate, input.emailMessageId) as { id: number } | undefined;
    if (existing) {
      const row = db.prepare(`
        SELECT ap.*, p.full_name as patient_name, p.phone as patient_phone, p.dbn_id as patient_dbn,
               p.primary_icd10 as patient_primary_icd10, a.triwest_ref_number as auth_number
        FROM appointments ap
        INNER JOIN patients p ON p.id = ap.patient_id
        LEFT JOIN authorizations a ON a.id = ap.authorization_id
        WHERE ap.id = ?
      `).get(existing.id);
      return mapAppointment(row);
    }
  }

  let authId = input.authorizationId ?? null;
  if (!authId) {
    const latestAuth = db.prepare('SELECT id FROM authorizations WHERE patient_id = ? ORDER BY id DESC LIMIT 1').get(input.patientId) as { id: number } | undefined;
    authId = latestAuth?.id ?? null;
  }

  const res = db.prepare(`
    INSERT INTO appointments (
      patient_id, authorization_id, appointment_date, appointment_time,
      service_type, cpt_code, telehealth, status, source,
      email_message_id, attachment_filename, attachment_url, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    input.patientId,
    authId,
    input.appointmentDate,
    input.appointmentTime || '10:00',
    input.serviceType || 'Psychotherapy (45 min)',
    input.cptCode || '90834',
    input.telehealth === false ? 0 : 1,
    input.status || 'scheduled',
    input.source || 'manual',
    input.emailMessageId || '',
    input.attachmentFilename || '',
    input.attachmentUrl || '',
    input.notes || ''
  );

  const row = db.prepare(`
    SELECT ap.*, p.full_name as patient_name, p.phone as patient_phone, p.dbn_id as patient_dbn,
           p.primary_icd10 as patient_primary_icd10, a.triwest_ref_number as auth_number
    FROM appointments ap
    INNER JOIN patients p ON p.id = ap.patient_id
    LEFT JOIN authorizations a ON a.id = ap.authorization_id
    WHERE ap.id = ?
  `).get(Number(res.lastInsertRowid));
  return mapAppointment(row);
}

export function updateAppointment(id: number, patch: Partial<Appointment>): Appointment | null {
  const existing = db.prepare('SELECT * FROM appointments WHERE id = ?').get(id) as any;
  if (!existing) return null;

  db.prepare(`
    UPDATE appointments SET
      appointment_date = ?,
      appointment_time = ?,
      service_type = ?,
      cpt_code = ?,
      telehealth = ?,
      status = ?,
      attachment_filename = ?,
      attachment_url = ?,
      reminder_sent_at = ?,
      notes = ?
    WHERE id = ?
  `).run(
    patch.appointmentDate ?? existing.appointment_date,
    patch.appointmentTime ?? existing.appointment_time,
    patch.serviceType ?? existing.service_type,
    patch.cptCode ?? existing.cpt_code,
    patch.telehealth !== undefined ? (patch.telehealth ? 1 : 0) : existing.telehealth,
    patch.status ?? existing.status,
    patch.attachmentFilename ?? existing.attachment_filename,
    patch.attachmentUrl ?? existing.attachment_url,
    patch.reminderSentAt !== undefined ? patch.reminderSentAt : existing.reminder_sent_at,
    patch.notes ?? existing.notes,
    id
  );

  const row = db.prepare(`
    SELECT ap.*, p.full_name as patient_name, p.phone as patient_phone, p.dbn_id as patient_dbn,
           p.primary_icd10 as patient_primary_icd10, a.triwest_ref_number as auth_number
    FROM appointments ap
    INNER JOIN patients p ON p.id = ap.patient_id
    LEFT JOIN authorizations a ON a.id = ap.authorization_id
    WHERE ap.id = ?
  `).get(id);
  return mapAppointment(row);
}

export function deleteAppointment(id: number): boolean {
  const res = db.prepare('DELETE FROM appointments WHERE id = ?').run(id);
  return res.changes > 0;
}

export function listClaims(): Claim[] {
  const claimRows = db.prepare(`
    SELECT
      c.*,
      p.full_name as patient_name,
      p.dob as patient_dob,
      p.insurance_plan as patient_insurance,
      p.dbn_id as patient_dbn,
      p.sponsor_ssn_last4 as patient_sponsor_ssn
    FROM claims c
    INNER JOIN patients p ON p.id = c.patient_id
    ORDER BY c.updated_at DESC, c.id DESC
  `).all();

  const lineRows = db.prepare('SELECT * FROM claim_line_items ORDER BY id ASC').all();
  const linesByClaim = new Map<number, ClaimLineItem[]>();
  for (const lr of lineRows as any[]) {
    const item = mapClaimLineItem(lr);
    const list = linesByClaim.get(lr.claim_id) || [];
    list.push(item);
    linesByClaim.set(lr.claim_id, list);
  }

  return claimRows.map((cr: any) => mapClaim(cr, linesByClaim.get(cr.id) || []));
}

export function getClaimById(id: number): Claim | null {
  const row = db.prepare(`
    SELECT
      c.*,
      p.full_name as patient_name,
      p.dob as patient_dob,
      p.insurance_plan as patient_insurance,
      p.dbn_id as patient_dbn,
      p.sponsor_ssn_last4 as patient_sponsor_ssn
    FROM claims c
    INNER JOIN patients p ON p.id = c.patient_id
    WHERE c.id = ?
  `).get(id);
  if (!row) return null;
  const lineRows = db.prepare('SELECT * FROM claim_line_items WHERE claim_id = ? ORDER BY id ASC').all(id);
  return mapClaim(row, lineRows.map(mapClaimLineItem));
}

export function saveClaim(input: {
  id?: number;
  patientId: number;
  authorizationId?: number | null;
  authorizedAppointments?: number;
  rateTrack: 'therapy_65' | 'med_mgmt_60';
  renderingProvider?: string;
  practiceName?: string;
  npi?: string;
  tin?: string;
  providerAddress?: string;
  providerPhone?: string;
  groupNumber?: string;
  authNumber?: string;
  primaryIcd10?: string;
  secondaryIcd10?: string;
  additionalIcd101?: string;
  additionalIcd102?: string;
  treatmentPlans?: ClaimTreatmentPlan[];
  treatmentProgress?: string;
  providerSignature?: string;
  certificationDate?: string;
  notes?: string;
  status?: Claim['status'];
  portalSyncStatus?: Claim['portalSyncStatus'];
  portalClaimRef?: string;
  lineItems: ClaimLineItem[];
}): Claim {
  const settings = getProviderSettings();
  const lines = (input.lineItems || []).slice(0, 8);
  const totalBilled = Math.round(lines.reduce((s, li) => s + Number(li.chargeAmount || 0) * Number(li.units || 1), 0) * 100) / 100;
  const estimatedPayout = Math.round(lines.reduce((s, li) => s + Number(li.payoutAmount || 0) * Number(li.units || 1), 0) * 100) / 100;

  // Resolve authorized visits count from explicit input or linked TriWest authorization
  let resolvedVisits = Math.max(0, Math.round(Number(input.authorizedAppointments || 0)));
  if (resolvedVisits === 0) {
    const authRow = input.authorizationId
      ? (db.prepare('SELECT visits_authorized FROM authorizations WHERE id = ?').get(input.authorizationId) as { visits_authorized: number } | undefined)
      : (db.prepare('SELECT visits_authorized FROM authorizations WHERE patient_id = ? ORDER BY id DESC LIMIT 1').get(input.patientId) as { visits_authorized: number } | undefined);
    resolvedVisits = Math.max(1, Number(authRow?.visits_authorized || 12));
  }

  // Ensure every DSM-5 code attached to the claim has a persisted basic treatment plan scaled to authorized visits
  const catalog = listDsm5Codes();
  const rawDxSlots: Array<{ slot: 'A' | 'B' | 'C' | 'D'; code: string }> = [
    { slot: 'A', code: normalizeDsm5Code(input.primaryIcd10 || '') },
    { slot: 'B', code: normalizeDsm5Code(input.secondaryIcd10 || '') },
    { slot: 'C', code: normalizeDsm5Code(input.additionalIcd101 || '') },
    { slot: 'D', code: normalizeDsm5Code(input.additionalIcd102 || '') },
  ];
  const dxSlots = rawDxSlots.filter((s) => Boolean(s.code));

  const providedPlans = Array.isArray(input.treatmentPlans) ? input.treatmentPlans : [];
  const finalTreatmentPlans: ClaimTreatmentPlan[] = dxSlots.map(({ slot, code }) => {
    const matched = providedPlans.find(
      (p) => p && (p.slot === slot || normalizeDsm5Code(p.dsm5Code) === code) && normalizeDsm5Code(p.dsm5Code) === code
    );
    if (matched) {
      return {
        ...matched,
        slot,
        dsm5Code: code,
        authorizedAppointments: matched.authorizedAppointments || resolvedVisits,
      };
    }
    return generateBasicTreatmentPlan({
      slot,
      code,
      authorizedAppointments: resolvedVisits,
      catalog,
    });
  });

  const savedId = runTransaction(() => {
    let claimId = input.id;
    if (claimId) {
      db.prepare(`
        UPDATE claims SET
          patient_id = ?,
          authorization_id = ?,
          authorized_appointments = ?,
          rate_track = ?,
          rendering_provider = ?,
          practice_name = ?,
          npi = ?,
          tin = ?,
          provider_address = ?,
          provider_phone = ?,
          group_number = ?,
          auth_number = ?,
          primary_icd10 = ?,
          secondary_icd10 = ?,
          additional_icd10_1 = ?,
          additional_icd10_2 = ?,
          treatment_plans_json = ?,
          treatment_progress = ?,
          provider_signature = ?,
          certification_date = ?,
          notes = ?,
          total_billed = ?,
          estimated_payout = ?,
          status = ?,
          portal_sync_status = ?,
          portal_claim_ref = ?,
          updated_at = datetime('now')
        WHERE id = ?
      `).run(
        input.patientId,
        input.authorizationId ?? null,
        resolvedVisits,
        input.rateTrack,
        input.renderingProvider || settings.renderingProviderName,
        input.practiceName || settings.practiceName,
        input.npi || settings.npi,
        input.tin || settings.tin,
        input.providerAddress || settings.address,
        input.providerPhone || settings.phone,
        input.groupNumber || '',
        input.authNumber || '',
        input.primaryIcd10 || '',
        input.secondaryIcd10 || '',
        input.additionalIcd101 || '',
        input.additionalIcd102 || '',
        JSON.stringify(finalTreatmentPlans),
        input.treatmentProgress || '',
        input.providerSignature || settings.renderingProviderName,
        input.certificationDate || '',
        input.notes || '',
        totalBilled,
        estimatedPayout,
        input.status || 'draft',
        input.portalSyncStatus || 'not_synced',
        input.portalClaimRef || '',
        claimId
      );
      db.prepare('DELETE FROM claim_line_items WHERE claim_id = ?').run(claimId);
    } else {
      const countRow = db.prepare('SELECT COUNT(*) as c FROM claims').get() as { c: number };
      const claimNumber = `SB-2026-${String(countRow.c + 1).padStart(4, '0')}`;
      const res = db.prepare(`
        INSERT INTO claims (
          claim_number, patient_id, authorization_id, authorized_appointments, rate_track,
          rendering_provider, practice_name, npi, tin, provider_address, provider_phone,
          group_number, auth_number, primary_icd10, secondary_icd10, additional_icd10_1, additional_icd10_2,
          treatment_plans_json, treatment_progress, provider_signature, certification_date, notes,
          total_billed, estimated_payout, status, portal_sync_status, portal_claim_ref
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        claimNumber,
        input.patientId,
        input.authorizationId ?? null,
        resolvedVisits,
        input.rateTrack,
        input.renderingProvider || settings.renderingProviderName,
        input.practiceName || settings.practiceName,
        input.npi || settings.npi,
        input.tin || settings.tin,
        input.providerAddress || settings.address,
        input.providerPhone || settings.phone,
        input.groupNumber || '',
        input.authNumber || '',
        input.primaryIcd10 || '',
        input.secondaryIcd10 || '',
        input.additionalIcd101 || '',
        input.additionalIcd102 || '',
        JSON.stringify(finalTreatmentPlans),
        input.treatmentProgress || '',
        input.providerSignature || settings.renderingProviderName,
        input.certificationDate || '',
        input.notes || '',
        totalBilled,
        estimatedPayout,
        input.status || 'ready',
        input.portalSyncStatus || 'not_synced',
        input.portalClaimRef || ''
      );
      claimId = Number(res.lastInsertRowid);
    }

    const insertLine = db.prepare(`
      INSERT INTO claim_line_items (
        claim_id, appointment_id, service_date, cpt_code, modifier, dx_pointer,
        cms_rate, charge_amount, payout_amount, telehealth, units, description
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const li of lines) {
      insertLine.run(
        claimId,
        li.appointmentId ?? null,
        li.serviceDate || '',
        li.cptCode || '',
        li.modifier || '',
        li.dxPointer || 'A',
        Number(li.cmsRate || 0),
        Number(li.chargeAmount || 0),
        Number(li.payoutAmount || 0),
        li.telehealth ? 1 : 0,
        Number(li.units || 1),
        li.description || ''
      );
      if (li.appointmentId) {
        db.prepare("UPDATE appointments SET status = 'billed' WHERE id = ?").run(li.appointmentId);
      }
    }

    return claimId;
  });

  return getClaimById(savedId)!;
}

export function updateClaimPortalSync(
  claimId: number,
  portalSyncStatus: Claim['portalSyncStatus'],
  portalClaimRef: string,
  claimStatus?: Claim['status']
): Claim | null {
  const existing = getClaimById(claimId);
  if (!existing) return null;
  db.prepare(`
    UPDATE claims SET
      portal_sync_status = ?,
      portal_claim_ref = ?,
      portal_synced_at = datetime('now'),
      status = ?,
      updated_at = datetime('now')
    WHERE id = ?
  `).run(
    portalSyncStatus,
    portalClaimRef,
    claimStatus || (portalSyncStatus === 'synced' ? 'submitted' : existing.status),
    claimId
  );
  return getClaimById(claimId);
}

export function updateClaimShareFileUpload(
  claimId: number,
  uploadStatus: 'not_uploaded' | 'uploaded' | 'failed',
  remotePath: string,
  advanceStatusIfReady = true
): Claim | null {
  const existing = getClaimById(claimId);
  if (!existing) return null;
  const nextClaimStatus =
    uploadStatus === 'uploaded' && advanceStatusIfReady && (existing.status === 'ready' || existing.status === 'draft')
      ? 'submitted'
      : existing.status;

  db.prepare(`
    UPDATE claims SET
      sharefile_upload_status = ?,
      sharefile_remote_path = ?,
      sharefile_uploaded_at = CASE WHEN ? = 'uploaded' THEN datetime('now') ELSE sharefile_uploaded_at END,
      status = ?,
      updated_at = datetime('now')
    WHERE id = ?
  `).run(uploadStatus, remotePath, uploadStatus, nextClaimStatus, claimId);
  return getClaimById(claimId);
}

export function deleteClaim(id: number): boolean {
  const res = db.prepare('DELETE FROM claims WHERE id = ?').run(id);
  return res.changes > 0;
}

export function listEmailSyncLogs(): EmailSyncLog[] {
  const rows = db.prepare('SELECT * FROM email_sync_logs ORDER BY id DESC LIMIT 50').all();
  return rows.map((r: any) => ({
    id: r.id,
    provider: r.provider,
    messageId: r.message_id,
    subject: r.subject,
    sender: r.sender,
    receivedAt: r.received_at,
    patientsParsed: Number(r.patients_parsed),
    rawSummary: r.raw_summary,
    attachmentNames: JSON.parse(r.attachment_names_json || '[]'),
    syncedAt: r.synced_at,
  }));
}

export function hasEmailBeenSynced(messageId: string): boolean {
  const row = db.prepare('SELECT id FROM email_sync_logs WHERE message_id = ?').get(messageId);
  return Boolean(row);
}

export function recordEmailSyncLog(log: Omit<EmailSyncLog, 'id' | 'syncedAt'>): EmailSyncLog {
  const res = db.prepare(`
    INSERT INTO email_sync_logs (
      provider, message_id, subject, sender, received_at,
      patients_parsed, raw_summary, attachment_names_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    log.provider,
    log.messageId,
    log.subject,
    log.sender,
    log.receivedAt,
    log.patientsParsed,
    log.rawSummary,
    JSON.stringify(log.attachmentNames || [])
  );
  const row = db.prepare('SELECT * FROM email_sync_logs WHERE id = ?').get(Number(res.lastInsertRowid)) as any;
  return {
    id: row.id,
    provider: row.provider,
    messageId: row.message_id,
    subject: row.subject,
    sender: row.sender,
    receivedAt: row.received_at,
    patientsParsed: Number(row.patients_parsed),
    rawSummary: row.raw_summary,
    attachmentNames: JSON.parse(row.attachment_names_json || '[]'),
    syncedAt: row.synced_at,
  };
}

export function listCommunications(patientId?: number): CommunicationLog[] {
  const rows = db.prepare(`
    SELECT c.*, p.full_name as patient_name
    FROM communications c
    INNER JOIN patients p ON p.id = c.patient_id
    ${patientId ? 'WHERE c.patient_id = ?' : ''}
    ORDER BY c.id DESC LIMIT 100
  `).all(...(patientId ? [patientId] : []));
  return rows.map((r: any) => ({
    id: r.id,
    patientId: r.patient_id,
    patientName: r.patient_name,
    appointmentId: r.appointment_id ?? null,
    channel: r.channel,
    phoneNumber: r.phone_number,
    voiceAccountEmail: r.voice_account_email || '',
    voiceAccountNumber: r.voice_account_number || '',
    messageBody: r.message_body,
    status: r.status,
    createdAt: r.created_at,
  }));
}

export function recordCommunication(input: {
  patientId: number;
  appointmentId?: number | null;
  channel: 'voice_call' | 'sms';
  phoneNumber: string;
  voiceAccountEmail?: string;
  voiceAccountNumber?: string;
  messageBody: string;
  status?: 'launched_gv' | 'sent' | 'completed';
}): CommunicationLog {
  const res = db.prepare(`
    INSERT INTO communications (
      patient_id, appointment_id, channel, phone_number,
      voice_account_email, voice_account_number, message_body, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    input.patientId,
    input.appointmentId ?? null,
    input.channel,
    input.phoneNumber,
    input.voiceAccountEmail || '',
    input.voiceAccountNumber || '',
    input.messageBody,
    input.status || 'launched_gv'
  );

  if (input.appointmentId) {
    db.prepare("UPDATE appointments SET reminder_sent_at = datetime('now') WHERE id = ?").run(input.appointmentId);
  }

  const row = db.prepare(`
    SELECT c.*, p.full_name as patient_name
    FROM communications c
    INNER JOIN patients p ON p.id = c.patient_id
    WHERE c.id = ?
  `).get(Number(res.lastInsertRowid)) as any;

  return {
    id: row.id,
    patientId: row.patient_id,
    patientName: row.patient_name,
    appointmentId: row.appointment_id ?? null,
    channel: row.channel,
    phoneNumber: row.phone_number,
    voiceAccountEmail: row.voice_account_email || '',
    voiceAccountNumber: row.voice_account_number || '',
    messageBody: row.message_body,
    status: row.status,
    createdAt: row.created_at,
  };
}

function mapGoogleVoiceAccount(r: any): GoogleVoiceAccount {
  return {
    id: r.id,
    ownerUid: r.owner_uid,
    accountEmail: r.account_email,
    accountLabel: r.account_label || r.account_email,
    phoneNumber: r.phone_number || '',
    googleUid: r.google_uid || '',
    verifiedViaGoogle: Boolean(r.verified_via_google),
    isDefault: Boolean(r.is_default),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function listGoogleVoiceAccounts(ownerUid: string): GoogleVoiceAccount[] {
  const rows = db
    .prepare(
      'SELECT * FROM google_voice_accounts WHERE owner_uid = ? ORDER BY is_default DESC, id ASC'
    )
    .all(ownerUid);
  return rows.map(mapGoogleVoiceAccount);
}

export function upsertGoogleVoiceAccount(input: {
  ownerUid: string;
  accountEmail: string;
  accountLabel?: string;
  phoneNumber?: string;
  googleUid?: string;
  verifiedViaGoogle?: boolean;
  setDefault?: boolean;
}): GoogleVoiceAccount {
  const email = input.accountEmail.trim().toLowerCase();
  if (!email || !email.includes('@')) {
    throw new Error('A valid Google Voice account email is required.');
  }
  const label = (input.accountLabel || '').trim() || email;
  const phone = (input.phoneNumber || '').trim();
  const googleUid = (input.googleUid || '').trim();
  const verified = input.verifiedViaGoogle ? 1 : 0;

  return runTransaction(() => {
    const existingCount = (
      db
        .prepare('SELECT COUNT(*) as c FROM google_voice_accounts WHERE owner_uid = ?')
        .get(input.ownerUid) as { c: number }
    ).c;
    const shouldBeDefault = Boolean(input.setDefault) || existingCount === 0;
    if (shouldBeDefault) {
      db.prepare('UPDATE google_voice_accounts SET is_default = 0 WHERE owner_uid = ?').run(
        input.ownerUid
      );
    }

    const existing = db
      .prepare('SELECT id FROM google_voice_accounts WHERE owner_uid = ? AND LOWER(account_email) = ?')
      .get(input.ownerUid, email) as { id: number } | undefined;

    let id: number;
    if (existing) {
      db.prepare(`
        UPDATE google_voice_accounts SET
          account_label = ?,
          phone_number = ?,
          google_uid = CASE WHEN ? != '' THEN ? ELSE google_uid END,
          verified_via_google = CASE WHEN ? = 1 THEN 1 ELSE verified_via_google END,
          is_default = CASE WHEN ? = 1 THEN 1 ELSE is_default END,
          updated_at = datetime('now')
        WHERE id = ?
      `).run(label, phone, googleUid, googleUid, verified, shouldBeDefault ? 1 : 0, existing.id);
      id = existing.id;
    } else {
      const res = db
        .prepare(`
          INSERT INTO google_voice_accounts (
            owner_uid, account_email, account_label, phone_number,
            google_uid, verified_via_google, is_default
          ) VALUES (?, ?, ?, ?, ?, ?, ?)
        `)
        .run(input.ownerUid, email, label, phone, googleUid, verified, shouldBeDefault ? 1 : 0);
      id = Number(res.lastInsertRowid);
    }

    if (shouldBeDefault && phone) {
      db.prepare("UPDATE provider_settings SET google_voice_number = ?, updated_at = datetime('now') WHERE id = 1").run(
        phone
      );
    }

    const row = db.prepare('SELECT * FROM google_voice_accounts WHERE id = ?').get(id);
    return mapGoogleVoiceAccount(row);
  });
}

export function setDefaultGoogleVoiceAccount(id: number, ownerUid: string): GoogleVoiceAccount | null {
  const existing = db
    .prepare('SELECT * FROM google_voice_accounts WHERE id = ? AND owner_uid = ?')
    .get(id, ownerUid) as any;
  if (!existing) return null;

  runTransaction(() => {
    db.prepare('UPDATE google_voice_accounts SET is_default = 0 WHERE owner_uid = ?').run(ownerUid);
    db.prepare(
      "UPDATE google_voice_accounts SET is_default = 1, updated_at = datetime('now') WHERE id = ? AND owner_uid = ?"
    ).run(id, ownerUid);
    if (existing.phone_number) {
      db.prepare("UPDATE provider_settings SET google_voice_number = ?, updated_at = datetime('now') WHERE id = 1").run(
        existing.phone_number
      );
    }
  });
  const row = db.prepare('SELECT * FROM google_voice_accounts WHERE id = ?').get(id);
  return row ? mapGoogleVoiceAccount(row) : null;
}

export function deleteGoogleVoiceAccount(id: number, ownerUid: string): boolean {
  const res = db
    .prepare('DELETE FROM google_voice_accounts WHERE id = ? AND owner_uid = ?')
    .run(id, ownerUid);
  if (res.changes > 0) {
    const remaining = db
      .prepare('SELECT id FROM google_voice_accounts WHERE owner_uid = ? ORDER BY is_default DESC, id ASC LIMIT 1')
      .get(ownerUid) as { id: number } | undefined;
    if (remaining) {
      db.prepare('UPDATE google_voice_accounts SET is_default = 1 WHERE id = ?').run(remaining.id);
    }
  }
  return res.changes > 0;
}

export function exportFullDatabaseSnapshot() {
  return {
    exportedAt: new Date().toISOString(),
    providerSettings: getProviderSettings(),
    rateSheet: getRateSheet(),
    dsm5Codes: listDsm5Codes(),
    patients: listPatients(),
    authorizations: listAuthorizations(),
    appointments: listAppointments(),
    claims: listClaims(),
    emailSyncLogs: listEmailSyncLogs(),
    communications: listCommunications(),
  };
}
