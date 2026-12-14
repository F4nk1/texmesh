import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { UiLocale } from '@texmesh/protocol';
import { MaterialIcon } from '../../overleaf/MaterialIcon.js';
import {
  detectInitialLocale,
  persistLocale,
  translate,
  type TranslationKey,
} from './translations.js';

let currentLocaleSingleton: UiLocale = detectInitialLocale();

export function getCurrentLocale(): UiLocale {
  return currentLocaleSingleton;
}

export interface I18nContextValue {
  locale: UiLocale;
  setLocale: (next: UiLocale) => void;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue>({
  locale: currentLocaleSingleton,
  setLocale: () => {},
  t: (key, params) => translate(currentLocaleSingleton, key, params),
});

export const I18nProvider: React.FC<{
  initialLocale?: UiLocale;
  onLocaleChange?: (locale: UiLocale) => void;
  children: React.ReactNode;
}> = ({ initialLocale, onLocaleChange, children }) => {
  const [locale, setLocaleState] = useState<UiLocale>(() => initialLocale ?? detectInitialLocale());

  useEffect(() => {
    currentLocaleSingleton = locale;
    persistLocale(locale);
  }, [locale]);

  const setLocale = useCallback(
    (next: UiLocale) => {
      currentLocaleSingleton = next;
      persistLocale(next);
      setLocaleState(next);
      onLocaleChange?.(next);
    },
    [onLocaleChange]
  );

  const t = useCallback(
    (key: TranslationKey, params?: Record<string, string | number>) =>
      translate(locale, key, params),
    [locale]
  );

  const value = useMemo(() => ({ locale, setLocale, t }), [locale, setLocale, t]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

export const LanguageSelector: React.FC<{
  variant?: 'navbar-dark' | 'toolbar' | 'subtle';
  align?: 'left' | 'right';
  compact?: boolean;
}> = ({ variant = 'subtle', align = 'right', compact = false }) => {
  const { locale, setLocale, t } = useI18n();
  const [open, setOpen] = useState(false);

  const currentLabel = locale === 'es' ? 'Español' : 'English';
  const currentCode = locale.toUpperCase();

  return (
    <div className="dropdown position-relative d-inline-flex align-items-center">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        title={`${t('common.language')}: ${currentLabel}`}
        onClick={() => setOpen((v) => !v)}
        className={
          variant === 'navbar-dark'
            ? 'btn btn-sm d-inline-flex align-items-center gap-1 text-white border-0 bg-transparent px-2 py-1'
            : variant === 'toolbar'
              ? 'toolbar-button d-inline-flex align-items-center gap-1 px-2'
              : 'btn btn-link btn-sm text-decoration-none d-inline-flex align-items-center gap-1 px-2 py-1'
        }
        style={
          variant === 'subtle'
            ? { color: 'var(--content-secondary-themed)' }
            : variant === 'navbar-dark'
              ? { opacity: 0.92 }
              : undefined
        }
      >
        <MaterialIcon type="language" style={{ fontSize: '18px' }} />
        <span className="small fw-medium">{compact ? currentCode : currentLabel}</span>
        <MaterialIcon type="expand_more" style={{ fontSize: '16px' }} />
      </button>

      {open && (
        <>
          <div className="ol-dropdown-backdrop" onClick={() => setOpen(false)} />
          <ul
            role="menu"
            className="dropdown-menu show shadow"
            style={{
              position: 'absolute',
              top: '100%',
              right: align === 'right' ? 0 : 'auto',
              left: align === 'left' ? 0 : 'auto',
              zIndex: 1060,
              minWidth: '170px',
            }}
          >
            <li className="dropdown-header small text-uppercase">{t('common.language')}</li>
            <li>
              <button
                type="button"
                role="menuitem"
                className={`dropdown-item d-flex align-items-center justify-content-between ${
                  locale === 'es' ? 'active' : ''
                }`}
                onClick={() => {
                  setLocale('es');
                  setOpen(false);
                }}
              >
                <span>Español</span>
                {locale === 'es' && <MaterialIcon type="check" style={{ fontSize: '16px' }} />}
              </button>
            </li>
            <li>
              <button
                type="button"
                role="menuitem"
                className={`dropdown-item d-flex align-items-center justify-content-between ${
                  locale === 'en' ? 'active' : ''
                }`}
                onClick={() => {
                  setLocale('en');
                  setOpen(false);
                }}
              >
                <span>English</span>
                {locale === 'en' && <MaterialIcon type="check" style={{ fontSize: '16px' }} />}
              </button>
            </li>
          </ul>
        </>
      )}
    </div>
  );
};
