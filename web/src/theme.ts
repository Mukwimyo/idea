const themeKey = 'npc-admin-theme';

export function parseTheme(value: string | null) {
  return value === 'light' || value === 'dark' ? value : 'system';
}

export type Theme = ReturnType<typeof parseTheme>;

export function readTheme(read: (key: string) => string | null): Theme {
  try {
    return parseTheme(read(themeKey));
  } catch {
    return 'system';
  }
}

export function applyTheme(theme: Theme): void {
  if (theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}

export function saveTheme(theme: Theme): Theme {
  try {
    window.localStorage.setItem(themeKey, theme);
    return theme;
  } catch {
    return 'system';
  }
}
