/** An expected failure whose message is written for the person using the app. */
export class UserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserError";
  }
}

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };

export const GENERIC_ERROR = "Something went wrong. Try again in a moment.";

/**
 * Next.js redacts anything a Server Action throws in production, so failures
 * have to travel back as data. Only UserError messages are shown; the rest may
 * carry internals (SQL, provider responses) and are reported instead.
 */
export function toActionResult<A extends unknown[], R>(
  fn: (...args: A) => Promise<R>,
  report: (error: unknown) => unknown,
) {
  return async (...args: A): Promise<ActionResult<R>> => {
    try {
      return { ok: true, data: await fn(...args) };
    } catch (error) {
      if (error instanceof UserError) return { ok: false, error: error.message };
      await report(error);
      return { ok: false, error: GENERIC_ERROR };
    }
  };
}

/** Client side of toActionResult: returns the data or throws the readable message. */
export function unwrapAction<A extends unknown[], R>(
  fn: (...args: A) => Promise<ActionResult<R>>,
) {
  return async (...args: A): Promise<R> => {
    const result = await fn(...args);
    if (!result.ok) throw new Error(result.error);
    return result.data;
  };
}
