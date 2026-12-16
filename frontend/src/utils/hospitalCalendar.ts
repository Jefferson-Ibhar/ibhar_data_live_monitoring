/** Calendar dates as seen in the hospital's timezone. Shared by the seasonal theme schedulers. */
export const HOSPITAL_TIME_ZONE = 'Asia/Kolkata';

/** India has no daylight saving, so the offset is constant. Used only to build midnight instants. */
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** Upper bound between checks, so a sleeping TV or a corrected system clock is noticed quickly. */
const MAX_CHECK_INTERVAL_MS = 60_000;

const hospitalDateFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: HOSPITAL_TIME_ZONE,
  calendar: 'gregory',
  numberingSystem: 'latn',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
});

/** Month is 1-12. */
export const getHospitalDate = (now: Date): { year: number; month: number; day: number } => {
  const parts = hospitalDateFormat.formatToParts(now);
  const read = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value);
  return { year: read('year'), month: read('month'), day: read('day') };
};

/** Midnight IST at the start of the given date. Month is 1-12; day overflow rolls over. */
export const hospitalMidnight = (year: number, month: number, day: number): Date =>
  new Date(Date.UTC(year, month - 1, day) - IST_OFFSET_MS);

/** Time until the next check: the next midnight IST, or one minute, whichever comes first. */
export const getNextCheckDelay = (now: Date = new Date()): number => {
  const { year, month, day } = getHospitalDate(now);
  const untilMidnight = hospitalMidnight(year, month, day + 1).getTime() - now.getTime();
  return Math.min(Math.max(untilMidnight, 1), MAX_CHECK_INTERVAL_MS);
};

/**
 * Calls `onCheck` at every midnight IST and at least once a minute in between, plus whenever the
 * tab becomes visible again. Returns a function that removes the timer and listener.
 */
export const watchHospitalDate = (onCheck: () => void): (() => void) => {
  let timer: ReturnType<typeof setTimeout>;
  const schedule = () => {
    timer = setTimeout(() => {
      onCheck();
      schedule();
    }, getNextCheckDelay());
  };
  schedule();
  document.addEventListener('visibilitychange', onCheck);
  return () => {
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', onCheck);
  };
};
