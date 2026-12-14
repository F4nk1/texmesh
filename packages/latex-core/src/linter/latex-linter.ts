/**
 * Linter estático en tiempo real para LaTeX y BibTeX (Code Check estilo Overleaf).
 * Detecta llaves `{}` desbalanceadas, entornos `\begin{...}` / `\end{...}` no coincidentes,
 * delimitadores matemáticos sin cerrar, `&` fuera de entornos tabulares/matemáticos y errores `.bib`.
 */

import type { UiLocale } from '@texmesh/protocol';

export interface LatexLintDiagnostic {
  from: number;
  to: number;
  severity: 'error' | 'warning' | 'info';
  message: string;
}

const ALIGN_ENVS = new Set([
  'tabular',
  'tabular*',
  'tabularx',
  'xltabular',
  'longtable',
  'array',
  'matrix',
  'pmatrix',
  'bmatrix',
  'Bmatrix',
  'vmatrix',
  'Vmatrix',
  'smallmatrix',
  'cases',
  'dcases',
  'rcases',
  'align',
  'align*',
  'aligned',
  'alignat',
  'alignat*',
  'flalign',
  'flalign*',
  'eqnarray',
  'eqnarray*',
  'IEEEeqnarray',
  'IEEEeqnarray*',
  'split',
  'tikzcd',
]);

const VERBATIM_ENVS = new Set([
  'verbatim',
  'Verbatim',
  'lstlisting',
  'minted',
  'comment',
  'tcblisting',
]);

export function lintLatexSource(
  source: string,
  locale: UiLocale = 'es',
  cursorOffset?: number
): LatexLintDiagnostic[] {
  const isEn = locale === 'en';
  const diagnostics: LatexLintDiagnostic[] = [];

  const braceStack: Array<{ pos: number }> = [];
  const envStack: Array<{ name: string; from: number; to: number }> = [];
  let inlineDollarPos: number | null = null;
  let displayMathBracketPos: number | null = null;
  let parenMathPos: number | null = null;

  const len = source.length;
  let i = 0;

  while (i < len) {
    const ch = source[i]!;

    // 1. Saltar comentarios % hasta fin de línea
    if (ch === '%') {
      while (i < len && source[i] !== '\n') i++;
      continue;
    }

    // 2. Comandos con backslash
    if (ch === '\\') {
      const next = source[i + 1];
      if (!next) break;

      // Secuencias escapadas de 1 símbolo (\{, \}, \$, \%, \&, \\, etc.)
      if (!/[a-zA-Z@]/.test(next)) {
        if (next === '[') {
          if (displayMathBracketPos !== null) {
            diagnostics.push({
              from: i,
              to: i + 2,
              severity: 'error',
              message: isEn
                ? 'Nested \\[ inside an already open \\[ ... \\] math block.'
                : 'Se abrió \\[ dentro de otro bloque matemático \\[ ... \\] sin cerrar.',
            });
          } else {
            displayMathBracketPos = i;
          }
        } else if (next === ']') {
          if (displayMathBracketPos === null) {
            diagnostics.push({
              from: i,
              to: i + 2,
              severity: 'error',
              message: isEn
                ? 'Unmatched closing \\] without an opening \\[.'
                : 'Cierre \\] sin su correspondiente apertura \\[.',
            });
          } else {
            displayMathBracketPos = null;
          }
        } else if (next === '(') {
          parenMathPos = i;
        } else if (next === ')') {
          if (parenMathPos === null) {
            diagnostics.push({
              from: i,
              to: i + 2,
              severity: 'error',
              message: isEn
                ? 'Unmatched closing \\) without an opening \\(.'
                : 'Cierre \\) sin su correspondiente apertura \\(.',
            });
          } else {
            parenMathPos = null;
          }
        }
        i += 2;
        continue;
      }

      // Leer nombre de comando \foo
      let cmdEnd = i + 1;
      while (cmdEnd < len && /[a-zA-Z@]/.test(source[cmdEnd]!)) cmdEnd++;
      const cmd = source.slice(i + 1, cmdEnd);

      // Saltar \verb|...|
      if (cmd === 'verb') {
        let p = cmdEnd;
        if (source[p] === '*') p++;
        const delim = source[p];
        if (delim && delim !== '\n') {
          p++;
          while (p < len && source[p] !== delim && source[p] !== '\n') p++;
          i = p + 1;
          continue;
        }
      }

      // \begin{env} y \end{env}
      if (cmd === 'begin' || cmd === 'end') {
        let p = cmdEnd;
        while (p < len && (source[p] === ' ' || source[p] === '\t')) p++;
        if (source[p] === '{') {
          const closeBrace = source.indexOf('}', p + 1);
          const lineEnd = source.indexOf('\n', p + 1);
          if (closeBrace !== -1 && (lineEnd === -1 || closeBrace < lineEnd)) {
            const envName = source.slice(p + 1, closeBrace).trim();
            const tokenTo = closeBrace + 1;

            if (cmd === 'begin') {
              if (VERBATIM_ENVS.has(envName)) {
                const endMarker = `\\end{${envName}}`;
                const endIdx = source.indexOf(endMarker, tokenTo);
                if (endIdx === -1) {
                  diagnostics.push({
                    from: i,
                    to: tokenTo,
                    severity: 'error',
                    message: isEn
                      ? `Unclosed verbatim environment \\begin{${envName}}.`
                      : `Entorno literal \\begin{${envName}} sin cerrar.`,
                  });
                  break;
                }
                i = endIdx + endMarker.length;
                continue;
              }
              envStack.push({ name: envName, from: i, to: tokenTo });
            } else {
              // cmd === 'end'
              const top = envStack[envStack.length - 1];
              if (!top) {
                diagnostics.push({
                  from: i,
                  to: tokenTo,
                  severity: 'error',
                  message: isEn
                    ? `Unexpected \\end{${envName}} without a matching \\begin{${envName}}.`
                    : `\\end{${envName}} inesperado sin un \\begin{${envName}} abierto.`,
                });
              } else if (top.name === envName) {
                envStack.pop();
              } else {
                // Buscar si coincide con un ancestro para recuperar la pila
                const ancestorIdx = envStack.map((e) => e.name).lastIndexOf(envName);
                if (ancestorIdx !== -1) {
                  while (envStack.length - 1 > ancestorIdx) {
                    const unclosed = envStack.pop()!;
                    diagnostics.push({
                      from: unclosed.from,
                      to: unclosed.to,
                      severity: 'error',
                      message: isEn
                        ? `\\begin{${unclosed.name}} ended prematurely by \\end{${envName}}.`
                        : `\\begin{${unclosed.name}} cerrado prematuramente por \\end{${envName}}.`,
                    });
                  }
                  envStack.pop();
                } else {
                  diagnostics.push({
                    from: i,
                    to: tokenTo,
                    severity: 'error',
                    message: isEn
                      ? `Mismatched environment: expected \\end{${top.name}}, found \\end{${envName}}.`
                      : `Entorno no coincidente: se esperaba \\end{${top.name}} pero se encontró \\end{${envName}}.`,
                  });
                }
              }
            }
            i = tokenTo;
            continue;
          }
        }
      }

      if (cmd === 'endinput') break;
      i = cmdEnd;
      continue;
    }

    // 3. Llaves { y }
    if (ch === '{') {
      braceStack.push({ pos: i });
      i++;
      continue;
    }
    if (ch === '}') {
      if (braceStack.length === 0) {
        diagnostics.push({
          from: i,
          to: i + 1,
          severity: 'error',
          message: isEn
            ? "Unmatched closing brace '}'."
            : "Llave de cierre '}' sin su llave de apertura '{'.",
        });
      } else {
        braceStack.pop();
      }
      i++;
      continue;
    }

    // 4. Modo matemático con $ y $$
    if (ch === '$') {
      if (source[i + 1] === '$') {
        if (inlineDollarPos !== null) {
          inlineDollarPos = null;
        }
        i += 2;
        continue;
      }
      if (inlineDollarPos === null) {
        inlineDollarPos = i;
      } else {
        inlineDollarPos = null;
      }
      i++;
      continue;
    }

    // Párrafo en blanco dentro de $...$ inline suele indicar un $ olvidado
    if (ch === '\n' && inlineDollarPos !== null) {
      let p = i + 1;
      while (p < len && (source[p] === ' ' || source[p] === '\t' || source[p] === '\r')) p++;
      if (source[p] === '\n') {
        if (cursorOffset === undefined || Math.abs(cursorOffset - inlineDollarPos) > 3) {
          diagnostics.push({
            from: inlineDollarPos,
            to: inlineDollarPos + 1,
            severity: 'error',
            message: isEn
              ? "Unclosed inline math '$' before paragraph break."
              : "Modo matemático '$' sin cerrar antes del salto de párrafo.",
          });
        }
        inlineDollarPos = null;
      }
    }

    // 5. Carácter '&' fuera de entornos de tabla / ecuaciones alineadas
    if (ch === '&') {
      const insideAlign = envStack.some((e) => ALIGN_ENVS.has(e.name));
      if (!insideAlign) {
        diagnostics.push({
          from: i,
          to: i + 1,
          severity: 'warning',
          message: isEn
            ? "Unescaped '&' outside table or alignment environment (use \\& for literal ampersand)."
            : "Carácter '&' sin escapar fuera de tabla o entorno align (escribe \\& para texto normal).",
        });
      }
    }

    i++;
  }

  for (const unclosedBrace of braceStack) {
    if (cursorOffset !== undefined && Math.abs(cursorOffset - unclosedBrace.pos) <= 2) continue;
    diagnostics.push({
      from: unclosedBrace.pos,
      to: unclosedBrace.pos + 1,
      severity: 'error',
      message: isEn
        ? "Unclosed opening brace '{'."
        : "Llave de apertura '{' sin cerrar.",
    });
  }

  for (const unclosedEnv of envStack) {
    if (cursorOffset !== undefined && Math.abs(cursorOffset - unclosedEnv.to) <= 2) continue;
    diagnostics.push({
      from: unclosedEnv.from,
      to: unclosedEnv.to,
      severity: 'error',
      message: isEn
        ? `Unclosed environment \\begin{${unclosedEnv.name}} (missing \\end{${unclosedEnv.name}}).`
        : `Entorno \\begin{${unclosedEnv.name}} sin cerrar (falta \\end{${unclosedEnv.name}}).`,
    });
  }

  if (inlineDollarPos !== null && (cursorOffset === undefined || Math.abs(cursorOffset - inlineDollarPos) > 3)) {
    diagnostics.push({
      from: inlineDollarPos,
      to: inlineDollarPos + 1,
      severity: 'error',
      message: isEn ? "Unclosed inline math '$'." : "Modo matemático '$' sin cerrar.",
    });
  }

  if (displayMathBracketPos !== null) {
    diagnostics.push({
      from: displayMathBracketPos,
      to: displayMathBracketPos + 2,
      severity: 'error',
      message: isEn ? 'Unclosed display math \\[ (missing \\]).' : 'Bloque \\[ sin cerrar (falta \\]).',
    });
  }

  if (parenMathPos !== null) {
    diagnostics.push({
      from: parenMathPos,
      to: parenMathPos + 2,
      severity: 'error',
      message: isEn ? 'Unclosed inline math \\( (missing \\)).' : ' Expresión \\( sin cerrar (falta \\)).',
    });
  }

  return diagnostics;
}

export function lintBibtexSource(source: string, locale: UiLocale = 'es'): LatexLintDiagnostic[] {
  const isEn = locale === 'en';
  const diagnostics: LatexLintDiagnostic[] = [];
  const seenKeys = new Map<string, number>();

  // Verificar balance de llaves e identificar entradas @type{key,
  let depth = 0;
  let openBraceAt = -1;
  let inQuotes = false;

  for (let i = 0; i < source.length; i++) {
    const ch = source[i]!;
    if (ch === '%' && depth === 0 && !inQuotes) {
      while (i < source.length && source[i] !== '\n') i++;
      continue;
    }
    if (ch === '\\') {
      i++;
      continue;
    }
    if (ch === '"' && depth === 1) {
      inQuotes = !inQuotes;
      continue;
    }
    if (inQuotes) continue;

    if (ch === '{') {
      if (depth === 0) openBraceAt = i;
      depth++;
    } else if (ch === '}') {
      if (depth === 0) {
        diagnostics.push({
          from: i,
          to: i + 1,
          severity: 'error',
          message: isEn ? "Unmatched '}' in BibTeX file." : "Llave '}' sin apertura en archivo BibTeX.",
        });
      } else {
        depth--;
      }
    }
  }

  if (depth > 0 && openBraceAt !== -1) {
    diagnostics.push({
      from: openBraceAt,
      to: openBraceAt + 1,
      severity: 'error',
      message: isEn ? 'Unclosed BibTeX entry brace.' : 'Entrada BibTeX con llave sin cerrar.',
    });
  }

  const entryRe = /(?:^|\n)\s*@(?!comment\b|preamble\b|string\b)([a-zA-Z]+)\s*\{\s*([^,\s{}]+)\s*([,}])?/g;
  let m: RegExpExecArray | null;
  while ((m = entryRe.exec(source)) !== null) {
    const key = m[2]!;
    const sep = m[3];
    const keyOffset = m.index + m[0].indexOf(key);

    if (sep !== ',') {
      diagnostics.push({
        from: keyOffset,
        to: keyOffset + key.length,
        severity: 'error',
        message: isEn
          ? `Missing comma after citation key '${key}'.`
          : `Falta una coma después de la clave '${key}'.`,
      });
    }

    if (seenKeys.has(key)) {
      diagnostics.push({
        from: keyOffset,
        to: keyOffset + key.length,
        severity: 'warning',
        message: isEn
          ? `Duplicate BibTeX citation key '${key}'.`
          : `Clave bibliográfica duplicada '${key}'.`,
      });
    } else {
      seenKeys.set(key, keyOffset);
    }
  }

  return diagnostics;
}
