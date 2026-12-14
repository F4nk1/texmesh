import React, { useMemo, useState } from 'react';
import { MaterialIcon } from '../../../overleaf/MaterialIcon.js';
import { useI18n } from '../../../texmesh/i18n/I18nContext.js';

interface SymbolCategory {
  id: string;
  labelEs: string;
  labelEn: string;
  items: Array<{ glyph: string; cmd: string; name: string }>;
}

const SYMBOL_CATEGORIES: SymbolCategory[] = [
  {
    id: 'greek',
    labelEs: 'Griegas',
    labelEn: 'Greek',
    items: [
      { glyph: 'α', cmd: '\\alpha', name: 'alpha' },
      { glyph: 'β', cmd: '\\beta', name: 'beta' },
      { glyph: 'γ', cmd: '\\gamma', name: 'gamma' },
      { glyph: 'δ', cmd: '\\delta', name: 'delta' },
      { glyph: 'ε', cmd: '\\varepsilon', name: 'varepsilon' },
      { glyph: 'ζ', cmd: '\\zeta', name: 'zeta' },
      { glyph: 'η', cmd: '\\eta', name: 'eta' },
      { glyph: 'θ', cmd: '\\theta', name: 'theta' },
      { glyph: 'λ', cmd: '\\lambda', name: 'lambda' },
      { glyph: 'μ', cmd: '\\mu', name: 'mu' },
      { glyph: 'π', cmd: '\\pi', name: 'pi' },
      { glyph: 'ρ', cmd: '\\rho', name: 'rho' },
      { glyph: 'σ', cmd: '\\sigma', name: 'sigma' },
      { glyph: 'τ', cmd: '\\tau', name: 'tau' },
      { glyph: 'φ', cmd: '\\varphi', name: 'varphi' },
      { glyph: 'ψ', cmd: '\\psi', name: 'psi' },
      { glyph: 'ω', cmd: '\\omega', name: 'omega' },
      { glyph: 'Γ', cmd: '\\Gamma', name: 'Gamma' },
      { glyph: 'Δ', cmd: '\\Delta', name: 'Delta' },
      { glyph: 'Θ', cmd: '\\Theta', name: 'Theta' },
      { glyph: 'Λ', cmd: '\\Lambda', name: 'Lambda' },
      { glyph: 'Σ', cmd: '\\Sigma', name: 'Sigma' },
      { glyph: 'Φ', cmd: '\\Phi', name: 'Phi' },
      { glyph: 'Ω', cmd: '\\Omega', name: 'Omega' },
    ],
  },
  {
    id: 'ops',
    labelEs: 'Operadores',
    labelEn: 'Operators',
    items: [
      { glyph: '∑', cmd: '\\sum_{i=1}^{n}', name: 'sum' },
      { glyph: '∫', cmd: '\\int_{a}^{b}', name: 'integral' },
      { glyph: '∏', cmd: '\\prod_{i=1}^{n}', name: 'product' },
      { glyph: '∂', cmd: '\\partial', name: 'partial' },
      { glyph: '∇', cmd: '\\nabla', name: 'nabla' },
      { glyph: '√', cmd: '\\sqrt{}', name: 'sqrt' },
      { glyph: 'a/b', cmd: '\\frac{a}{b}', name: 'frac' },
      { glyph: '±', cmd: '\\pm', name: 'pm' },
      { glyph: '∓', cmd: '\\mp', name: 'mp' },
      { glyph: '×', cmd: '\\times', name: 'times' },
      { glyph: '·', cmd: '\\cdot', name: 'cdot' },
      { glyph: '÷', cmd: '\\div', name: 'div' },
      { glyph: '∘', cmd: '\\circ', name: 'circ' },
      { glyph: '⊗', cmd: '\\otimes', name: 'otimes' },
      { glyph: '⊕', cmd: '\\oplus', name: 'oplus' },
      { glyph: '∞', cmd: '\\infty', name: 'infty' },
    ],
  },
  {
    id: 'rel',
    labelEs: 'Relaciones',
    labelEn: 'Relations',
    items: [
      { glyph: '≤', cmd: '\\leq', name: 'leq' },
      { glyph: '≥', cmd: '\\geq', name: 'geq' },
      { glyph: '≠', cmd: '\\neq', name: 'neq' },
      { glyph: '≈', cmd: '\\approx', name: 'approx' },
      { glyph: '≡', cmd: '\\equiv', name: 'equiv' },
      { glyph: '∼', cmd: '\\sim', name: 'sim' },
      { glyph: '∝', cmd: '\\propto', name: 'propto' },
      { glyph: '∈', cmd: '\\in', name: 'in' },
      { glyph: '∉', cmd: '\\notin', name: 'notin' },
      { glyph: '⊂', cmd: '\\subset', name: 'subset' },
      { glyph: '⊆', cmd: '\\subseteq', name: 'subseteq' },
      { glyph: '∪', cmd: '\\cup', name: 'cup' },
      { glyph: '∩', cmd: '\\cap', name: 'cap' },
      { glyph: '∅', cmd: '\\emptyset', name: 'emptyset' },
      { glyph: '∀', cmd: '\\forall', name: 'forall' },
      { glyph: '∃', cmd: '\\exists', name: 'exists' },
    ],
  },
  {
    id: 'arrows',
    labelEs: 'Flechas y Conjuntos',
    labelEn: 'Arrows & Sets',
    items: [
      { glyph: '→', cmd: '\\rightarrow', name: 'rightarrow' },
      { glyph: '←', cmd: '\\leftarrow', name: 'leftarrow' },
      { glyph: '↔', cmd: '\\leftrightarrow', name: 'leftrightarrow' },
      { glyph: '⇒', cmd: '\\Rightarrow', name: 'Rightarrow' },
      { glyph: '⇐', cmd: '\\Leftarrow', name: 'Leftarrow' },
      { glyph: '⇔', cmd: '\\Leftrightarrow', name: 'Leftrightarrow' },
      { glyph: '↦', cmd: '\\mapsto', name: 'mapsto' },
      { glyph: 'ℕ', cmd: '\\mathbb{N}', name: 'Natural numbers' },
      { glyph: 'ℤ', cmd: '\\mathbb{Z}', name: 'Integers' },
      { glyph: 'ℚ', cmd: '\\mathbb{Q}', name: 'Rationals' },
      { glyph: 'ℝ', cmd: '\\mathbb{R}', name: 'Real numbers' },
      { glyph: 'ℂ', cmd: '\\mathbb{C}', name: 'Complex numbers' },
    ],
  },
];

export const SymbolPalette: React.FC<{
  onInsert: (cmd: string) => void;
  onClose?: () => void;
}> = ({ onInsert, onClose }) => {
  const { locale } = useI18n();
  const [symbolCat, setSymbolCat] = useState('greek');
  const currentCategory = useMemo(
    () => SYMBOL_CATEGORIES.find((c) => c.id === symbolCat) ?? SYMBOL_CATEGORIES[0]!,
    [symbolCat]
  );

  return (
    <div
      className="border-top p-2"
      style={{
        backgroundColor: 'var(--bg-secondary-themed)',
        borderColor: 'var(--border-divider-themed)',
        flexShrink: 0,
      }}
    >
      <div className="d-flex align-items-center justify-content-between mb-1">
        <div className="d-flex gap-1 flex-wrap">
          {SYMBOL_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              className={`btn btn-sm py-0 px-2 ${
                symbolCat === cat.id ? 'btn-primary' : 'btn-outline-secondary'
              }`}
              style={{ fontSize: '11px' }}
              onClick={() => setSymbolCat(cat.id)}
            >
              {locale === 'es' ? cat.labelEs : cat.labelEn}
            </button>
          ))}
        </div>
        {onClose && (
          <button type="button" className="btn btn-sm btn-link p-0 text-muted" onClick={onClose}>
            <MaterialIcon type="close" style={{ fontSize: '16px' }} />
          </button>
        )}
      </div>
      <div className="d-flex flex-wrap gap-1">
        {currentCategory.items.map((s) => (
          <button
            key={s.cmd}
            type="button"
            className="btn btn-sm btn-outline-secondary p-0 d-inline-flex align-items-center justify-content-center"
            style={{ width: '34px', height: '26px', fontSize: '13px' }}
            title={`${s.name} (${s.cmd})`}
            onClick={() => onInsert(s.cmd)}
          >
            {s.glyph}
          </button>
        ))}
      </div>
    </div>
  );
};
