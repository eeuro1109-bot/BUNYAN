export const locales = Object.freeze(['ar', 'en'] as const);
export type Locale = typeof locales[number];
export const defaultLocale: Locale = 'ar';
export const language = Object.freeze({
  ar: { direction: 'rtl', ready: 'جاهز' },
  en: { direction: 'ltr', ready: 'Ready' },
} as const);
