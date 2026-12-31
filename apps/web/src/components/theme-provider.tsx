'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  DEFAULT_THEME_MODE,
  THEME_CHANNEL_NAME,
  THEME_STORAGE_KEY,
  isThemeMode,
  parseThemeMode,
  resolveTheme,
  type ResolvedTheme,
  type ThemeMode,
} from '../lib/theme';

type ThemeContextValue = {
  mode: ThemeMode;
  resolvedTheme: ResolvedTheme;
  setMode: (next: ThemeMode) => void;
};

const ThemeContext = createContext<ThemeContextValue>({
  mode: DEFAULT_THEME_MODE,
  resolvedTheme: 'light',
  setMode: () => {},
});

function readStoredMode(): ThemeMode {
  if (typeof window === 'undefined') return DEFAULT_THEME_MODE;
  try {
    return parseThemeMode(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return DEFAULT_THEME_MODE;
  }
}

function writeStoredMode(mode: ThemeMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // Ignore storage quota/privacy mode failures; in-memory theme still applies.
  }
}

function readSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function applyThemeToDocument(mode: ThemeMode, resolved: ResolvedTheme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.theme = resolved;
  root.dataset.themeMode = mode;
  root.classList.toggle('dark', resolved === 'dark');
  root.style.colorScheme = resolved;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>(DEFAULT_THEME_MODE);
  const [systemDark, setSystemDark] = useState<boolean>(false);
  const [hydrated, setHydrated] = useState(false);

  // Sync client state on mount from storage / init script without SSR mismatch.
  useEffect(() => {
    const initialMode = readStoredMode();
    const initialDark = readSystemPrefersDark();
    setModeState(initialMode);
    setSystemDark(initialDark);
    applyThemeToDocument(initialMode, resolveTheme(initialMode, initialDark));
    setHydrated(true);
  }, []);

  // Keep DOM synchronized whenever mode or OS preference changes.
  useEffect(() => {
    if (!hydrated) return;
    applyThemeToDocument(mode, resolveTheme(mode, systemDark));
  }, [hydrated, mode, systemDark]);

  // Listen to OS color-scheme changes for System mode.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    if (typeof media.addEventListener === 'function') {
      media.addEventListener('change', onChange);
      return () => media.removeEventListener('change', onChange);
    }
    media.addListener(onChange);
    return () => media.removeListener(onChange);
  }, []);

  // Cross-tab synchronization via storage event + BroadcastChannel fallback.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onStorage = (event: StorageEvent) => {
      if (event.key !== THEME_STORAGE_KEY && event.key !== null) return;
      const next = parseThemeMode(event.newValue);
      setModeState(next);
    };
    window.addEventListener('storage', onStorage);

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        channel = new BroadcastChannel(THEME_CHANNEL_NAME);
        channel.onmessage = (event: MessageEvent) => {
          if (isThemeMode(event.data)) setModeState(event.data);
        };
      } catch {
        channel = null;
      }
    }

    return () => {
      window.removeEventListener('storage', onStorage);
      if (channel) channel.close();
    };
  }, []);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    writeStoredMode(next);
    applyThemeToDocument(next, resolveTheme(next, readSystemPrefersDark()));
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        const channel = new BroadcastChannel(THEME_CHANNEL_NAME);
        channel.postMessage(next);
        channel.close();
      } catch {
        // Storage event still syncs across tabs where supported.
      }
    }
  }, []);

  const resolvedTheme = resolveTheme(mode, systemDark);
  const value = useMemo<ThemeContextValue>(
    () => ({ mode, resolvedTheme, setMode }),
    [mode, resolvedTheme, setMode],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
