import type { SlidesThemeTokens } from '@dbx-tools/slides/embed';

type Supports = (property: string, value: string) => boolean;
type ValueToken = Exclude<keyof SlidesThemeTokens, 'fontStylesheets'>;

const mix = (color: string, percent: number) =>
  `color-mix(in srgb, ${color} ${percent}%, transparent)`;

/** The property a value must be valid for, and the chrome variables it sets. */
const TOKENS: Record<ValueToken, [string, (value: string) => Record<string, string>]> = {
  fontFamily: ['font-family', (value) => ({ '--pt-text': value, '--pt-display': value })],
  headingFontFamily: ['font-family', (value) => ({ '--pt-display': value })],
  monoFontFamily: ['font-family', (value) => ({ '--pt-mono': value })],
  radius: [
    'border-top-left-radius',
    (value) => ({
      '--pt-radius-sm': `calc(${value} * 2 / 3)`,
      '--pt-radius': value,
      '--pt-radius-lg': `calc(${value} * 4 / 3)`,
    }),
  ],
  background: ['color', (value) => ({ '--pt-paper': value })],
  foreground: ['color', (value) => ({ '--pt-ink': value, '--pt-ink-2': value })],
  muted: ['color', (value) => ({ '--pt-plate': value })],
  mutedForeground: ['color', (value) => ({ '--pt-titanium': value })],
  border: ['color', (value) => ({ '--pt-hair': value, '--pt-hair-soft': mix(value, 50) })],
  primary: ['color', (value) => ({ '--pt-solid': value })],
  primaryForeground: [
    'color',
    (value) => ({
      '--pt-solid-text': value,
      '--pt-hair-on-ink': mix(value, 26),
      '--pt-plate-on-ink': mix(value, 16),
      '--pt-plate-on-ink-open': mix(value, 24),
    }),
  ],
  notificationBackground: ['color', (value) => ({ '--pt-note': value })],
  notificationForeground: ['color', (value) => ({ '--pt-note-text': value })],
  notificationBorder: ['color', (value) => ({ '--pt-note-border': value })],
  errorBackground: ['color', (value) => ({ '--pt-note-error': value })],
  errorForeground: ['color', (value) => ({ '--pt-note-error-text': value })],
};

/** The chrome variables for the host's tokens. A value the browser cannot use is left out. */
export function hostThemeVariables(
  tokens: SlidesThemeTokens,
  supports: Supports,
): Record<string, string> {
  const variables: Record<string, string> = {};
  for (const [name, [property, assign]] of Object.entries(TOKENS)) {
    const value = tokens[name as ValueToken];
    // supports() accepts any var(), which would resolve to nothing inside the frame.
    if (value === undefined || /\b(?:var|env|attr)\(/i.test(value) || !supports(property, value)) {
      continue;
    }
    Object.assign(variables, assign(value));
  }
  return variables;
}

let applied: string[] = [];

/** Replaces the previous host tokens on the document. */
export function applyHostTokens(tokens: SlidesThemeTokens = {}): void {
  const { style } = document.documentElement;
  for (const name of applied) style.removeProperty(name);
  const variables = hostThemeVariables(tokens, (property, value) => CSS.supports(property, value));
  applied = Object.keys(variables);
  for (const [name, value] of Object.entries(variables)) style.setProperty(name, value);

  const wanted = new Set(
    (tokens.fontStylesheets ?? []).flatMap((href) => {
      const url = URL.parse(href, location.origin);
      return url && /^https?:$/.test(url.protocol) ? [url.href] : [];
    }),
  );
  // Links already loaded stay in place, so a light and dark change does not reload the fonts.
  for (const link of document.querySelectorAll<HTMLLinkElement>('link[data-host-fonts]')) {
    if (!wanted.delete(link.href)) link.remove();
  }
  for (const href of wanted) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.dataset.hostFonts = '';
    document.head.append(link);
  }
}
