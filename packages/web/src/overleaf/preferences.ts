import type { UiLocale } from '@texmesh/protocol';
import type { EditorFontFamily, EditorLineHeight, OverallTheme } from './cm6-theme.js';
import { detectInitialLocale } from '../texmesh/i18n/translations.js';

export type OverallThemeSetting = 'system' | 'light' | 'dark';
export type IdeLayoutMode =
  | 'side-by-side'
  | 'editor-only'
  | 'pdf-only'
  | 'focus'
  | 'detached-pdf';
export type EditorKeybindingMode = 'default' | 'vim' | 'emacs';
export type EditorEditMode = 'code' | 'visual';

export interface OverleafPreferences {
  locale: UiLocale;
  overallTheme: OverallThemeSetting;
  editorThemeId: string;
  fontSize: number;
  fontFamily: EditorFontFamily;
  lineHeight: EditorLineHeight;
  keybindings: EditorKeybindingMode;
  editorMode: EditorEditMode;
  wordWrap: boolean;
  autoCompile: boolean;
  autoCloseBrackets: boolean;
  showEditorToolbar: boolean;
  showEditorTabs: boolean;
  showBreadcrumbs: boolean;
  showSymbolPalette: boolean;
  enableLinter: boolean;
  enableEquationPreview: boolean;
  enableFloatingMenu: boolean;
  compileDraft: boolean;
  stopOnFirstError: boolean;
  pdfDarkMode: boolean;
  layoutMode: IdeLayoutMode;
}

const PREFS_KEY = 'texmesh_overleaf_prefs_v1';

export const DEFAULT_PREFS: OverleafPreferences = {
  locale: detectInitialLocale(),
  overallTheme: 'light',
  editorThemeId: 'overleaf',
  fontSize: 13,
  fontFamily: 'monaco',
  lineHeight: 'normal',
  keybindings: 'default',
  editorMode: 'code',
  wordWrap: true,
  autoCompile: false,
  autoCloseBrackets: true,
  showEditorToolbar: true,
  showEditorTabs: true,
  showBreadcrumbs: true,
  showSymbolPalette: false,
  enableLinter: true,
  enableEquationPreview: true,
  enableFloatingMenu: true,
  compileDraft: false,
  stopOnFirstError: false,
  pdfDarkMode: false,
  layoutMode: 'side-by-side',
};

export function resolveOverallTheme(setting: OverallThemeSetting): OverallTheme {
  if (setting === 'light' || setting === 'dark') return setting;
  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  ) {
    return 'dark';
  }
  return 'light';
}

export function loadPreferences(): OverleafPreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS, locale: detectInitialLocale() };
    const parsed = JSON.parse(raw) as Partial<OverleafPreferences>;
    return {
      ...DEFAULT_PREFS,
      ...parsed,
      locale: parsed.locale === 'en' || parsed.locale === 'es' ? parsed.locale : detectInitialLocale(),
    };
  } catch {
    return { ...DEFAULT_PREFS, locale: detectInitialLocale() };
  }
}

export function savePreferences(prefs: OverleafPreferences): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {}
}

export function applyDocumentTheme(themeSetting: OverallThemeSetting): OverallTheme {
  const resolved = resolveOverallTheme(themeSetting);
  if (typeof document !== 'undefined') {
    const html = document.documentElement;
    // Overleaf SCSS uses [data-theme='light'] for light mode and [data-theme='default'] / :root for dark mode
    html.setAttribute('data-theme', resolved === 'light' ? 'light' : 'default');
    html.setAttribute('data-bs-theme', resolved === 'light' ? 'light' : 'dark');
  }
  return resolved;
}
