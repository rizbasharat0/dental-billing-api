import type { ClaimStatus } from './api';

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

/** Integer cents to "$1,234.56". All money stays in cents until display. */
export const money = (cents: number) => usd.format(cents / 100);

/** "2026-12-01" to "Dec 1, 2026", read as a calendar date (no time-zone shift). */
export function date(value: string) {
  const [y, m, d] = value.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export const dateTime = (iso: string) =>
  new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export const STATUS_LABEL: Record<ClaimStatus, string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Submitted',
  ACCEPTED: 'Accepted',
  REJECTED: 'Rejected',
  PAID: 'Paid',
  PARTIALLY_PAID: 'Partially paid',
  DENIED: 'Denied',
};

/** "$12.34" or "12.34" typed by a person, to integer cents. NaN when invalid. */
export function toCents(input: string): number {
  const cleaned = input.replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return Number.NaN;
  const [whole, frac = ''] = cleaned.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}

/** Claim adjustment reason codes the mock 835 uses, in plain words. */
export const ADJUSTMENT_REASON: Record<string, string> = {
  'CO-45': 'charge is above the payer fee schedule',
  'CO-27': 'coverage had ended',
};

/** Plain-language names for the CDT codes the mock payer recognises. */
export const CDT_CODES: Record<string, string> = {
  D0120: 'Periodic exam',
  D0140: 'Limited exam',
  D0150: 'Comprehensive exam',
  D0210: 'Full-mouth X-rays',
  D0220: 'Single periapical X-ray',
  D0274: 'Bitewing X-rays (4)',
  D0330: 'Panoramic X-ray',
  D1110: 'Adult cleaning',
  D1120: 'Child cleaning',
  D1206: 'Fluoride varnish',
  D1208: 'Fluoride',
  D1351: 'Sealant',
  D2140: 'Amalgam filling, 1 surface',
  D2150: 'Amalgam filling, 2 surfaces',
  D2330: 'Composite filling, front tooth',
  D2391: 'Composite filling, back tooth, 1 surface',
  D2392: 'Composite filling, back tooth, 2 surfaces',
  D2740: 'Porcelain crown',
  D2750: 'Porcelain-fused-to-metal crown',
  D3310: 'Root canal, front tooth',
  D3330: 'Root canal, molar',
  D4341: 'Deep cleaning, 4+ teeth in a quadrant',
  D4342: 'Deep cleaning, 1-3 teeth in a quadrant',
  D4910: 'Gum disease maintenance',
  D7140: 'Extraction',
  D7210: 'Surgical extraction',
  D9110: 'Emergency pain relief',
};
