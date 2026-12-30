/** Telefoonnummers beginnen vaak met +; die zijn ongevaarlijk en blijven leesbaar. */
const PHONE_RE = /^\+[\d\s()./-]+$/;

/**
 * Eén CSV-cel. Tekst uit publieke formulieren die met = + - @ begint, zou Excel als
 * formule uitvoeren (en zo gegevens kunnen lekken); een apostrof ervoor maakt er tekst van.
 */
export function csvCell(value: unknown): string {
  let text = String(value ?? '');
  if (/^[\s]*[=+\-@]|^[\t\r]/.test(text) && !PHONE_RE.test(text) && !/^-?\d+([.,]\d+)?$/.test(text)) {
    text = `'${text}`;
  }
  return `"${text.replaceAll('"', '""')}"`;
}
