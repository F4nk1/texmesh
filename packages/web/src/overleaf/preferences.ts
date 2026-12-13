import type { EditorFontFamily, EditorLineHeight, OverallTheme } from './cm6-theme.js';

export type IdeLayoutMode = 'side-by-side' | 'editor-only' | 'pdf-only';

export interface OverleafPreferences {
  overallTheme: OverallTheme;
  editorThemeId: string;
  fontSize: number;
  fontFamily: EditorFontFamily;
  lineHeight: EditorLineHeight;
  wordWrap: boolean;
  autoCompile: boolean;
  autoCloseBrackets: boolean;
  showEditorToolbar: boolean;
  showEditorTabs: boolean;
  pdfDarkMode: boolean;
  layoutMode: IdeLayoutMode;
}

const PREFS_KEY = 'texmesh_overleaf_prefs_v1';

export const DEFAULT_PREFS: OverleafPreferences = {
  overallTheme: 'light',
  editorThemeId: 'overleaf',
  fontSize: 13,
  fontFamily: 'monaco',
  lineHeight: 'normal',
  wordWrap: true,
  autoCompile: false,
  autoCloseBrackets: true,
  showEditorToolbar: true,
  showEditorTabs: false,
  pdfDarkMode: false,
  layoutMode: 'side-by-side',
};

export function loadPreferences(): OverleafPreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    return { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<OverleafPreferences>) };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePreferences(prefs: OverleafPreferences): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {}
}

export function applyDocumentTheme(theme: OverallTheme): void {
  if (typeof document === 'undefined') return;
  const html = document.documentElement;
  // Overleaf SCSS uses [data-theme='light'] for light mode and [data-theme='default'] / :root for dark mode
  html.setAttribute('data-theme', theme === 'light' ? 'light' : 'default');
  html.setAttribute('data-bs-theme', theme === 'light' ? 'light' : 'dark');
}
