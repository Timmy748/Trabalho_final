import { computed, readonly, ref, type ComputedRef, type DeepReadonly, type Ref } from 'vue';

export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

export interface UseThemePreferenceOptions {
  initialPreference?: ThemePreference | undefined;
  onSync?: ((preference: ThemePreference) => void | Promise<void>) | undefined;
}

export interface UseThemePreferenceReturn {
  preference: DeepReadonly<Ref<ThemePreference>>;
  resolvedTheme: ComputedRef<ResolvedTheme>;
  setThemePreference: (next: ThemePreference) => void;
}

export const THEME_STORAGE_KEY = 'courses.theme';
const DARK_MEDIA_QUERY = '(prefers-color-scheme: dark)';

const preference = ref<ThemePreference>('system');
const systemPrefersDark = ref<boolean>(false);
let activeMediaQuery: MediaQueryList | null = null;

function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system';
}

function readStoredPreference(): { ok: boolean; value: ThemePreference | null } {
  if (typeof window === 'undefined') {
    return { ok: false, value: null };
  }

  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    return {
      ok: true,
      value: isThemePreference(raw) ? raw : null,
    };
  } catch {
    return { ok: false, value: null };
  }
}

function writeStoredPreference(next: ThemePreference): void {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch {
    return;
  }
}

function applyThemeToDom(next: ThemePreference): void {
  if (typeof document === 'undefined') {
    return;
  }

  const root = document.documentElement;
  if (next === 'system') {
    delete root.dataset.theme;
    return;
  }

  root.dataset.theme = next;
}

function handleMediaChange(event: MediaQueryListEvent): void {
  systemPrefersDark.value = event.matches;
}

function syncMediaQuery(): void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    systemPrefersDark.value = false;
    return;
  }

  const mediaQuery = window.matchMedia(DARK_MEDIA_QUERY);
  systemPrefersDark.value = mediaQuery.matches;

  if (activeMediaQuery !== mediaQuery) {
    if (activeMediaQuery) {
      activeMediaQuery.removeEventListener('change', handleMediaChange);
    }
    mediaQuery.addEventListener('change', handleMediaChange);
    activeMediaQuery = mediaQuery;
  }
}

export function useThemePreference(
  options: UseThemePreferenceOptions = {},
): UseThemePreferenceReturn {
  const stored = readStoredPreference();
  if (stored.ok) {
    const initial = stored.value ?? options.initialPreference ?? 'system';
    preference.value = initial;
  } else if (options.initialPreference !== undefined) {
    preference.value = options.initialPreference;
  }

  syncMediaQuery();
  applyThemeToDom(preference.value);

  const resolvedTheme = computed<ResolvedTheme>(() => {
    if (preference.value === 'system') {
      return systemPrefersDark.value ? 'dark' : 'light';
    }
    return preference.value;
  });

  function setThemePreference(next: ThemePreference): void {
    preference.value = next;
    writeStoredPreference(next);
    applyThemeToDom(next);
    if (options.onSync) {
      void Promise.resolve(options.onSync(next)).catch(() => undefined);
    }
  }

  return {
    preference: readonly(preference),
    resolvedTheme,
    setThemePreference,
  };
}
