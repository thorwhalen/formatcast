/** The one error type formatcast throws, with a machine-readable `code`. */

export type ErrorCode =
  | 'NO_FORMAT' // detection found nothing, or an explicit spec names nothing registered
  | 'NO_ROUTE' // no chain of edges from the source kind to the target
  | 'MISSING_DEPENDENCY' // a lazy codec's npm package is not installed
  | 'NO_CODEC' // a format has neither an inline codec nor a loader for this direction
  | 'DECODE_FAILED' // every candidate failed; `attempts` says how
  | 'BAD_INPUT'; // an input type formatcast cannot read

export interface Attempt {
  format: string;
  error: unknown;
}

export class FormatcastError extends Error {
  readonly code: ErrorCode;
  readonly attempts?: Attempt[];

  constructor(code: ErrorCode, message: string, options: { cause?: unknown; attempts?: Attempt[] } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'FormatcastError';
    this.code = code;
    if (options.attempts) this.attempts = options.attempts;
  }
}

/** A mark that survives a codec bundled apart from the registry, where `instanceof` would not. */
const _FINAL = Symbol.for('formatcast.final');

/** Say of `error` that the input was read, and refused because data would be lost: detection must not try a weaker candidate instead. */
export const asFinal = <E extends Error>(error: E): E => Object.defineProperty(error, _FINAL, { value: true });
export const isFinal = (error: unknown): boolean => error instanceof Error && _FINAL in error;

/** Whether an import failure says that package `pkg` (or a subpath of it) is not installed. */
export function isMissingModuleError(error: unknown, pkg: string): boolean {
  const e = error as { code?: string; message?: string } | undefined;
  const message = String(e?.message ?? '');
  const missing = e?.code === 'ERR_MODULE_NOT_FOUND' || /Cannot find (package|module)|Failed to resolve|Failed to fetch dynamically imported module/i.test(message);
  // the package as a bare specifier in quotes ('midi', "midi/sub"), never a path that merely contains it
  const escaped = pkg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return missing && new RegExp(`['"]${escaped}(/[^'"]*)?['"]`).test(message);
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
