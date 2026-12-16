import { useSyncExternalStore } from 'react';
import { watchHospitalDate } from '../utils/hospitalCalendar';
import { getCelebrationYear, isNewYearThemeActive } from '../utils/newYearThemeScheduler';

const getSnapshot = () => (isNewYearThemeActive() ? getCelebrationYear() : null);

/** The year being welcomed from December 30 to January 30 (IST), otherwise null. Switches by itself. */
export const useNewYearTheme = (): number | null => useSyncExternalStore(watchHospitalDate, getSnapshot);
