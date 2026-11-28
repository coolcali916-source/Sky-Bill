import fs from 'fs';
import path from 'path';
import { PDFDocument } from 'pdf-lib';
import type { Claim } from '../types/skybill.ts';

const SUPERBILL_TEMPLATE_PATH = path.resolve(
  process.cwd(),
  'public/assets/aistudio/TRICARE_WEST_CLAIMS_SERVICE_SUMMARY_FORM_23b08830.pdf'
);

function wrapTextToLines(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const cleaned = (text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const words = cleaned.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxCharsPerLine) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines.slice(0, maxLines);
}

function setFieldSafe(form: ReturnType<PDFDocument['getForm']>, name: string, value: string) {
  try {
    const field = form.getTextField(name);
    field.setText(value || '');
  } catch {
    // Field not present or non-text; ignore cleanly
  }
}

export async function generateFilledSuperbillPdf(claim: Claim, flatten = true): Promise<Uint8Array> {
  const templateBytes = fs.readFileSync(SUPERBILL_TEMPLATE_PATH);
  const pdfDoc = await PDFDocument.load(templateBytes);
  const form = pdfDoc.getForm();

  // Provider details (NPI 1689363368, Sky Therapist MSO LLC, TIN 923614318 are pre-printed on template)
  setFieldSafe(form, 'Rendering Provider Name', claim.renderingProvider);
  setFieldSafe(form, 'Address', claim.providerAddress);
  setFieldSafe(form, 'Phone', claim.providerPhone);

  // Patient Information
  setFieldSafe(form, 'Patient Name', claim.patientName || '');
  setFieldSafe(form, 'Date of Birth', claim.patientDob || '');
  setFieldSafe(form, 'Insurance', claim.patientInsurance || 'TRICARE West');
  setFieldSafe(
    form,
    'DBN or Sponsor SS#',
    claim.patientDbn
      ? `${claim.patientDbn}${claim.patientSponsorSsn ? ` / ${claim.patientSponsorSsn}` : ''}`
      : claim.patientSponsorSsn || ''
  );
  setFieldSafe(form, 'Group #', claim.groupNumber || '');
  setFieldSafe(form, 'Authorization #', claim.authNumber || '');

  // Diagnosis Codes
  setFieldSafe(form, 'Primary ICD-10', claim.primaryIcd10 || '');
  setFieldSafe(form, 'Secondary ICD-10', claim.secondaryIcd10 || '');
  setFieldSafe(form, 'Additional ICD-10 1', claim.additionalIcd101 || '');
  setFieldSafe(form, 'Additional ICD-10 2', claim.additionalIcd102 || '');

  // Procedure Details (up to 8 rows)
  const items = (claim.lineItems || []).slice(0, 8);
  for (let i = 0; i < 8; i++) {
    const rowNum = i + 1;
    const item = items[i];
    if (item) {
      const chargeTotal = Number(item.chargeAmount || 0) * Number(item.units || 1);
      setFieldSafe(form, `Procedure Row ${rowNum} Date`, item.serviceDate || '');
      setFieldSafe(form, `Procedure Row ${rowNum} CPT HCPCS`, item.cptCode || '');
      setFieldSafe(form, `Procedure Row ${rowNum} Modifier`, item.modifier || '');
      setFieldSafe(form, `Procedure Row ${rowNum} Dx Pointer`, item.dxPointer || 'A');
      setFieldSafe(form, `Procedure Row ${rowNum} Charge`, `$${chargeTotal.toFixed(2)}`);
      setFieldSafe(form, `Procedure Row ${rowNum} Telehealth`, item.telehealth ? 'Yes (POS 10)' : 'No');
    } else {
      setFieldSafe(form, `Procedure Row ${rowNum} Date`, '');
      setFieldSafe(form, `Procedure Row ${rowNum} CPT HCPCS`, '');
      setFieldSafe(form, `Procedure Row ${rowNum} Modifier`, '');
      setFieldSafe(form, `Procedure Row ${rowNum} Dx Pointer`, '');
      setFieldSafe(form, `Procedure Row ${rowNum} Charge`, '');
      setFieldSafe(form, `Procedure Row ${rowNum} Telehealth`, '');
    }
  }

  // Treatment Progress and Treatment Plan Changes (6 lines)
  const progressLines = wrapTextToLines(claim.treatmentProgress || '', 96, 6);
  for (let i = 0; i < 6; i++) {
    setFieldSafe(form, `Treatment Progress Line ${i + 1}`, progressLines[i] || '');
  }

  // Certification & Notes
  setFieldSafe(form, 'Provider Signature', claim.providerSignature || claim.renderingProvider);
  setFieldSafe(form, 'Certification Date', claim.certificationDate || '');
  const summaryNote = [
    claim.notes,
    `Track: ${claim.rateTrack === 'med_mgmt_60' ? 'Med Mgmt (60% CMS)' : 'Therapy ($65/hr)'} | Total Billed: $${claim.totalBilled.toFixed(2)} | Est. Payout: $${claim.estimatedPayout.toFixed(2)}`,
  ]
    .filter(Boolean)
    .join(' — ');
  setFieldSafe(form, 'Notes', summaryNote.slice(0, 140));

  if (flatten) {
    form.flatten();
  }

  return pdfDoc.save();
}
