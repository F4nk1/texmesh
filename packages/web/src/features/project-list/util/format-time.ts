export function formatRelativeTime(ts: number, locale: 'es' | 'en'): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return locale === 'es' ? 'hace unos segundos' : 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return locale === 'es' ? `hace ${diffMin} min` : `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return locale === 'es' ? `hace ${diffHr} h` : `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return locale === 'es' ? `hace ${diffDay} d` : `${diffDay}d ago`;
  return new Date(ts).toLocaleDateString(locale === 'es' ? 'es-ES' : 'en-US');
}
