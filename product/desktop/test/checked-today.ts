// A check time for page tests that must read "today" at any hour (issue 79): five minutes before `now`, but never
// before that day's local midnight, so a run between 00:00 and 00:05 doesn't see "yesterday at 11:56 PM". The helper
// the tests run reads the real clock, so the clock itself can't be pinned. A run that crosses midnight between making
// the copy and running the helper (under a second) can still read "yesterday".
export function checkedToday(now: Date = new Date()): Date {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return new Date(Math.max(now.getTime() - 5 * 60_000, midnight.getTime()));
}
