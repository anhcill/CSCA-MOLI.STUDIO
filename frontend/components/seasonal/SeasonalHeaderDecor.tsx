'use client';

import type { SeasonalThemeId } from '@/lib/seasonal/seasonalThemes';
import NationalDayHeaderDecor from './national-day/NationalDayHeaderDecor';
import ChristmasHeaderDecor from './christmas/ChristmasHeaderDecor';

export default function SeasonalHeaderDecor({ theme }: { theme: SeasonalThemeId }) {
  if (theme === 'national-day') {
    return <NationalDayHeaderDecor />;
  }
  if (theme === 'christmas') {
    return <ChristmasHeaderDecor />;
  }
  return null;
}
