import { expect, test } from 'bun:test';
import { hostThemeVariables } from '../src/host-theme.ts';

const supported = (_property: string, value: string) => value !== 'nonsense';

test('sets the chrome variables of each token and leaves the rest alone', () => {
  expect(hostThemeVariables({}, supported)).toEqual({});
  expect(
    hostThemeVariables(
      { fontFamily: 'Georgia', headingFontFamily: 'Didot', radius: '6px', primary: '#f00' },
      supported,
    ),
  ).toEqual({
    '--pt-text': 'Georgia',
    '--pt-display': 'Didot',
    '--pt-radius-sm': 'calc(6px * 2 / 3)',
    '--pt-radius': '6px',
    '--pt-radius-lg': 'calc(6px * 4 / 3)',
    '--pt-solid': '#f00',
  });
});

test('leaves out values the browser rejects or cannot resolve inside the frame', () => {
  expect(
    hostThemeVariables(
      { background: 'nonsense', foreground: 'var(--host)', primary: 'rgb(from var(--a) r g b)' },
      supported,
    ),
  ).toEqual({});
});

test('keeps enabled controls in foreground ink instead of the muted label color', () => {
  expect(
    hostThemeVariables({ foreground: '#111827', mutedForeground: '#64748b' }, supported),
  ).toEqual({
    '--pt-ink': '#111827',
    '--pt-ink-2': '#111827',
    '--pt-titanium': '#64748b',
  });
  expect(hostThemeVariables({ mutedForeground: '#64748b' }, supported)).toEqual({
    '--pt-titanium': '#64748b',
  });
});
