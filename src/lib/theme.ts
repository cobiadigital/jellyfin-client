/**
 * Gallery Wall themes: Night (default, dark rooms) and Linen (bright rooms), or follow the
 * system. Sets data-theme on <html> and keeps the browser's theme-color in step.
 */
import { settings } from './session.svelte';

export type ThemePref = 'night' | 'linen' | 'system';

const GROUND = { night: '#0e0d0c', linen: '#efe9df' };
const light = matchMedia('(prefers-color-scheme: light)');

export function applyTheme(pref: ThemePref = settings.theme) {
  const theme = pref === 'system' ? (light.matches ? 'linen' : 'night') : pref;
  const root = document.documentElement;
  if (theme === 'linen') root.setAttribute('data-theme', 'linen');
  else root.removeAttribute('data-theme');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', GROUND[theme]);
}

light.addEventListener('change', () => settings.theme === 'system' && applyTheme());
