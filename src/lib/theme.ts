/**
 * The two page backgrounds, as plain hex.
 *
 * `--background` is authored in oklch, which the browser understands but the
 * `theme-color` meta tag cannot be trusted with on older Safari. These are the
 * sRGB equivalents, kept here so the meta tag and the CSS cannot drift apart
 * silently: change one and this file is the place the other looks.
 */
export const THEME_COLORS = {
  light: '#f7f7fb',
  dark: '#14151f',
} as const;

/** Dark is what a visitor gets before they express a preference. */
export const DEFAULT_THEME = 'dark';
