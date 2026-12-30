import type {
  TallyRegistration,
  TicketTailorRegistration,
  FeedbackImport,
} from '../types/event';
import { brusselsLocalToIso } from './datetime';

function parseCSV(text: string): Record<string, string>[] {
  const cleaned = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = cleaned.trim().split('\n').filter((l) => l.replace(/,/g, '').trim() !== ''); // ← skip blank/empty rows

  if (lines.length < 2) return [];

  const rawHeaders = parseCSVLine(lines[0]).map((h) =>
    h.trim().toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '')
  );

  const seenHeaders = new Set<string>();
  const headers = rawHeaders.map((h) => {
    if (seenHeaders.has(h)) return `__skip_${seenHeaders.size}`;
    seenHeaders.add(h);
    return h;
  });

  return lines.slice(1).map((line) => {
    const values = parseCSVLine(line);
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => {
      obj[h] = values[i]?.trim() ?? '';
    });
    return obj;
  });
}

function parseCSVLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      result.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  result.push(current);
  return result;
}

export function parseTallyCSV(text: string): TallyRegistration[] {
  const rows = parseCSV(text);
  return rows.map((r) => ({
    submission_id: r['submission_id'] || r['submissionid'] || '',
    respondent_id: r['respondent_id'] || r['respondentid'] || '',
    submitted_at: r['submitted_at'] || r['submittedat'] || '',
    form_id: r['form_id'] || r['formid'] || '',
    first_name: r['first_name'] || r['firstname'] || '',
    last_name: r['last_name'] || r['lastname'] || '',
    email: r['email'] || '',
    link_linkedin: r['link_linding'] || r['link_linkedin'] || '',
    gender: r['gender'] || '',
    study_program: r['study_program'] || '',
    faculty: r['faculty'] || '',
    level_of_education: r['level_of_education'] || '',
    is_in_final_year: r['is_in_final_year'] || '',
    activity_encounter: r['activity_encounter'] || '',
    gdpr_confirmed: r['gdpr_confirmed'] || '',
    studying_ghent: r['studying_ghent'] || '',
    can_send_resume: r['can_send_resume'] || '',
    is_proficient_in_dutch: r['is_proficient_in_dutch'] || '',
  }));
}

export function parseTicketTailorCSV(text: string): TicketTailorRegistration[] {  
  const rows = parseCSV(text);

  /** 
  DEBUGGING
  console.log('CSV-kolommen:', Object.keys(rows[0] ?? {}));

  console.table(
  rows.slice(0, 10).map((r) => ({
    checkedin: r['checkedin'],
    checked_in: r['checked_in'],
    resultaat:
      (r['checkedin'] || r['checked_in'] || '')
        .trim()
        .toLowerCase() === 'yes',
  }))
);**/

  return rows.map((r) => ({
    name: r['name'] || '',
    ticket_type: r['ticket_type'] || '',
    ticket_code: r['ticket_code'] || '',
    order_id: r['order_id'] || '',
    status: r['status'] || '',
    checked_in: (r['checkedin'] || r['checked_in'] || '').trim().toLowerCase() === 'yes',
    group_ticket_code: r['group_ticket_code'] || '',
    faculteit: r['faculteit'] || '',
    hoe_gevonden: r['hoe_heb_je_deze_activiteit_gevonden_via'] || r['hoe_gevonden'] || '',
    study_program: r['studierichting'] || r['study_program'] || '',
    studiejaar: r['studiejaar'] || '',
    buyer_name: r['buyer_name'] || '',
    email_address: r['email_address'] || r['email'] || '',
    ...parseTicketTailorIssued(
      r['issued_at'] || r['issued'] || r['date_issued'] || r['order_date'] || r['created_at'] || '',
    ),
  }));
}

export function parseFeedbackCSV(text: string): FeedbackImport[] {
  const rows = parseCSV(text);
  return rows.map((r) => ({
    submission_id: r['submission_id'] || r['submissionid'] || '',
    respondent_id: r['respondent_id'] || r['respondentid'] || '',
    submitted_at: r['submitted_at'] || r['submittedat'] || '',
    form_id: r['form_id'] || r['formid'] || '',
    email: r['email'] || '',
    vraag_1: r['vraag_1'] ? Number(r['vraag_1']) : undefined,
    vraag_2: r['vraag_2'] ? Number(r['vraag_2']) : undefined,
    vraag_3: r['vraag_3'] ? Number(r['vraag_3']) : undefined,
    wat_kon_beter: r['wat_kon_beter'] || '',
    favo_onderdeel: r['favo_onderdeel'] || '',
    andere_opmerkingen: r['andere_opmerkingen'] || '',
  }));
}

export function parseTicketTailorHTML(html: string): Partial<TicketTailorRegistration>[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const rows = doc.querySelectorAll('table tbody tr');
  const result: Partial<TicketTailorRegistration>[] = [];

  rows.forEach((row) => {
    const cells = row.querySelectorAll('td');
    if (cells.length >= 4) {
      const checkedInSvg = cells[5]?.querySelector('svg title')?.textContent || '';
      

      const ticketCode = cells[0]?.querySelector('a')?.textContent?.trim() || '';
      
      const issuedRaw = cells[4]?.textContent?.trim() || '';

      result.push({
        ticket_code: ticketCode,
        ticket_type: cells[1]?.textContent?.trim() || '',
        name: cells[2]?.textContent?.trim() || '',
        order_id: cells[3]?.textContent?.trim() || '',
        ...parseTicketTailorIssued(issuedRaw),
        checked_in: checkedInSvg.includes('Checked in'),
      });
          }
  });

  return result;
}
const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Datum van uitgifte. Staat er ook een uur bij, dan bewaren we het exacte
 * tijdstip in ingediend_op, zodat de timinganalyse het kan gebruiken.
 */
export function parseTicketTailorIssued(
  raw: string,
): Pick<TicketTailorRegistration, 'ingeschreven_op' | 'ingediend_op'> {
  // 25/02/2026 is dag/maand; JavaScript zou maand/dag lezen.
  const text = raw.trim().replace(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/, (_, d, m, y) => `${y}-${pad(+m)}-${pad(+d)}`);
  if (!text) return {};
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return { ingeschreven_op: text };

  const date = new Date(text);
  if (Number.isNaN(date.getTime())) return {};
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  if (!/\d{1,2}:\d{2}/.test(text)) return { ingeschreven_op: day };

  // Een tijdstip met zone is al exact; zonder zone is het Belgische tijd.
  const hasZone = /(Z|[+-]\d{2}:?\d{2}|GMT|UTC)$/i.test(text);
  return {
    ingeschreven_op: day,
    ingediend_op: hasZone
      ? date.toISOString()
      : brusselsLocalToIso(`${day}T${pad(date.getHours())}:${pad(date.getMinutes())}`) ?? undefined,
  };
}

export function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(e.target?.result as string);
    reader.onerror = reject;
    reader.readAsText(file, 'UTF-8');
  });
}