export interface RetryOptions<T = unknown> {
  retries: number;
  delay: number;
  shouldRetry?: (result: T) => boolean;
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  options: RetryOptions<T>
): Promise<T> {
  const { retries, delay, shouldRetry } = options;

  let lastResult: T | undefined;

  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) {
      const backoff = delay * Math.pow(2, attempt - 1);
      await new Promise<void>((resolve) => setTimeout(resolve, backoff));
    }

    lastResult = await fn();

    const needsRetry = shouldRetry ? shouldRetry(lastResult) : false;
    if (!needsRetry) {
      return lastResult;
    }
  }

  // All retries exhausted — return last result
  return lastResult as T;
}
