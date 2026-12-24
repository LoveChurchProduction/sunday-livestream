/**
 * Special service dates (in America/New_York time) that use the faster
 * livestream polling schedule:
 *   - 15s cache TTL from 6:00 AM to 11:00 PM ET
 *   - 60s cache TTL overnight (11:00 PM to 6:00 AM ET)
 *
 * Supported formats:
 *   - "MM-DD"      recurring every year (e.g. "12-24")
 *   - "YYYY-MM-DD" one-off specific date (e.g. "2027-03-26")
 */
export const FAST_POLL_DATES = [
  "12-24", // Christmas Eve
];
