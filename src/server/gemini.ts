import { GoogleGenAI, Type } from '@google/genai';
import type { ParsedReferralResult, ParsedScheduleVetEntry } from '../types/skybill.ts';

function getAiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured. Add it in Settings > Secrets to enable AI extraction.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function parseTriWestReferralPdf(pdfBuffer: Buffer, filename: string): Promise<ParsedReferralResult> {
  const ai = getAiClient();
  const base64Data = pdfBuffer.toString('base64');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: 'application/pdf',
            data: base64Data,
          },
        },
        {
          text: `Extract every TriWest / TRICARE West Patient Referral and Authorization field from this PDF (${filename}).
Return strictly structured JSON matching the schema.
- Format dates as YYYY-MM-DD for validFrom and validTo, and MM/DD/YYYY for dob.
- For primaryIcd10, return only the ICD-10 code (e.g. "R45.82"), and put the text description in primaryDxDesc (e.g. "Worries").
- Extract every CPT/HCPCS range row from the Service table into authorizedServices with codeLow, codeHigh, description, qty (number), and unitType ("Visit" or "Visits").
- Keep Sponsor SSN masked if masked in the document (e.g., "XXX-XX-4740").`,
        },
      ],
    },
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          beneficiaryName: { type: Type.STRING },
          dob: { type: Type.STRING },
          phone: { type: Type.STRING },
          sponsorName: { type: Type.STRING },
          sponsorSsnLast4: { type: Type.STRING },
          dodId: { type: Type.STRING },
          dbnId: { type: Type.STRING },
          insurancePlan: { type: Type.STRING },
          triwestRefNumber: { type: Type.STRING },
          utn: { type: Type.STRING },
          mtfOrderNumber: { type: Type.STRING },
          dmisCode: { type: Type.STRING },
          dmisName: { type: Type.STRING },
          requestingProvider: { type: Type.STRING },
          requestingNpi: { type: Type.STRING },
          mtfPhone: { type: Type.STRING },
          mtfFax: { type: Type.STRING },
          validFrom: { type: Type.STRING },
          validTo: { type: Type.STRING },
          location: { type: Type.STRING },
          status: { type: Type.STRING },
          visitType: { type: Type.STRING },
          primaryIcd10: { type: Type.STRING },
          primaryDxDesc: { type: Type.STRING },
          clinicalNotes: { type: Type.STRING },
          authorizedServices: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                codeLow: { type: Type.STRING },
                codeHigh: { type: Type.STRING },
                description: { type: Type.STRING },
                qty: { type: Type.INTEGER },
                unitType: { type: Type.STRING },
              },
            },
          },
        },
        required: ['beneficiaryName', 'triwestRefNumber'],
      },
    },
  });

  const rawText = (response.text || '{}').trim();
  const parsed = JSON.parse(rawText) as Partial<ParsedReferralResult>;

  return {
    beneficiaryName: (parsed.beneficiaryName || '').trim(),
    dob: (parsed.dob || '').trim(),
    phone: (parsed.phone || '').trim(),
    sponsorName: (parsed.sponsorName || '').trim(),
    sponsorSsnLast4: (parsed.sponsorSsnLast4 || '').trim(),
    dodId: (parsed.dodId || '').trim(),
    dbnId: (parsed.dbnId || '').trim(),
    insurancePlan: (parsed.insurancePlan || 'TRICARE West').trim(),
    triwestRefNumber: (parsed.triwestRefNumber || '').trim(),
    utn: (parsed.utn || '').trim(),
    mtfOrderNumber: (parsed.mtfOrderNumber || '').trim(),
    dmisCode: (parsed.dmisCode || '').trim(),
    dmisName: (parsed.dmisName || '').trim(),
    requestingProvider: (parsed.requestingProvider || '').trim(),
    requestingNpi: (parsed.requestingNpi || '').trim(),
    mtfPhone: (parsed.mtfPhone || '').trim(),
    mtfFax: (parsed.mtfFax || '').trim(),
    validFrom: (parsed.validFrom || '').trim(),
    validTo: (parsed.validTo || '').trim(),
    location: (parsed.location || 'Office').trim(),
    status: (parsed.status || 'Approved').trim(),
    visitType: (parsed.visitType || 'EVALUATE AND TREAT').trim(),
    primaryIcd10: (parsed.primaryIcd10 || '').trim(),
    primaryDxDesc: (parsed.primaryDxDesc || '').trim(),
    clinicalNotes: (parsed.clinicalNotes || '').trim(),
    authorizedServices: Array.isArray(parsed.authorizedServices) ? parsed.authorizedServices : [],
  };
}

// Fast deterministic parser for ScheduleVet email lines like:
// "ERNESTO ACEBO 10/21 R. ACEBO.pdf" or "CLINTON JELKS 10/21 UPDATED C JELKS.pdf"
export function parseScheduleVetTextDeterministic(
  text: string,
  referenceYear = 2026
): ParsedScheduleVetEntry[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const results: ParsedScheduleVetEntry[] = [];
  const lineRegex = /^([A-Z][A-Za-z'.,\- ]{2,45}?)\s+(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)(?:\s+(?:PDF\s+)?([^\r\n]+\.pdf))?$/i;

  for (const line of lines) {
    const m = line.match(lineRegex);
    if (!m) continue;
    const rawName = m[1].trim();
    // Skip email headers like "Date Fri 10/16/2026"
    if (/^(from|to|date|subject|sent|re:|fw:)/i.test(rawName)) continue;

    const rawDate = m[2].trim();
    const parts = rawDate.split('/');
    const month = parts[0].padStart(2, '0');
    const day = parts[1].padStart(2, '0');
    const year = parts[2]
      ? parts[2].length === 2
        ? `20${parts[2]}`
        : parts[2]
      : String(referenceYear);

    results.push({
      patientName: rawName.toUpperCase(),
      appointmentDate: `${year}-${month}-${day}`,
      appointmentDateRaw: rawDate,
      attachmentFilename: (m[3] || '').trim(),
    });
  }
  return results;
}

export async function parseScheduleVetEmailWithGemini(input: {
  text?: string;
  pdfBuffer?: Buffer;
  referenceYear?: number;
}): Promise<{
  subject: string;
  sender: string;
  receivedAt: string;
  entries: ParsedScheduleVetEntry[];
}> {
  const ai = getAiClient();
  const refYear = input.referenceYear || 2026;

  const parts: any[] = [];
  if (input.pdfBuffer) {
    parts.push({
      inlineData: {
        mimeType: 'application/pdf',
        data: input.pdfBuffer.toString('base64'),
      },
    });
  }
  parts.push({
    text: `Parse this ScheduleVet / SkyTherapist multi-patient appointment email${input.text ? `:\n\n${input.text}` : ''}.
Extract the email subject, sender, receivedAt ISO date/time, and every scheduled patient row.
Each row typically follows the pattern: "PATIENT NAME MM/DD ReferralFile.pdf" (e.g. "ERNESTO ACEBO 10/21 R. ACEBO.pdf").
Convert each MM/DD appointment date into YYYY-MM-DD using the year from the email date (default ${refYear}).`,
  });

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: { parts },
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          subject: { type: Type.STRING },
          sender: { type: Type.STRING },
          receivedAt: { type: Type.STRING },
          entries: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                patientName: { type: Type.STRING },
                appointmentDate: { type: Type.STRING },
                appointmentDateRaw: { type: Type.STRING },
                attachmentFilename: { type: Type.STRING },
              },
              required: ['patientName', 'appointmentDate'],
            },
          },
        },
        required: ['entries'],
      },
    },
  });

  const parsed = JSON.parse((response.text || '{}').trim());
  return {
    subject: parsed.subject || 'New Skytherapist Appointment',
    sender: parsed.sender || 'schedulevet@skytherapist.com',
    receivedAt: parsed.receivedAt || new Date().toISOString(),
    entries: Array.isArray(parsed.entries)
      ? parsed.entries.map((e: any) => ({
          patientName: String(e.patientName || '').trim().toUpperCase(),
          appointmentDate: String(e.appointmentDate || '').trim(),
          appointmentDateRaw: String(e.appointmentDateRaw || e.appointmentDate || '').trim(),
          attachmentFilename: String(e.attachmentFilename || '').trim(),
        }))
      : [],
  };
}
