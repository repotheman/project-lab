export type ThemeMode = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'labbuddy-theme';
export const THEME_CHANNEL_NAME = 'labbuddy-theme';
export const DEFAULT_THEME_MODE: ThemeMode = 'light';

export const THEME_MODES: readonly ThemeMode[] = ['light', 'dark', 'system'];

export function isThemeMode(value: unknown): value is ThemeMode {
  return value === 'light' || value === 'dark' || value === 'system';
}

export function parseThemeMode(value: unknown): ThemeMode {
  return isThemeMode(value) ? value : DEFAULT_THEME_MODE;
}

export function resolveTheme(mode: ThemeMode, systemPrefersDark: boolean): ResolvedTheme {
  if (mode === 'dark') return 'dark';
  if (mode === 'light') return 'light';
  return systemPrefersDark ? 'dark' : 'light';
}

/**
 * Blocking inline script run before first paint to prevent light/dark flash.
 * Reads only the dedicated non-sensitive appearance key (`labbuddy-theme`).
 */
export const THEME_INIT_SCRIPT = `(function(){try{var k='${THEME_STORAGE_KEY}';var v=null;try{v=window.localStorage.getItem(k)}catch(e){}var m=(v==='light'||v==='dark'||v==='system')?v:'${DEFAULT_THEME_MODE}';var d=m==='dark'||(m==='system'&&window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches);var r=d?'dark':'light';var el=document.documentElement;el.dataset.theme=r;el.dataset.themeMode=m;el.classList.toggle('dark',d);el.style.colorScheme=r;}catch(e){}})();`;
