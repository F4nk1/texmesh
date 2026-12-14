/**
 * Explicaciones legibles de errores/warnings de LaTeX y sugerencias automáticas de paquetes `\usepackage{...}`,
 * adaptado y ampliado en versión bilingüe (ES/EN) a partir de Overleaf CE (AGPLv3) `HumanReadableLogs`.
 */

import type { UiLocale } from '@texmesh/protocol';

export interface HumanReadableLogHint {
  ruleId: string;
  improvedTitle?: string;
  explanation: string;
  suggestedPackage?: string;
  suggestedCommand?: string;
}

const COMMAND_PACKAGES: ReadonlyMap<string, string> = new Map([
  ['\\includegraphics', 'graphicx'],
  ['\\resizebox', 'graphicx'],
  ['\\scalebox', 'graphicx'],
  ['\\rotatebox', 'graphicx'],
  ['\\graphicspath', 'graphicx'],
  ['\\toprule', 'booktabs'],
  ['\\midrule', 'booktabs'],
  ['\\bottomrule', 'booktabs'],
  ['\\cmidrule', 'booktabs'],
  ['\\multirow', 'multirow'],
  ['\\justifying', 'ragged2e'],
  ['\\tag', 'amsmath'],
  ['\\notag', 'amsmath'],
  ['\\text', 'amsmath'],
  ['\\boldsymbol', 'amsmath'],
  ['\\eqref', 'amsmath'],
  ['\\iint', 'amsmath'],
  ['\\iiint', 'amsmath'],
  ['\\DeclareMathOperator', 'amsmath'],
  ['\\mathbb', 'amssymb'],
  ['\\mathfrak', 'amssymb'],
  ['\\nmid', 'amssymb'],
  ['\\varnothing', 'amssymb'],
  ['\\Box', 'amssymb'],
  ['\\blacksquare', 'amssymb'],
  ['\\citep', 'natbib'],
  ['\\citet', 'natbib'],
  ['\\citeauthor', 'natbib'],
  ['\\citeyear', 'natbib'],
  ['\\parencite', 'biblatex'],
  ['\\textcite', 'biblatex'],
  ['\\autocite', 'biblatex'],
  ['\\addbibresource', 'biblatex'],
  ['\\printbibliography', 'biblatex'],
  ['\\url', 'url'],
  ['\\href', 'hyperref'],
  ['\\autoref', 'hyperref'],
  ['\\nameref', 'hyperref'],
  ['\\texorpdfstring', 'hyperref'],
  ['\\phantomsection', 'hyperref'],
  ['\\cref', 'cleveref'],
  ['\\Cref', 'cleveref'],
  ['\\textcolor', 'xcolor'],
  ['\\colorbox', 'xcolor'],
  ['\\definecolor', 'xcolor'],
  ['\\rowcolor', 'xcolor'],
  ['\\cellcolor', 'xcolor'],
  ['\\sout', 'ulem'],
  ['\\SI', 'siunitx'],
  ['\\si', 'siunitx'],
  ['\\num', 'siunitx'],
  ['\\qty', 'siunitx'],
  ['\\tikz', 'tikz'],
  ['\\usetikzlibrary', 'tikz'],
  ['\\lstinline', 'listings'],
  ['\\lstset', 'listings'],
  ['\\arraybackslash', 'array'],
  ['\\includesvg', 'svg'],
  ['\\lipsum', 'lipsum'],
  ['\\FloatBarrier', 'placeins'],
]);

const ENVIRONMENT_PACKAGES: ReadonlyMap<string, string> = new Map([
  ['align', 'amsmath'],
  ['align*', 'amsmath'],
  ['gather', 'amsmath'],
  ['gather*', 'amsmath'],
  ['multline', 'amsmath'],
  ['multline*', 'amsmath'],
  ['split', 'amsmath'],
  ['cases', 'amsmath'],
  ['matrix', 'amsmath'],
  ['pmatrix', 'amsmath'],
  ['bmatrix', 'amsmath'],
  ['vmatrix', 'amsmath'],
  ['subequations', 'amsmath'],
  ['theorem', 'amsthm'],
  ['proof', 'amsthm'],
  ['tikzpicture', 'tikz'],
  ['axis', 'pgfplots'],
  ['lstlisting', 'listings'],
  ['minted', 'minted'],
  ['subfigure', 'subcaption'],
  ['tabularx', 'tabularx'],
  ['longtable', 'longtable'],
  ['justify', 'ragged2e'],
  ['algorithm', 'algorithm'],
  ['algorithmic', 'algorithmicx'],
]);

export function explainLatexLogEntry(
  message: string,
  rawContent: string = '',
  locale: UiLocale = 'es'
): HumanReadableLogHint | null {
  const combined = `${message}\n${rawContent}`;
  const isEn = locale === 'en';

  // 1. Undefined control sequence
  if (/Undefined control sequence/i.test(message)) {
    const cmdMatches = Array.from(combined.matchAll(/(\\[a-zA-Z@]+)/g));
    const lastCmd = cmdMatches.length > 0 ? cmdMatches[cmdMatches.length - 1]![1]! : undefined;
    const pkg = lastCmd ? COMMAND_PACKAGES.get(lastCmd) : undefined;
    if (pkg && lastCmd) {
      return {
        ruleId: 'undefined_control_sequence_pkg',
        improvedTitle: isEn
          ? `Missing \\usepackage{${pkg}} for ${lastCmd}?`
          : `¿Falta \\usepackage{${pkg}} para ${lastCmd}?`,
        explanation: isEn
          ? `The command ${lastCmd} is provided by the '${pkg}' package. Add \\usepackage{${pkg}} to your preamble (before \\begin{document}).`
          : `El comando ${lastCmd} pertenece al paquete '${pkg}'. Añade \\usepackage{${pkg}} en el preámbulo (antes de \\begin{document}).`,
        suggestedPackage: pkg,
        suggestedCommand: `\\usepackage{${pkg}}`,
      };
    }
    return {
      ruleId: 'undefined_control_sequence',
      explanation: isEn
        ? `LaTeX encountered an unknown command${lastCmd ? ` (${lastCmd})` : ''}. Check for typos in the command name or verify that the required \\usepackage{...} is loaded in the preamble.`
        : `LaTeX encontró un comando desconocido${lastCmd ? ` (${lastCmd})` : ''}. Revisa si hay un error tipográfico en el nombre del comando o si falta cargar su paquete con \\usepackage{...} en el preámbulo.`,
    };
  }

  // 2. Undefined environment
  const envMatch = message.match(/Environment\s+[`']?([^`'\s]+)[`']?\s+undefined/i);
  if (envMatch) {
    const envName = envMatch[1]!;
    const pkg = ENVIRONMENT_PACKAGES.get(envName);
    if (pkg) {
      return {
        ruleId: 'undefined_environment_pkg',
        improvedTitle: isEn
          ? `Missing \\usepackage{${pkg}} for environment '${envName}'?`
          : `¿Falta \\usepackage{${pkg}} para el entorno '${envName}'?`,
        explanation: isEn
          ? `The environment \\begin{${envName}} requires the '${pkg}' package. Add \\usepackage{${pkg}} to your preamble.`
          : `El entorno \\begin{${envName}} requiere el paquete '${pkg}'. Añade \\usepackage{${pkg}} en el preámbulo.`,
        suggestedPackage: pkg,
        suggestedCommand: `\\usepackage{${pkg}}`,
      };
    }
    return {
      ruleId: 'undefined_environment',
      explanation: isEn
        ? `The environment '${envName}' is not defined. Check the spelling inside \\begin{${envName}} or load the package that defines it.`
        : `El entorno '${envName}' no está definido. Revisa la ortografía en \\begin{${envName}} o carga el paquete correspondiente.`,
    };
  }

  // 3. Missing $ inserted
  if (/Missing\s+[\{$]\s+inserted/i.test(message)) {
    return {
      ruleId: 'missing_math_delimiter',
      explanation: isEn
        ? 'Mathematical symbols (such as _, ^, \\alpha, \\frac, \\int) must be enclosed in math mode: use $...$ for inline math or \\[...\\] / \\begin{equation} for display math. If you wanted a literal underscore in text, write \\_.'
        : 'Los símbolos matemáticos (como _, ^, \\alpha, \\frac, \\int) deben ir dentro de modo matemático: usa $...$ en línea o \\[...\\] / \\begin{equation} en bloque. Si querías escribir un guion bajo literal en texto normal, escribe \\_.',
    };
  }

  // 4. Display math should end with $$
  if (/Display math should end with \$\$/i.test(message)) {
    return {
      ruleId: 'display_math_dollar',
      explanation: isEn
        ? 'A display math block opened with $$ was closed with a single $ or left unclosed. Prefer \\[ ... \\] instead of $$ ... $$.'
        : 'Un bloque matemático abierto con $$ se cerró con un solo $ o quedó sin cerrar. Se recomienda usar \\[ ... \\] en lugar de $$ ... $$.',
    };
  }

  // 5. Misplaced alignment tab &
  if (/Misplaced alignment tab character &/i.test(message)) {
    return {
      ruleId: 'misplaced_ampersand',
      explanation: isEn
        ? "An unescaped '&' was used outside a table or alignment environment. To print '&' in normal text or bibliography entries, escape it as \\&."
        : "Se usó el carácter '&' fuera de una tabla o entorno de alineación. Para mostrar '&' en texto normal o bibliografía, escápalo escribiendo \\&.",
    };
  }

  // 6. Extra alignment tab
  if (/Extra alignment tab has been changed to \\cr/i.test(message)) {
    return {
      ruleId: 'extra_alignment_tab',
      explanation: isEn
        ? "A table row contains more '&' column separators than columns declared in \\begin{tabular}{...}. Add another column specifier (l/c/r) or remove the extra '&'."
        : "Una fila de la tabla tiene más separadores '&' que columnas declaradas en \\begin{tabular}{...}. Añade otra columna al formato (l/c/r) o elimina el '&' sobrante.",
    };
  }

  // 7. File not found
  const fileMatch = message.match(/File\s+[`']?([^`']+?)[`']?\s+not found/i);
  if (fileMatch) {
    const missingFile = fileMatch[1]!;
    return {
      ruleId: 'file_not_found',
      explanation: isEn
        ? `LaTeX could not find '${missingFile}'. Verify the relative path and file extension in the file tree (paths in Linux are case-sensitive).`
        : `LaTeX no encontró el archivo '${missingFile}'. Verifica la ruta relativa y las mayúsculas/minúsculas en el árbol de archivos del proyecto.`,
    };
  }

  // 8. Undefined reference
  if (/Reference\s+.+\s+undefined|There were undefined references/i.test(message)) {
    return {
      ruleId: 'undefined_reference',
      explanation: isEn
        ? 'A \\ref{...} points to a label that does not exist yet. Check that the matching \\label{...} is spelled identically.'
        : 'Una referencia \\ref{...} apunta a una etiqueta inexistente. Comprueba que existe un \\label{...} escrito exactamente igual.',
    };
  }

  // 9. Undefined citation
  if (/Citation\s+.+\s+undefined|I didn't find a database entry for/i.test(message)) {
    return {
      ruleId: 'undefined_citation',
      explanation: isEn
        ? 'A \\cite{...} key was not found in your .bib bibliography files. Check the citation key spelling and ensure \\bibliography{...} or \\addbibresource{...} includes the .bib file.'
        : 'La clave citada en \\cite{...} no aparece en tus archivos .bib. Verifica la clave en el archivo .bib y que esté enlazado con \\bibliography{...} o \\addbibresource{...}.',
    };
  }

  // 10. Multiply-defined labels
  if (/multiply[ -]defined/i.test(message)) {
    return {
      ruleId: 'multiply_defined_label',
      explanation: isEn
        ? 'Two or more items share the same \\label{...} key. Make every \\label unique so cross-references are unambiguous.'
        : 'Dos o más elementos usan la misma clave en \\label{...}. Asegúrate de que cada \\label tenga un nombre único.',
    };
  }

  // 11. Mismatched \begin / \end
  if (/\\begin\{([^}]+)\}.*ended by \\end\{([^}]+)\}/i.test(message)) {
    return {
      ruleId: 'mismatched_env',
      explanation: isEn
        ? 'An environment was closed with a different \\end{...} name than its opening \\begin{...}. Make sure every \\begin has a matching \\end.'
        : 'Un entorno se cerró con un \\end{...} distinto al \\begin{...} que lo abrió. Verifica el anidamiento de tus entornos.',
    };
  }

  // 12. Missing \item
  if (/perhaps a missing \\item/i.test(message)) {
    return {
      ruleId: 'missing_item',
      explanation: isEn
        ? 'List environments (itemize, enumerate, description) cannot be empty and text inside them must start with \\item.'
        : 'Los entornos de lista (itemize, enumerate, description) no pueden estar vacíos y su contenido debe comenzar con \\item.',
    };
  }

  // 13. Double superscript / subscript
  if (/Double (superscript|subscript)/i.test(message)) {
    return {
      ruleId: 'double_script',
      explanation: isEn
        ? 'Two ^ or _ operators appear on the same base atom. Group the expression with braces, e.g. x^{a^b} or {x_1}_2.'
        : 'Hay dos operadores ^ o _ seguidos sobre la misma base. Agrupa con llaves, por ejemplo x^{a^b} o {x_1}_2.',
    };
  }

  // 14. Missing \right
  if (/Missing \\right inserted|Extra \\right/i.test(message)) {
    return {
      ruleId: 'unmatched_left_right',
      explanation: isEn
        ? 'Every \\left delimiter must be paired with a matching \\right delimiter in the same math group (use \\right. for an invisible closing delimiter).'
        : 'Cada delimitador \\left debe cerrarse con su correspondiente \\right en el mismo grupo matemático (usa \\right. si quieres un cierre invisible).',
    };
  }

  // 15. Unknown float option H
  if (/Unknown float option [`']?H/i.test(message)) {
    return {
      ruleId: 'float_option_H',
      improvedTitle: isEn
        ? 'Missing \\usepackage{float} for [H]?'
        : '¿Falta \\usepackage{float} para usar [H]?',
      explanation: isEn
        ? 'The strict [H] float placement specifier requires \\usepackage{float} in the preamble (or use [htbp] without extra packages).'
        : 'El especificador estricto [H] en figuras/tablas requiere añadir \\usepackage{float} al preámbulo (o usar [htbp]).',
      suggestedPackage: 'float',
      suggestedCommand: '\\usepackage{float}',
    };
  }

  // 16. Overfull / Underfull \hbox
  if (/^(Overfull|Underfull)\s+\\[hv]box/i.test(message)) {
    return {
      ruleId: 'typesetting_box',
      explanation: isEn
        ? 'A line, equation, wide table, or long URL slightly exceeds or underfills the column margins. Consider \\usepackage{microtype}, \\resizebox{\\columnwidth}{!}{...}, or breaking long equations.'
        : 'Una línea, ecuación, tabla ancha o URL supera o no llena bien los márgenes. Prueba \\usepackage{microtype}, ajustar el ancho de tablas/figuras o partir ecuaciones largas.',
    };
  }

  return null;
}
