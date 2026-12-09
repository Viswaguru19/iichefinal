/** Ujwala Raaga Peta may file the report for IDP events only. */
const UJWALA_IDP_REPORT_USER_ID = '2f7c3e17-1338-4dc8-9453-356de7787c1b';

export function isIdpEventTitle(title: string | null | undefined): boolean {
  return /\bidp\b/i.test(String(title || ''));
}

export function canUjwalaUploadIdpReport(
  userId: string | null | undefined,
  eventTitle: string | null | undefined,
): boolean {
  return userId === UJWALA_IDP_REPORT_USER_ID && isIdpEventTitle(eventTitle);
}
