/** YAML through the `yaml` package (imported only when a YAML file is decoded or encoded). Params are its parse/stringify options. */
import { parse, stringify } from 'yaml';
import type { Params } from '../types.js';
import { numeric } from './params.js';

/** The options `yaml` reads as numbers; it ignores or misreads them as text. The others (`version`, `nullStr`) stay text. */
const _NUMERIC = new Set(['indent', 'lineWidth', 'minContentWidth', 'doubleQuotedMinMultiLineLength', 'maxAliasCount']);
const _options = (p: Params): Params => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, _NUMERIC.has(k) ? numeric(v) : v]));

export const decode = (text: string, p: Params): unknown => parse(text, _options(p));
/**
 * Output is 1.1-safe by default: strings a YAML 1.1 reader takes as booleans or null (`y`, `n`, `yes`, `no`, `on`, `off`, ...)
 * are quoted, so a file written here keeps its meaning in PyYAML, editors and linters. Pass `version: '1.2'` to opt out.
 */
export const encode = (value: unknown, p: Params): string => stringify(value, { version: '1.1', ..._options(p) });
