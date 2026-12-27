/**
 * Special service dates (in America/New_York time) that use the faster
 * livestream polling schedule:
 *   - 15s cache TTL from 6:00 AM to 11:00 PM ET
 *   - 60s cache TTL overnight (11:00 PM to 6:00 AM ET)
 *
 * Supported entry formats:
 *   - "MM-DD"      recurring every year (fast-poll only)
 *   - "YYYY-MM-DD" one-off specific date (fast-poll only)
 *   - { date: "MM-DD" | "YYYY-MM-DD", times: ["17:00", "19:00"], label?: "Christmas Eve" }
 *     fast-poll + feeds the next upcoming service countdown in Framer
 */
export const FAST_POLL_DATES = [
  { date: "12-24", times: ["14:30", "16:15", "18:00"], label: "Christmas Eve" },
  // { date: "2027-03-26", times: ["19:00"], label: "Good Friday" },
];
