type AnalyticsValue = string | number | boolean | null;

export function trackProductEvent(
  action: string,
  parameters: Record<string, AnalyticsValue> = {},
): void {
  window.dispatchEvent(new CustomEvent('d4da:productevent', {
    detail: {
      action,
      ...parameters,
    },
  }));
}
