/** Reading codec params that a spec string (`yaml;indent=4`) can only give as text. */

/** Digits become the number they spell; anything else is returned as it is. */
export const numeric = <T>(v: T): T | number => (typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v);
