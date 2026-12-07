export function settleAsyncFilterHandler<T>(
  invoke: () => T | Promise<T>,
  isCurrent: () => boolean,
  onResult: (rows: T[]) => void,
  onError: (error: unknown) => void,
): void {
  try {
    const result = invoke();
    if (result && typeof (result as Promise<T[]>).then === 'function') {
      (result as Promise<T[]>).then(
        (rows) => {
          if (isCurrent()) onResult(rows);
        },
        (error) => {
          if (isCurrent()) onError(error);
        },
      );
    } else {
      if (isCurrent()) onResult(result as T[]);
    }
  } catch (error) {
    if (isCurrent()) onError(error);
  }
}
