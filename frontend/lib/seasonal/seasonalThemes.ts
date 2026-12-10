export type SeasonalThemeId = 'none' | 'national-day' | 'christmas';

export interface SeasonalThemeConfig {
  id: Exclude<SeasonalThemeId, 'none'>;
  name: string;
  description: string;
  start: Date;
  end: Date;
  /** Whether the theme swaps out the default campus hero with dedicated full artwork. */
  replacesHero: boolean;
  /** Whether the theme takes over the DailyGiftBox corner slot with its own floating greeting. */
  replacesDailyGift: boolean;
}

/**
 * Centralized registry of all seasonal / holiday UI themes.
 * All timestamps use Vietnam time (UTC+07:00) so themes activate and expire
 * automatically without manual rollbacks, and remain ready to reuse every year.
 *
 * Preview any theme locally or in production via URL query:
 *   ?seasonal=christmas | ?seasonal=national-day | ?seasonal=none
 */
export const SEASONAL_THEMES: readonly SeasonalThemeConfig[] = [
  {
    id: 'national-day',
    name: 'Quốc Khánh 2/9',
    description: 'Giao diện Đại lễ Quốc Khánh 2 tháng 9 với cờ đỏ sao vàng và lời chào mừng.',
    start: new Date('2026-08-29T00:00:00+07:00'),
    end: new Date('2026-09-03T00:00:00+07:00'),
    replacesHero: true,
    replacesDailyGift: true,
  },
  {
    id: 'christmas',
    name: 'Giáng Sinh (Noel)',
    description: 'Giao diện Noel với dải đèn vàng, nhành thông, ruy băng nhung đỏ, tuyết rơi và Ông già Noel 3D.',
    // Active right now through the end of 26/12/2026 (Vietnam UTC+07:00).
    start: new Date('2026-12-01T00:00:00+07:00'),
    end: new Date('2026-12-27T00:00:00+07:00'),
    replacesHero: false,
    replacesDailyGift: false,
  },
] as const;

const VALID_THEME_IDS = new Set<SeasonalThemeId>(['none', 'national-day', 'christmas']);

export function getSeasonalThemeConfig(id: SeasonalThemeId): SeasonalThemeConfig | null {
  if (id === 'none') return null;
  return SEASONAL_THEMES.find((theme) => theme.id === id) ?? null;
}

export function isSeasonalThemeActive(
  id: Exclude<SeasonalThemeId, 'none'>,
  now = new Date(),
): boolean {
  const config = getSeasonalThemeConfig(id);
  if (!config) return false;
  return now >= config.start && now < config.end;
}

export function getActiveSeasonalTheme(now = new Date()): SeasonalThemeId {
  for (const theme of SEASONAL_THEMES) {
    if (now >= theme.start && now < theme.end) {
      return theme.id;
    }
  }
  return 'none';
}

export function parseSeasonalThemeOverride(search?: string | null): SeasonalThemeId | null {
  if (!search) return null;
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const raw = (params.get('seasonal') || params.get('theme') || '').trim().toLowerCase();
  if (!raw) return null;
  if (raw === 'noel' || raw === 'xmas') return 'christmas';
  if (raw === 'quoc-khanh' || raw === '2-9') return 'national-day';
  if (raw === 'default' || raw === 'off') return 'none';
  return VALID_THEME_IDS.has(raw as SeasonalThemeId) ? (raw as SeasonalThemeId) : null;
}
