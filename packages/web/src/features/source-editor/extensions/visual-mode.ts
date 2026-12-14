import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
  showTooltip,
  type Tooltip,
} from '@codemirror/view';
import { RangeSetBuilder, StateEffect, StateField, type Extension } from '@codemirror/state';
import {
  findMathExpressionAtOffset,
  renderLatexMathToMathML,
} from '@texmesh/latex-core';

// ─── VISUAL EDITOR WIDGETS (OVERLEAF VISUAL MODE) ────────────────────────────

class MathMLWidget extends WidgetType {
  constructor(
    private readonly latex: string,
    private readonly display: boolean,
    private readonly targetOffset: number
  ) {
    super();
  }

  eq(other: MathMLWidget): boolean {
    return other.latex === this.latex && other.display === this.display;
  }

  toDOM(view: EditorView): HTMLElement {
    const el = document.createElement(this.display ? 'div' : 'span');
    el.className = this.display ? 'cm-visual-math-display' : 'cm-visual-math-widget';
    el.title = this.latex;
    el.innerHTML = renderLatexMathToMathML(this.latex, this.display);
    el.addEventListener('mousedown', (e) => {
      e.preventDefault();
      view.dispatch({
        selection: { anchor: this.targetOffset },
        scrollIntoView: true,
      });
      view.focus();
    });
    return el;
  }
}

class ChipWidget extends WidgetType {
  constructor(
    private readonly label: string,
    private readonly title: string,
    private readonly targetOffset: number
  ) {
    super();
  }

  eq(other: ChipWidget): boolean {
    return other.label === this.label && other.title === this.title;
  }

  toDOM(view: EditorView): HTMLElement {
    const el = document.createElement('span');
    el.className = 'cm-visual-chip';
    el.textContent = this.label;
    el.title = this.title;
    el.addEventListener('mousedown', (e) => {
      e.preventDefault();
      view.dispatch({ selection: { anchor: this.targetOffset }, scrollIntoView: true });
      view.focus();
    });
    return el;
  }
}

class BulletWidget extends WidgetType {
  toDOM(): HTMLElement {
    const el = document.createElement('span');
    el.className = 'cm-visual-bullet';
    el.textContent = '•';
    return el;
  }
}

function overlapsSelection(view: EditorView, from: number, to: number): boolean {
  for (const r of view.state.selection.ranges) {
    if (r.from <= to && r.to >= from) return true;
  }
  return false;
}

interface PendingDeco {
  from: number;
  to: number;
  deco: Decoration;
}

function buildVisualDecorations(view: EditorView): DecorationSet {
  const items: PendingDeco[] = [];

  for (const { from: vpFrom, to: vpTo } of view.visibleRanges) {
    const text = view.state.sliceDoc(vpFrom, vpTo);

    // 1. Section headings (\section{...}, \subsection{...}, \subsubsection{...})
    const secRe = /\\(chapter|section|subsection|subsubsection)\*?\{([^{}\n]+)\}/g;
    let m: RegExpExecArray | null;
    while ((m = secRe.exec(text)) !== null) {
      const absFrom = vpFrom + m.index;
      const absTo = absFrom + m[0].length;
      if (overlapsSelection(view, absFrom, absTo)) continue;
      const openLen = m[0].indexOf('{') + 1;
      const cmd = m[1]!;
      const cls =
        cmd === 'chapter' || cmd === 'section'
          ? 'cm-visual-heading-1'
          : cmd === 'subsection'
            ? 'cm-visual-heading-2'
            : 'cm-visual-heading-3';
      items.push({ from: absFrom, to: absFrom + openLen, deco: Decoration.replace({}) });
      items.push({
        from: absFrom + openLen,
        to: absTo - 1,
        deco: Decoration.mark({ class: cls }),
      });
      items.push({ from: absTo - 1, to: absTo, deco: Decoration.replace({}) });
    }

    // 2. Bold & Italic (\textbf{...}, \textit{...}, \emph{...})
    const fmtRe = /\\(textbf|textit|emph)\{([^{}\n]+)\}/g;
    while ((m = fmtRe.exec(text)) !== null) {
      const absFrom = vpFrom + m.index;
      const absTo = absFrom + m[0].length;
      if (overlapsSelection(view, absFrom, absTo)) continue;
      const openLen = m[1]!.length + 2;
      const cls = m[1] === 'textbf' ? 'cm-visual-bold' : 'cm-visual-italic';
      items.push({ from: absFrom, to: absFrom + openLen, deco: Decoration.replace({}) });
      items.push({
        from: absFrom + openLen,
        to: absTo - 1,
        deco: Decoration.mark({ class: cls }),
      });
      items.push({ from: absTo - 1, to: absTo, deco: Decoration.replace({}) });
    }

    // 3. Inline & Display Math ($...$, \[...\], $$...$$)
    const mathRe = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\$(?!\$)([^$\n]+?)\$)/g;
    while ((m = mathRe.exec(text)) !== null) {
      const absFrom = vpFrom + m.index;
      const absTo = absFrom + m[0].length;
      if (overlapsSelection(view, absFrom, absTo)) continue;
      const raw = m[0];
      const isDisplay = raw.startsWith('$$') || raw.startsWith('\\[');
      // Skip multi-line widgets if they span outside replace bounds (CM6 requires single-line or block)
      if (!isDisplay && raw.includes('\n')) continue;
      if (isDisplay && raw.includes('\n')) continue;
      items.push({
        from: absFrom,
        to: absTo,
        deco: Decoration.replace({
          widget: new MathMLWidget(raw, isDisplay, absFrom + 1),
        }),
      });
    }

    // 4. Citations & Cross-References & Figures (\cite{...}, \ref{...}, \includegraphics{...})
    const chipRe = /\\(cite|citep|citet|ref|eqref|includegraphics)(?:\[[^\]]*\])?\{([^}\n]+)\}/g;
    while ((m = chipRe.exec(text)) !== null) {
      const absFrom = vpFrom + m.index;
      const absTo = absFrom + m[0].length;
      if (overlapsSelection(view, absFrom, absTo)) continue;
      const cmd = m[1]!;
      const arg = m[2]!.trim();
      const label =
        cmd.startsWith('cite')
          ? `[${arg}]`
          : cmd === 'includegraphics'
            ? `🖼 ${arg}`
            : `§ ${arg}`;
      items.push({
        from: absFrom,
        to: absTo,
        deco: Decoration.replace({
          widget: new ChipWidget(label, m[0], absFrom + 1),
        }),
      });
    }

    // 5. List bullets (\item)
    const itemRe = /\\item(?=\s)/g;
    while ((m = itemRe.exec(text)) !== null) {
      const absFrom = vpFrom + m.index;
      const absTo = absFrom + m[0].length;
      if (overlapsSelection(view, absFrom, absTo)) continue;
      items.push({
        from: absFrom,
        to: absTo,
        deco: Decoration.replace({ widget: new BulletWidget() }),
      });
    }
  }

  // Sort strictly by (from, to) and drop overlapping ranges so RangeSetBuilder never throws
  items.sort((a, b) => a.from - b.from || a.to - b.to);
  const builder = new RangeSetBuilder<Decoration>();
  let cursor = -1;
  for (const item of items) {
    if (item.from < cursor) continue;
    builder.add(item.from, item.to, item.deco);
    cursor = Math.max(cursor, item.to);
  }
  return builder.finish();
}

export function createVisualModeExtension(): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = buildVisualDecorations(view);
      }
      update(update: ViewUpdate) {
        if (update.docChanged || update.selectionSet || update.viewportChanged) {
          this.decorations = buildVisualDecorations(update.view);
        }
      }
    },
    {
      decorations: (v) => v.decorations,
    }
  );
}

// ─── LIVE EQUATION PREVIEW TOOLTIP (CODE EDITOR MODE) ────────────────────────

function computeEquationTooltip(state: EditorView['state'], label: string): Tooltip | null {
  const head = state.selection.main.head;
  const text = state.doc.toString();
  const found = findMathExpressionAtOffset(text, head);
  if (!found || !found.latex.trim()) return null;

  return {
    pos: found.from,
    above: true,
    strictSide: false,
    arrow: true,
    create: () => {
      const dom = document.createElement('div');
      dom.className = 'cm-equation-preview-tooltip';
      dom.style.padding = '8px 12px';
      dom.style.maxWidth = '460px';
      dom.style.overflowX = 'auto';
      dom.style.borderRadius = '6px';
      dom.style.backgroundColor = 'var(--bg-primary-themed, #ffffff)';
      dom.style.color = 'var(--content-primary-themed, #1e293b)';
      dom.style.border = '1px solid var(--border-primary-themed, #cbd5e1)';
      dom.style.boxShadow = '0 4px 14px rgba(0, 0, 0, 0.16)';

      const header = document.createElement('div');
      header.textContent = label;
      header.style.fontSize = '10px';
      header.style.textTransform = 'uppercase';
      header.style.letterSpacing = '0.04em';
      header.style.opacity = '0.65';
      header.style.marginBottom = '4px';
      dom.appendChild(header);

      const mathContainer = document.createElement('div');
      mathContainer.style.fontSize = '15px';
      mathContainer.innerHTML = renderLatexMathToMathML(found.latex, found.display);
      dom.appendChild(mathContainer);

      return { dom };
    },
  };
}

export function createEquationPreviewExtension(label: string): Extension {
  return StateField.define<Tooltip | null>({
    create(state) {
      return computeEquationTooltip(state, label);
    },
    update(prev, tr) {
      if (!tr.docChanged && !tr.selection) return prev;
      return computeEquationTooltip(tr.state, label);
    },
    provide: (f) => showTooltip.from(f),
  });
}

// ─── INLINE YELLOW REVIEW COMMENT HIGHLIGHTS ─────────────────────────────────

export interface ResolvedCommentHighlight {
  id: string;
  from: number;
  to: number;
  resolved: boolean;
}

export const setReviewThreadsEffect = StateEffect.define<{
  ranges: ResolvedCommentHighlight[];
  activeThreadId: string | null;
}>();

export function createReviewHighlightsExtension(): Extension {
  return StateField.define<DecorationSet>({
    create() {
      return Decoration.none;
    },
    update(decos, tr) {
      let next = decos.map(tr.changes);
      for (const e of tr.effects) {
        if (e.is(setReviewThreadsEffect)) {
          const docLen = tr.state.doc.length;
          const ranges = e.value.ranges
            .filter((r) => !r.resolved && r.to > r.from)
            .map((r) => ({
              from: Math.max(0, Math.min(docLen, r.from)),
              to: Math.max(0, Math.min(docLen, r.to)),
              active: r.id === e.value.activeThreadId,
            }))
            .filter((r) => r.to > r.from)
            .sort((a, b) => a.from - b.from || a.to - b.to);

          const builder = new RangeSetBuilder<Decoration>();
          for (const r of ranges) {
            builder.add(
              r.from,
              r.to,
              Decoration.mark({
                class: r.active
                  ? 'cm-review-comment-range cm-review-comment-range-active'
                  : 'cm-review-comment-range',
              })
            );
          }
          next = builder.finish();
        }
      }
      return next;
    },
    provide: (f) => EditorView.decorations.from(f),
  });
}
