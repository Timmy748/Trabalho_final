import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  THEME_STORAGE_KEY,
  useThemePreference,
} from '@/composables/theme/useThemePreference';

interface MockMediaQueryList extends MediaQueryList {
  triggerChange: (matches: boolean) => void;
}

function createMatchMediaMock(initialMatches: boolean): MockMediaQueryList {
  let currentMatches = initialMatches;
  const listeners = new Set<(event: MediaQueryListEvent) => void>();

  const mediaQuery = {
    get matches() {
      return currentMatches;
    },
    media: '(prefers-color-scheme: dark)',
    onchange: null,
    addEventListener: vi.fn((type: string, listener: EventListenerOrEventListenerObject) => {
      if (type === 'change' && typeof listener === 'function') {
        listeners.add(listener);
      }
    }),
    removeEventListener: vi.fn((type: string, listener: EventListenerOrEventListenerObject) => {
      if (type === 'change' && typeof listener === 'function') {
        listeners.delete(listener);
      }
    }),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(() => true),
    triggerChange(nextMatches: boolean) {
      currentMatches = nextMatches;
      const event = {
        matches: nextMatches,
        media: '(prefers-color-scheme: dark)',
      } as MediaQueryListEvent;
      for (const listener of listeners) {
        listener(event);
      }
    },
  };

  return mediaQuery as MockMediaQueryList;
}

describe('useThemePreference', () => {
  let mockMedia: MockMediaQueryList;

  beforeEach(() => {
    window.localStorage.clear();
    delete document.documentElement.dataset.theme;
    mockMedia = createMatchMediaMock(false);
    vi.stubGlobal('matchMedia', vi.fn(() => mockMedia));
  });

  it('defaults to system preference when localStorage is empty and removes data-theme', () => {
    document.documentElement.dataset.theme = 'dark';

    const { preference, resolvedTheme } = useThemePreference();

    expect(preference.value).toBe('system');
    expect(resolvedTheme.value).toBe('light');
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });

  it('hydrates from localStorage and applies data-theme to documentElement', () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'dark');

    const { preference, resolvedTheme } = useThemePreference();

    expect(preference.value).toBe('dark');
    expect(resolvedTheme.value).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('ignores invalid stored values and falls back to system', () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'sepia');

    const { preference, resolvedTheme } = useThemePreference();

    expect(preference.value).toBe('system');
    expect(resolvedTheme.value).toBe('light');
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });

  it('persists light, dark, and system preferences and updates data-theme', () => {
    const { preference, resolvedTheme, setThemePreference } = useThemePreference();

    setThemePreference('dark');
    expect(preference.value).toBe('dark');
    expect(resolvedTheme.value).toBe('dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');

    setThemePreference('light');
    expect(preference.value).toBe('light');
    expect(resolvedTheme.value).toBe('light');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');

    setThemePreference('system');
    expect(preference.value).toBe('system');
    expect(resolvedTheme.value).toBe('light');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('system');
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });

  it('reacts to prefers-color-scheme media query changes only when preference is system', () => {
    mockMedia = createMatchMediaMock(true);
    vi.stubGlobal('matchMedia', vi.fn(() => mockMedia));

    const { resolvedTheme, setThemePreference } = useThemePreference();
    expect(resolvedTheme.value).toBe('dark');

    mockMedia.triggerChange(false);
    expect(resolvedTheme.value).toBe('light');

    setThemePreference('light');
    mockMedia.triggerChange(true);
    expect(resolvedTheme.value).toBe('light');

    setThemePreference('system');
    expect(resolvedTheme.value).toBe('dark');
  });

  it('uses initialPreference fallback when storage is empty and invokes onSync callback', () => {
    const onSync = vi.fn();

    const { preference, resolvedTheme, setThemePreference } = useThemePreference({
      initialPreference: 'dark',
      onSync,
    });

    expect(preference.value).toBe('dark');
    expect(resolvedTheme.value).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');

    setThemePreference('light');
    expect(onSync).toHaveBeenCalledTimes(1);
    expect(onSync).toHaveBeenCalledWith('light');
  });
});
