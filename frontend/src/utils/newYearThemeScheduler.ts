import { getHospitalDate, HOSPITAL_TIME_ZONE, hospitalMidnight } from './hospitalCalendar.ts';

/**
 * Annual schedule for the New Year theme: active December 30 to January 30 (inclusive), every year.
 *
 * The season spans two calendar years, so it is identified by the year being celebrated: the
 * season for 2027 runs from December 30, 2026 to January 30, 2027. Dates are read in the hospital
 * timezone, nothing is stored and no API is called.
 */
export interface NewYearThemeStatus {
  isActive: boolean;
  timeZone: string;
  /** The year being welcomed. Outside the season, the one the next season will welcome. */
  celebrationYear: number;
  /** Start of the next December 30 (IST). During the season this is the following season's. */
  nextActivation: Date;
  /** The instant the current or upcoming season ends: January 31, 00:00 IST. */
  nextDeactivation: Date;
}

const seasonStart = (celebrationYear: number) => hospitalMidnight(celebrationYear - 1, 12, 30);
const seasonEnd = (celebrationYear: number) => hospitalMidnight(celebrationYear, 1, 31);

/** The season in progress, or the next one: this year's until January 30 has passed. */
export const getCelebrationYear = (now: Date = new Date()): number => {
  const { year } = getHospitalDate(now);
  return now < seasonEnd(year) ? year : year + 1;
};

export const isNewYearThemeActive = (now: Date = new Date()): boolean => now >= seasonStart(getCelebrationYear(now));

export const getNextNewYearActivationDate = (now: Date = new Date()): Date => {
  const celebrationYear = getCelebrationYear(now);
  const start = seasonStart(celebrationYear);
  return start > now ? start : seasonStart(celebrationYear + 1);
};

export const getNewYearThemeStatus = (now: Date = new Date()): NewYearThemeStatus => {
  const celebrationYear = getCelebrationYear(now);
  return {
    isActive: isNewYearThemeActive(now),
    timeZone: HOSPITAL_TIME_ZONE,
    celebrationYear,
    nextActivation: getNextNewYearActivationDate(now),
    nextDeactivation: seasonEnd(celebrationYear),
  };
};
