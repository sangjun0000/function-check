export interface RetryOptions<T = unknown> {
  retries: number;
  delay: number;
  shouldRetry?: (result: T) => boolean;
  maxTotalMs?: number;
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  options: RetryOptions<T>
): Promise<T> {
  const { retries, delay, shouldRetry, maxTotalMs } = options;

  let lastResult: T | undefined;
  const startTime = Date.now();

  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) {
      const backoff = delay * Math.pow(2, attempt - 1);

      // Abort if waiting would exceed maxTotalMs
      if (maxTotalMs !== undefined && Date.now() - startTime + backoff > maxTotalMs) {
        break;
      }

      await new Promise<void>((resolve) => setTimeout(resolve, backoff));

      // Abort after delay if total time exceeded
      if (maxTotalMs !== undefined && Date.now() - startTime > maxTotalMs) {
        break;
      }
    }

    lastResult = await fn();

    const needsRetry = shouldRetry ? shouldRetry(lastResult) : false;
    if (!needsRetry) {
      return lastResult;
    }

    // Check total time before attempting another retry
    if (maxTotalMs !== undefined && Date.now() - startTime >= maxTotalMs) {
      break;
    }
  }

  // All retries exhausted — return last result
  return lastResult as T;
}
