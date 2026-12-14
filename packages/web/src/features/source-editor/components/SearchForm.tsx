import React from 'react';
import { MaterialIcon } from '../../../overleaf/MaterialIcon.js';
import { useI18n } from '../../../texmesh/i18n/I18nContext.js';

export interface SearchFormProps {
  inputRef: React.RefObject<HTMLInputElement | null>;
  searchTerm: string;
  replaceTerm: string;
  searchCase: boolean;
  searchRegex: boolean;
  searchWord: boolean;
  readOnly: boolean;
  matchSummary: { current: number; total: number };
  onSearchTermChange: (val: string) => void;
  onReplaceTermChange: (val: string) => void;
  onToggleCase: () => void;
  onToggleRegex: () => void;
  onToggleWord: () => void;
  onFindPrev: () => void;
  onFindNext: () => void;
  onReplaceNext: () => void;
  onReplaceAll: () => void;
  onOpenProjectSearch?: (query: string) => void;
  onClose: () => void;
}

export const SearchForm: React.FC<SearchFormProps> = ({
  inputRef,
  searchTerm,
  replaceTerm,
  searchCase,
  searchRegex,
  searchWord,
  readOnly,
  matchSummary,
  onSearchTermChange,
  onReplaceTermChange,
  onToggleCase,
  onToggleRegex,
  onToggleWord,
  onFindPrev,
  onFindNext,
  onReplaceNext,
  onReplaceAll,
  onOpenProjectSearch,
  onClose,
}) => {
  const { t } = useI18n();

  return (
    <div
      className="ol-cm-search-form p-2 border-bottom d-flex flex-wrap align-items-center gap-2"
      style={{
        backgroundColor: 'var(--bg-secondary-themed)',
        borderColor: 'var(--border-divider-themed)',
        flexShrink: 0,
      }}
    >
      <div className="input-group input-group-sm" style={{ maxWidth: '280px' }}>
        <input
          ref={inputRef}
          type="text"
          className="form-control form-control-sm"
          placeholder={t('editor.searchFindPlaceholder')}
          value={searchTerm}
          onChange={(e) => onSearchTermChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (e.shiftKey) onFindPrev();
              else onFindNext();
            } else if (e.key === 'Escape') {
              onClose();
            }
          }}
        />
        <button
          type="button"
          className={`btn btn-sm ${searchCase ? 'btn-primary' : 'btn-outline-secondary'}`}
          title={t('search.caseSensitive')}
          onClick={onToggleCase}
        >
          Aa
        </button>
        <button
          type="button"
          className={`btn btn-sm ${searchRegex ? 'btn-primary' : 'btn-outline-secondary'}`}
          title={t('search.regex')}
          onClick={onToggleRegex}
        >
          .*
        </button>
        <button
          type="button"
          className={`btn btn-sm ${searchWord ? 'btn-primary' : 'btn-outline-secondary'}`}
          title={t('search.wholeWord')}
          onClick={onToggleWord}
        >
          W
        </button>
      </div>

      <span className="small text-muted" style={{ minWidth: '68px', fontSize: '11px' }}>
        {searchTerm
          ? matchSummary.total === 0
            ? t('editor.searchNoMatches')
            : t('editor.searchCount', {
                current: matchSummary.current || 1,
                total: matchSummary.total,
              })
          : ''}
      </span>

      <div className="btn-group btn-group-sm">
        <button
          type="button"
          className="btn btn-outline-secondary btn-sm py-0 px-1"
          onClick={onFindPrev}
        >
          <MaterialIcon type="keyboard_arrow_up" style={{ fontSize: '16px' }} />
        </button>
        <button
          type="button"
          className="btn btn-outline-secondary btn-sm py-0 px-1"
          onClick={onFindNext}
        >
          <MaterialIcon type="keyboard_arrow_down" style={{ fontSize: '16px' }} />
        </button>
      </div>

      {!readOnly && (
        <div className="input-group input-group-sm" style={{ maxWidth: '260px' }}>
          <input
            type="text"
            className="form-control form-control-sm"
            placeholder={t('editor.searchReplacePlaceholder')}
            value={replaceTerm}
            onChange={(e) => onReplaceTermChange(e.target.value)}
          />
          <button type="button" className="btn btn-outline-secondary btn-sm" onClick={onReplaceNext}>
            {t('editor.searchReplace')}
          </button>
          <button type="button" className="btn btn-outline-secondary btn-sm" onClick={onReplaceAll}>
            {t('editor.searchReplaceAll')}
          </button>
        </div>
      )}

      {onOpenProjectSearch && (
        <button
          type="button"
          className="btn btn-link btn-sm p-0 text-decoration-none small"
          onClick={() => onOpenProjectSearch(searchTerm)}
        >
          {t('editor.searchInAllFiles')}
        </button>
      )}

      <button
        type="button"
        className="btn btn-sm btn-link ms-auto p-0 text-muted"
        aria-label={t('common.close')}
        onClick={onClose}
      >
        <MaterialIcon type="close" style={{ fontSize: '18px' }} />
      </button>
    </div>
  );
};
