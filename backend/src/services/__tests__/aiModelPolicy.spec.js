const {
  PROVIDERS,
  MODELS,
  getDefaultModel,
  isAllowedModel,
  normalizeProvider,
} = require('../../config/aiModelPolicy');

describe('AI model policy', () => {
  test('keeps the required tier and MoliPet defaults', () => {
    expect(MODELS).toEqual({
      PREMIUM: 'ag/gemini-4-hydrogen-medium',
      FREE: 'ag/gemini-4-hydrogen-medium',
      MOLI_PET: 'ag/gemini-3-flash',
      ADMIN_REVIEW: 'ag/gemini-4-hydrogen-high',
      ADMIN_REVIEW_FALLBACK: 'ag/gemini-4-carbon-medium',
    });
    expect(getDefaultModel(PROVIDERS.NINE_ROUTER, 'premium')).toBe(MODELS.PREMIUM);
    expect(getDefaultModel(PROVIDERS.NINE_ROUTER, 'free')).toBe(MODELS.FREE);
  });

  test('only accepts 9Router and DeepSeek provider/model pairs', () => {
    expect(normalizeProvider('9ROUTER')).toBe(PROVIDERS.NINE_ROUTER);
    expect(normalizeProvider('deepseek')).toBe(PROVIDERS.DEEPSEEK);
    expect(normalizeProvider('legacy-provider')).toBe(PROVIDERS.NINE_ROUTER);
    expect(isAllowedModel(PROVIDERS.NINE_ROUTER, MODELS.PREMIUM)).toBe(true);
    expect(isAllowedModel(PROVIDERS.DEEPSEEK, 'deepseek-v4-pro')).toBe(true);
    expect(isAllowedModel(PROVIDERS.DEEPSEEK, MODELS.PREMIUM)).toBe(false);
  });
});
