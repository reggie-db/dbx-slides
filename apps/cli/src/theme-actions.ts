import { THEME_RECORDS } from '@turboslide/theme/themes';
import type { ThemeId } from '@turboslide/schema/brand';
import type { FontId } from '@turboslide/schema/fonts';

/** One row of `theme.list`. */
export type ThemeRow = {
  id: ThemeId;
  name: string;
  sentence: string;
  defaultAppearance: 'light' | 'dark';
  fonts: { display: FontId; text: FontId };
  tokens: { light: Record<string, string>; dark: Record<string, string> };
};

/** The one implementation of theme.list: every record of the library in the picker's order. */
export function themeList(): { themes: ThemeRow[] } {
  return {
    themes: THEME_RECORDS.map((theme) => ({
      id: theme.id,
      name: theme.name,
      sentence: theme.sentence,
      defaultAppearance: theme.defaultAppearance,
      fonts: { ...theme.fonts },
      tokens: { light: { ...theme.tokens.light }, dark: { ...theme.tokens.dark } },
    })),
  };
}
