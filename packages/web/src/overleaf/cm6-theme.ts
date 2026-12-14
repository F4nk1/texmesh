/**
 * Overleaf CE CodeMirror 6 theme engine & syntax class highlighter.
 * Adapted directly from Overleaf Community Edition (`source-editor/extensions/theme.ts`
 * and `source-editor/extensions/class-highlighter.ts`, AGPL-3.0).
 */
import { EditorView } from '@codemirror/view';
import { Compartment, type Extension } from '@codemirror/state';
import { syntaxHighlighting } from '@codemirror/language';
import { tagHighlighter, tags } from '@lezer/highlight';

import overleafLightJson from './cm6-themes/overleaf.json';
import overleafDarkJson from './cm6-themes/overleaf_dark.json';
import textmateJson from './cm6-themes/textmate.json';
import monokaiJson from './cm6-themes/monokai.json';
import draculaJson from './cm6-themes/dracula.json';
import solarizedLightJson from './cm6-themes/solarized_light.json';
import solarizedDarkJson from './cm6-themes/solarized_dark.json';
import githubJson from './cm6-themes/github.json';
import xcodeJson from './cm6-themes/xcode.json';
import tomorrowJson from './cm6-themes/tomorrow.json';
import tomorrowNightJson from './cm6-themes/tomorrow_night.json';
import twilightJson from './cm6-themes/twilight.json';
import nordDarkJson from './cm6-themes/nord_dark.json';
import cobaltJson from './cm6-themes/cobalt.json';
import eclipseJson from './cm6-themes/eclipse.json';
import dreamweaverJson from './cm6-themes/dreamweaver.json';

export type OverallTheme = 'light' | 'dark';
export type EditorFontFamily = 'monaco' | 'lucida' | 'opendyslexicmono';
export type EditorLineHeight = 'compact' | 'normal' | 'wide';

export const EDITOR_FONT_FAMILIES: Record<EditorFontFamily, string[]> = {
  monaco: ['Monaco', 'Menlo', 'Ubuntu Mono', 'Consolas', 'monospace'],
  lucida: ['Lucida Console', 'Source Code Pro', 'monospace'],
  opendyslexicmono: ['OpenDyslexic Mono', 'monospace'],
};

export const EDITOR_LINE_HEIGHTS: Record<EditorLineHeight, number> = {
  compact: 1.33,
  normal: 1.6,
  wide: 2,
};

interface Cm6ThemeDef {
  dark: boolean;
  theme: Record<string, Record<string, string>>;
  highlightStyle: Record<string, Record<string, string>>;
}

export const OVERLEAF_EDITOR_THEMES: Array<{
  id: string;
  label: string;
  dark: boolean;
  def: Cm6ThemeDef;
}> = [
  { id: 'overleaf', label: 'TeXMesh Light (Classic)', dark: false, def: overleafLightJson as unknown as Cm6ThemeDef },
  { id: 'overleaf_dark', label: 'TeXMesh Dark (Classic)', dark: true, def: overleafDarkJson as unknown as Cm6ThemeDef },
  { id: 'textmate', label: 'TextMate', dark: false, def: textmateJson as unknown as Cm6ThemeDef },
  { id: 'github', label: 'GitHub', dark: false, def: githubJson as unknown as Cm6ThemeDef },
  { id: 'xcode', label: 'Xcode', dark: false, def: xcodeJson as unknown as Cm6ThemeDef },
  { id: 'eclipse', label: 'Eclipse', dark: false, def: eclipseJson as unknown as Cm6ThemeDef },
  { id: 'dreamweaver', label: 'Dreamweaver', dark: false, def: dreamweaverJson as unknown as Cm6ThemeDef },
  { id: 'solarized_light', label: 'Solarized Light', dark: false, def: solarizedLightJson as unknown as Cm6ThemeDef },
  { id: 'tomorrow', label: 'Tomorrow', dark: false, def: tomorrowJson as unknown as Cm6ThemeDef },
  { id: 'monokai', label: 'Monokai', dark: true, def: monokaiJson as unknown as Cm6ThemeDef },
  { id: 'dracula', label: 'Dracula', dark: true, def: draculaJson as unknown as Cm6ThemeDef },
  { id: 'solarized_dark', label: 'Solarized Dark', dark: true, def: solarizedDarkJson as unknown as Cm6ThemeDef },
  { id: 'tomorrow_night', label: 'Tomorrow Night', dark: true, def: tomorrowNightJson as unknown as Cm6ThemeDef },
  { id: 'twilight', label: 'Twilight', dark: true, def: twilightJson as unknown as Cm6ThemeDef },
  { id: 'nord_dark', label: 'Nord Dark', dark: true, def: nordDarkJson as unknown as Cm6ThemeDef },
  { id: 'cobalt', label: 'Cobalt', dark: true, def: cobaltJson as unknown as Cm6ThemeDef },
];

/**
 * Complete Overleaf 16-theme token mapping (including LaTeX commands `tok-tagName`,
 * BibTeX fields `tok-attributeName`, functions `tok-function`, names `tok-name`, and list bullets `tok-list`).
 */
export const classHighlighter = tagHighlighter([
  { tag: tags.link, class: 'tok-link' },
  { tag: tags.heading, class: 'tok-heading' },
  { tag: tags.emphasis, class: 'tok-emphasis' },
  { tag: tags.strong, class: 'tok-strong' },
  { tag: tags.keyword, class: 'tok-keyword' },
  { tag: tags.atom, class: 'tok-atom' },
  { tag: tags.bool, class: 'tok-bool' },
  { tag: tags.url, class: 'tok-url' },
  { tag: tags.labelName, class: 'tok-labelName' },
  { tag: tags.inserted, class: 'tok-inserted' },
  { tag: tags.deleted, class: 'tok-deleted' },
  { tag: tags.literal, class: 'tok-literal' },
  { tag: tags.string, class: 'tok-string' },
  { tag: tags.number, class: 'tok-number' },
  { tag: [tags.regexp, tags.escape, tags.special(tags.string)], class: 'tok-string2' },
  { tag: tags.variableName, class: 'tok-variableName' },
  { tag: tags.local(tags.variableName), class: 'tok-variableName tok-local' },
  { tag: tags.definition(tags.variableName), class: 'tok-variableName tok-definition' },
  { tag: tags.special(tags.variableName), class: 'tok-variableName2' },
  { tag: tags.function(tags.variableName), class: 'tok-function tok-variableName' },
  { tag: tags.definition(tags.propertyName), class: 'tok-propertyName tok-definition' },
  { tag: tags.typeName, class: 'tok-typeName' },
  { tag: tags.namespace, class: 'tok-namespace' },
  { tag: tags.className, class: 'tok-className' },
  { tag: tags.macroName, class: 'tok-macroName' },
  { tag: tags.propertyName, class: 'tok-propertyName' },
  { tag: tags.tagName, class: 'tok-tagName' },
  { tag: tags.attributeName, class: 'tok-attributeName' },
  { tag: tags.attributeValue, class: 'tok-attributeValue' },
  { tag: tags.name, class: 'tok-name' },
  { tag: tags.list, class: 'tok-list' },
  { tag: tags.operator, class: 'tok-operator' },
  { tag: tags.comment, class: 'tok-comment' },
  { tag: tags.meta, class: 'tok-meta' },
  { tag: tags.invalid, class: 'tok-invalid' },
  { tag: tags.punctuation, class: 'tok-punctuation' },
]);

const baseTheme = EditorView.baseTheme({
  '&light.cm-editor': { colorScheme: 'light' },
  '&dark.cm-editor': { colorScheme: 'dark' },
  '.cm-content': {
    fontSize: 'var(--font-size)',
    fontFamily: 'var(--source-font-family)',
    lineHeight: 'var(--line-height)',
    paddingTop: '14px',
  },
  '.cm-cursor-primary': {
    fontSize: 'var(--font-size)',
    fontFamily: 'var(--source-font-family)',
    lineHeight: 'var(--line-height)',
  },
  '.cm-gutters': {
    fontSize: 'var(--font-size)',
    lineHeight: 'var(--line-height)',
    borderRight: 'none',
    flexShrink: 0,
  },
  '.cm-lineNumbers': {
    fontFamily: 'var(--source-font-family)',
  },
  '.cm-lineNumbers .cm-gutterElement': {
    padding: '0 6px 0 8px',
    userSelect: 'none',
  },
  '.cm-tooltip': {
    fontSize: 'var(--font-size)',
  },
  '.cm-panel': {
    fontSize: 'var(--font-size)',
  },
  // Yjs collaborator cursor flag styling (UI sans-serif font, crisp contrast, line-1 safe)
  '.cm-ySelectionInfo': {
    fontFamily: "Inter, 'Noto Sans', system-ui, -apple-system, sans-serif",
    fontSize: '11px',
    fontWeight: '600',
    lineHeight: '1.2',
    padding: '2px 6px',
    borderRadius: '3px 3px 3px 0',
    color: '#ffffff',
    opacity: '1 !important',
    transitionDelay: '0s',
    zIndex: '35',
    whiteSpace: 'nowrap',
    boxShadow: '0 1px 4px rgba(0, 0, 0, 0.25)',
    pointerEvents: 'none',
  },
  '.cm-ySelectionCaretDot': {
    display: 'none',
  },
  // Inline review comment highlight (Overleaf yellow tint)
  '.cm-review-comment-range': {
    backgroundColor: 'rgba(245, 158, 11, 0.24)',
    borderBottom: '2px solid rgba(217, 119, 6, 0.75)',
    borderRadius: '2px',
    cursor: 'pointer',
  },
  '.cm-review-comment-range-active': {
    backgroundColor: 'rgba(245, 158, 11, 0.44)',
    borderBottom: '2px solid #d97706',
  },
  // Visual Editor WYSIWYG widgets & formatting
  '.cm-visual-heading-1': {
    fontSize: '1.48em',
    fontWeight: '700',
    fontFamily: "Inter, 'Noto Sans', sans-serif",
    lineHeight: '1.4',
  },
  '.cm-visual-heading-2': {
    fontSize: '1.26em',
    fontWeight: '700',
    fontFamily: "Inter, 'Noto Sans', sans-serif",
    lineHeight: '1.4',
  },
  '.cm-visual-heading-3': {
    fontSize: '1.12em',
    fontWeight: '600',
    fontFamily: "Inter, 'Noto Sans', sans-serif",
  },
  '.cm-visual-bold': {
    fontWeight: '700',
  },
  '.cm-visual-italic': {
    fontStyle: 'italic',
  },
  '.cm-visual-math-widget': {
    display: 'inline-flex',
    alignItems: 'center',
    padding: '1px 6px',
    margin: '0 1px',
    borderRadius: '4px',
    backgroundColor: 'rgba(19, 138, 7, 0.10)',
    border: '1px solid rgba(19, 138, 7, 0.28)',
    cursor: 'pointer',
    verticalAlign: 'middle',
  },
  '.cm-visual-math-display': {
    display: 'flex',
    justifyContent: 'center',
    padding: '8px 12px',
    margin: '4px 0',
    borderRadius: '6px',
    backgroundColor: 'rgba(19, 138, 7, 0.08)',
    border: '1px dashed rgba(19, 138, 7, 0.30)',
    cursor: 'pointer',
  },
  '.cm-visual-chip': {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '3px',
    padding: '0 6px',
    margin: '0 1px',
    borderRadius: '10px',
    fontSize: '0.88em',
    fontFamily: "Inter, 'Noto Sans', sans-serif",
    backgroundColor: 'rgba(59, 130, 246, 0.14)',
    color: 'inherit',
    border: '1px solid rgba(59, 130, 246, 0.35)',
    cursor: 'pointer',
  },
  '.cm-visual-bullet': {
    display: 'inline-block',
    fontWeight: '700',
    color: 'var(--green-60, #138a07)',
    paddingRight: '6px',
  },
});

const staticTheme = EditorView.theme({
  '&': {
    height: '100%',
    textRendering: 'optimizeSpeed',
    fontVariantNumeric: 'slashed-zero',
  },
  '&.cm-editor.cm-focused:not(:focus-visible)': {
    outline: 'none',
  },
  '.cm-scroller': {
    overflow: 'auto',
  },
  '.cm-panels': {
    backgroundColor: 'var(--bg-secondary-themed)',
  },
  '.cm-panel-bottom': {
    borderTop: '1px solid var(--border-primary-themed)',
  },
  '.cm-cursor, .cm-dropCursor': {
    borderWidth: '2px',
    marginLeft: '-1px',
    borderLeftColor: 'inherit',
  },
});

export interface EditorThemeOptions {
  overallTheme: OverallTheme;
  editorThemeId: string;
  fontSize: number;
  fontFamily: EditorFontFamily;
  lineHeight: EditorLineHeight;
}

export function buildOverleafEditorTheme(opts: EditorThemeOptions): Extension {
  const entry =
    OVERLEAF_EDITOR_THEMES.find((t) => t.id === opts.editorThemeId) ?? OVERLEAF_EDITOR_THEMES[0]!;
  const family = EDITOR_FONT_FAMILIES[opts.fontFamily].join(', ');
  const lh = EDITOR_LINE_HEIGHTS[opts.lineHeight];

  return [
    baseTheme,
    staticTheme,
    syntaxHighlighting(classHighlighter),
    EditorView.editorAttributes.of({
      class: opts.overallTheme === 'dark' ? 'overall-theme-dark' : 'overall-theme-light',
      style: `--font-size: ${opts.fontSize}px; --source-font-family: ${family}; --line-height: ${lh};`,
    }),
    EditorView.theme(entry.def.theme, { dark: entry.dark }),
    EditorView.theme(entry.def.highlightStyle, { dark: entry.dark }),
  ];
}

export const editorThemeCompartment = new Compartment();
