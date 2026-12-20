import * as Sentry from '@sentry/react-native';

/**
 * Reports an error cleanly to Sentry (with structured context) and logs to console in dev.
 */
export function reportError(
  context: string,
  err: unknown,
  extra?: Record<string, unknown>
): void {
  if (__DEV__) {
    console.warn(`[${context}]`, err);
  }
  try {
    const errorObj =
      err instanceof Error
        ? err
        : new Error(typeof err === 'string' ? err : JSON.stringify(err));

    Sentry.withScope((scope) => {
      scope.setTag('nia.context', context);
      if (extra) {
        scope.setContext('details', extra);
      }
      Sentry.captureException(errorObj);
    });
  } catch {}
}

/**
 * Records structured informational breadcrumbs & logs in Sentry.
 */
export function logInfo(message: string, attrs?: Record<string, unknown>): void {
  try {
    Sentry.addBreadcrumb({
      category: 'nia.info',
      message,
      level: 'info',
      data: attrs,
    });
    Sentry.logger?.info?.(message, attrs);
  } catch {}
}

/**
 * Binds only pseudonymous seller ID + display handle (no phone/email PII)
 * to Sentry events so crashes stay actionable while respecting PDPC privacy.
 */
export function setLoggerUser(
  seller: { id?: string | number; full_name?: string | null } | null
): void {
  try {
    if (!seller?.id) {
      Sentry.setUser(null);
      return;
    }
    Sentry.setUser({
      id: String(seller.id),
      username: seller.full_name ? String(seller.full_name).trim().slice(0, 60) : undefined,
    });
  } catch {}
}
