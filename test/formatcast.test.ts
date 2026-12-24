import { describe, expect, it, vi } from 'vitest';
import { convert, createRegistry, decode, decodeWithInfo, definePack, detect, encode, FormatcastError, parseSpec } from '../src/index.js';

const bytes = (s: string) => new TextEncoder().encode(s);

describe('parseSpec', () => {
  it('reads ids, MIME types and params', () => {
    expect(parseSpec('CSV')).toEqual({ name: 'csv', params: {} });
    expect(parseSpec('csv;delimiter=";";header=false')).toEqual({ name: 'csv', params: { delimiter: ';', header: false } });
    expect(parseSpec('text/csv; header=absent; n=3')).toEqual({ name: 'text/csv', params: { header: 'absent', n: '3' } });
    expect(parseSpec('x;q="a\\"b"')).toEqual({ name: 'x', params: { q: 'a"b' } });
    expect(parseSpec('csv;strict;delimiter="\\t";q="a;b=c"')).toEqual({ name: 'csv', params: { strict: true, delimiter: '\t', q: 'a;b=c' } });
    expect(parseSpec('csv;a=x"y;header=false')).toEqual({ name: 'csv', params: { a: 'x"y', header: false } });
    expect(parseSpec({ id: 'csv', delimiter: '\t' })).toEqual({ name: 'csv', params: { delimiter: '\t' } });
  });
});

describe('the default registry (text pack)', () => {
  it('detects by content, extension and MIME type', async () => {
    expect((await detect('{"a": 1}'))[0].format).toBe('json');
    expect((await detect('[tool]\nname = "x"\n'))[0].format).toBe('toml');
    expect((await detect('a: 1\nb: [2, 3]\n'))[0].format).toBe('yaml');
    expect((await detect('a,b\n1,2\n3,4\n'))[0].format).toBe('csv');
    expect((await detect('a\tb\n1\t2\n3\t4\n'))[0].format).toBe('tsv');
    expect((await detect('{"a":1}\n{"a":2}\n{"a":3}\n'))[0].format).toBe('ndjson');
    expect((await detect('{"a":1}\n{"a":2}\n'))[0].format).toBe('ndjson');
    expect((await detect('anything', { filename: 'x.yml' }))[0].format).toBe('yaml');
    expect((await detect('title = "x"\nbpm = 120 # tempo\n'))[0].format).toBe('toml');
    expect((await detect('bpm=100 C4 D4\n')).map((c) => c.format)).not.toContain('toml');
    expect((await detect('anything', { mimeType: 'application/toml; charset=utf-8' }))[0].format).toBe('toml');
  });

  it('decodes each built-in format', async () => {
    expect(await decode('{"a": [1, 2]}')).toEqual({ a: [1, 2] });
    expect(await decode('a: 1\nb: [2, 3]\n', { filename: 'x.yaml' })).toEqual({ a: 1, b: [2, 3] });
    expect(await decode('[t]\nn = 1\n')).toEqual({ t: { n: 1 } });
    expect(await decode('a,b\n1,"x, ""y"""\n')).toEqual([{ a: '1', b: 'x, "y"' }]);
    expect(await decode('a\tb\n1\t2\n', { filename: 'x.tsv' })).toEqual([{ a: '1', b: '2' }]);
    expect(await decode('{"a":1}\n{"a":2}\n', { format: 'jsonl' })).toEqual([{ a: 1 }, { a: 2 }]);
  });

  it('reads bytes, ArrayBuffers and Blobs, using a File name as a hint', async () => {
    expect(await decode(bytes('\uFEFF{"a":1}'))).toEqual({ a: 1 });
    expect(await decode(bytes('{"a":1}').buffer)).toEqual({ a: 1 });
    const file = new File(['k: v\n'], 'spec.yaml', { type: '' });
    expect(await decode(file)).toEqual({ k: 'v' });
  });

  it('reads a Blob without arrayBuffer() through FileReader (jsdom)', async () => {
    const blob = new Blob(['{"a":1}']);
    Object.defineProperty(blob, 'arrayBuffer', { value: undefined });
    class FakeFileReader {
      result: ArrayBuffer | null = null;
      error: unknown = null;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      readAsArrayBuffer(b: Blob) {
        new Response(b).arrayBuffer().then((r) => ((this.result = r), this.onload?.()));
      }
    }
    vi.stubGlobal('FileReader', FakeFileReader);
    try {
      expect(await decode(blob)).toEqual({ a: 1 });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('takes params from the format spec', async () => {
    expect(await decode('a;b\n1;2\n', { format: 'csv;delimiter=";"' })).toEqual([{ a: '1', b: '2' }]);
    expect(await decode('1,2\n3,4\n', { format: 'text/csv; header=absent' })).toEqual([['1', '2'], ['3', '4']]);
    expect(await decode('1|2\n', { format: { id: 'csv', delimiter: '|', header: false } })).toEqual([['1', '2']]);
  });

  it('encodes, and converts between formats through data', async () => {
    expect(await encode({ a: 1 }, { format: 'json;indent=0' })).toBe('{"a":1}');
    expect(await encode({ a: 1 }, { format: 'yaml' })).toBe('a: 1\n');
  });

  it('quotes strings that a YAML 1.1 reader takes as booleans or null', async () => {
    const { parse } = await import('yaml');
    const risky = ['y', 'n', 'yes', 'no', 'on', 'off', 'true', 'false', '~', 'null', 'Y', 'No', 'ON', 'Off'];
    const value = { vowels: risky, id: 'no' };
    const text = (await encode(value, { format: 'yaml' })) as string;
    expect(text).toContain('id: "no"');
    expect(parse(text, { version: '1.1' })).toEqual(value);
    expect(parse(text)).toEqual(value);
    expect(await encode({ id: 'no' }, { format: 'yaml;version=1.2' })).toBe('id: no\n');
    expect(await encode({ t: { n: 1 } }, { format: 'toml' })).toBe('[t]\nn = 1\n');
    expect(await encode([{ a: 1, b: 'x,y' }, { a: 2 }], { format: 'csv' })).toBe('a,b\n1,"x,y"\n2,\n');
    expect(await encode([[1, 2]], { format: 'tsv' })).toBe('1\t2\n');
    expect(await convert('a: 1\n', { to: 'json;indent=0', filename: 'x.yml' })).toBe('{"a":1}');
    expect(await convert('a,b\n1,2\n', { from: 'csv', to: 'yaml' })).toBe('- a: "1"\n  b: "2"\n');
  });

  it('falls back among content-only guesses, never past a format the name or magic vouches for', async () => {
    const info = await decodeWithInfo('name,note\nann,"time: 10"\nbob,x\n');
    expect([info.format, info.value]).toEqual(['csv', [{ name: 'ann', note: 'time: 10' }, { name: 'bob', note: 'x' }]]);
    // a broken .toml must not come back as CSV rows
    await expect(decode('a = [1, 2]\nb = [3, 4]\na = [5, 6]\n', { filename: 'cfg.toml' })).rejects.toMatchObject({ code: 'DECODE_FAILED' });
    // ...unless the content speaks more strongly for another format
    expect(await decodeWithInfo('{"a":1}\n{"a":2}\n', { filename: 'export.json' })).toMatchObject({ format: 'ndjson', value: [{ a: 1 }, { a: 2 }] });
    expect(await decodeWithInfo('a: 1\n', { filename: 'oops.json' })).toMatchObject({ format: 'yaml', value: { a: 1 } });
    // built-in order breaks ties: YAML with commas stays YAML
    expect(await decodeWithInfo('name: Smith, John\ncity: Paris, France\n')).toMatchObject({ format: 'yaml', value: { name: 'Smith, John', city: 'Paris, France' } });
  });

  it('reads params from a MIME type hint', async () => {
    const latin1 = new Uint8Array([0x61, 0x0a, 0xe9, 0x0a]); // "a\né\n" in ISO-8859-1
    expect(await decode(latin1, { mimeType: 'text/csv; charset=iso-8859-1' })).toEqual([{ a: 'é' }]);
    expect(await decode(latin1, { mimeType: 'Text/CSV; Charset=ISO-8859-1' })).toEqual([{ a: 'é' }]);
  });

  it('round-trips a format to itself with new params', async () => {
    expect(await convert('a,b\n1,2\n', { from: 'csv', to: 'csv;delimiter=";"' })).toBe('a;b\n1;2\n');
    expect(await convert('{ "a": 1 }', { to: 'json;indent=0' })).toBe('{"a":1}');
  });

  it('refuses CSV input or params that would lose data', async () => {
    await expect(encode({ a: 1 }, { format: 'csv' })).rejects.toMatchObject({ code: 'BAD_INPUT' });
    await expect(decode('a,b\n', { format: 'csv;delimiter=' })).rejects.toMatchObject({ code: 'BAD_INPUT' });
    await expect(decode('a\n"x\n', { format: 'csv' })).rejects.toThrow(/unterminated/);
    await expect(decode('a\n1,2\n', { format: 'csv' })).rejects.toThrow(/2 fields/);
    expect(await decode('a\n1,2\n', { format: 'csv;strict=false' })).toEqual([{ a: '1' }]);
    expect(await decode('a,b\n1,2,\n', { format: 'csv' })).toEqual([{ a: '1', b: '2' }]); // a trailing delimiter is not data
    expect(await encode([{ a: { b: 1 } }], { format: 'csv' })).toBe('a\n"{""b"":1}"\n');
  });

  it('explains what it tried when nothing works', async () => {
    await expect(decode(new Uint8Array([0, 1, 2, 3]))).rejects.toMatchObject({ code: 'NO_FORMAT' });
    await expect(decode('{not json', { format: 'json' })).rejects.toMatchObject({ code: 'DECODE_FAILED' });
    await expect(decode('x', { format: 'nope' })).rejects.toThrow(/Unknown format or kind 'nope'/);
  });
});

describe('packs, routes and lazy codecs', () => {
  const songOf = (notes: string) => ({ notes: notes.trim().split(/\s+/) });
  const load = vi.fn(async () => ({ decode: (b: Uint8Array) => songOf(new TextDecoder().decode(b.subarray(4))) }));
  const music = definePack({
    name: 'music',
    formats: [
      { id: 'tune', binary: true, magic: 'TUNE', extensions: ['tune'], kind: 'song', encodes: false, load },
      // a container that decodes to another format: the route chains through it
      { id: 'tunez', binary: true, magic: [0x50, 0x4b], kind: 'tune', decode: (b: Uint8Array) => b.subarray(2) },
      { id: 'abc', sniff: (_, t) => /^X:/m.test(t ?? ''), kind: 'song', decode: (t: string) => songOf(t.replace(/^X:.*$/m, '')) },
    ],
    transforms: [{ from: 'data', to: 'song', cost: 2, convert: (d: { notes: string[] }) => ({ notes: d.notes }) }],
  });

  it('loads a codec only when a request needs it, once', async () => {
    load.mockClear();
    const reg = createRegistry({ packs: [music] });
    await reg.decode('{"x": 1}');
    expect(load).not.toHaveBeenCalled();
    expect(await reg.decode(bytes('TUNEC D E'))).toEqual({ notes: ['C', 'D', 'E'] });
    expect(await reg.decode(bytes('TUNEF'))).toEqual({ notes: ['F'] });
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('preloads on request', async () => {
    load.mockClear();
    const reg = createRegistry({ packs: [music], preload: ['tune'] });
    await reg.ready;
    expect(load).toHaveBeenCalledTimes(1);
    await expect(createRegistry({ preload: ['nope'] }).ready).rejects.toMatchObject({ code: 'NO_FORMAT' });
  });

  it('chains through formats and transforms to the requested kind', async () => {
    const reg = createRegistry({ packs: [music] });
    expect(await reg.decode(bytes('PKTUNEA B'))).toEqual({ notes: ['A', 'B'] });
    expect(reg.route('tunez', 'song')!.map((s) => `${s.op}:${s.from}>${s.to}`)).toEqual(['decode:tunez>tune', 'decode:tune>song']);
    expect(await reg.decode('{"notes": ["G"]}', { to: 'song' })).toEqual({ notes: ['G'] });
    expect(await reg.decode('X:1\nC G\n', { to: 'song' })).toEqual({ notes: ['C', 'G'] });
    const plan = await reg.resolve(bytes('TUNEC'), { to: 'song' });
    expect([plan.format, plan.route.length]).toEqual(['tune', 1]);
    expect(await plan.run()).toEqual({ notes: ['C'] });
  });

  it('hands out routes as data that cannot touch the registry', async () => {
    const reg = createRegistry();
    const info = await reg.decodeWithInfo('[{"a":1,"b":2}]', { format: 'json', to: 'csv' });
    expect(Object.keys(info.route[1]).sort()).toEqual(['cost', 'format', 'from', 'op', 'to']);
    expect(await reg.decode('[{"a":1,"b":2}]', { format: 'json', to: 'csv' })).toBe('a,b\n1,2\n');
  });

  it('routes around a lazy direction the module turns out not to have', async () => {
    const reg = createRegistry({
      builtins: false,
      packs: [{
        formats: [
          { id: 'cheap', extensions: ['c'], kind: 'song', load: async () => ({ decode: (t: string) => ({ t }) }) },
          { id: 'json', kind: 'song', cost: 5, decode: (t: string) => JSON.parse(t), encode: (v: unknown) => JSON.stringify(v) },
        ],
        transforms: [
          { from: 'cheap', to: 'out', cost: 0.5, convert: (v: string) => `via cheap: ${v}` },
          { from: 'json', to: 'out', cost: 0.1, convert: (v: string) => `via json: ${v}` },
        ],
      }],
    });
    // song → cheap (lazy, claimed) → out costs 1.5, song → json → out 5.1; cheap's module has no encode,
    // so the first attempt retires that edge and the second takes the json route
    expect(await reg.decode({ a: 1 }, { format: 'song', to: 'out' })).toBe('via json: {"a":1}');
    expect(reg.route('song', 'out')!.map((s) => s.to)).toEqual(['json', 'out']);
    await expect(reg.encode({ a: 1 }, { format: 'cheap', from: 'song' })).rejects.toThrow(/cannot encode/);
    expect(reg.route('song', 'cheap')).toBeUndefined();
  });

  it('skips candidates with no route to the target', async () => {
    const reg = createRegistry({ packs: [music] });
    await expect(reg.decode('a,b\n1,2\n', { to: 'tune' })).rejects.toMatchObject({ code: 'NO_ROUTE' });
  });

  it('decodes an in-memory value of a named kind', async () => {
    const reg = createRegistry({ packs: [music] });
    expect(await reg.decode({ notes: ['E'] }, { format: 'data', to: 'song' })).toEqual({ notes: ['E'] });
    expect(await reg.decode({ notes: ['E'] }, { format: 'song' })).toEqual({ notes: ['E'] });
    expect(await reg.encode({ a: 1 }, { format: 'json;indent=0' })).toBe('{"a":1}');
  });

  it('merges a re-registered format, or replaces it on request', async () => {
    const reg = createRegistry({ packs: [{ formats: [{ id: 'csv', decode: () => 'mine' }] }] });
    expect(await reg.decode('a,b\n1,2\n', { filename: 'x.csv' })).toBe('mine'); // detection kept, codec swapped
    expect((await reg.detect('', { filename: 'x.tsv' }))[0].format).toBe('tsv');
    reg.register({ formats: [{ id: 'csv', replace: true, decode: () => 'bare' }] });
    expect(await reg.detect('', { filename: 'x.csv' })).toEqual([]);
  });

  it('leaves the registry unchanged when a pack is invalid', async () => {
    const reg = createRegistry();
    expect(() => reg.register({ formats: [{ id: 'b', extends: 'nope' }] })).toThrow(/unknown format 'nope'/);
    expect(() => reg.register({ formats: [{ id: 'c', extensions: ['c'], decode: (t: string) => t }] })).not.toThrow();
  });

  it('lets the latest registration win ties, in detection and in spec lookup alike', async () => {
    const reg = createRegistry({ packs: [{ formats: [{ id: 'geojson', extensions: ['json'], decode: (t: string) => JSON.parse(t) }] }] });
    expect((await reg.detect('', { filename: 'x.json' }))[0].format).toBe('geojson');
    expect(reg.route('.json', 'data')![0].format).toBe('geojson');
  });

  it('names the npm package when a codec dependency is missing', async () => {
    const reg = createRegistry({
      builtins: false,
      packs: [{ formats: [{ id: 'x', extensions: ['x'], requires: ['not-a-real-pkg-xyz'], load: () => import('not-a-real-pkg-xyz' as string) }] }],
    });
    const err = (await reg.decode('...', { filename: 'a.x' }).catch((e: unknown) => e)) as FormatcastError;
    expect(err).toBeInstanceOf(FormatcastError);
    expect(err.code).toBe('MISSING_DEPENDENCY');
    expect(err.message).toMatch(/npm install not-a-real-pkg-xyz/);
    // a missing file that is not one of `requires` is the codec's own bug, reported as is
    const own = createRegistry({ builtins: false, packs: [{ formats: [{ id: 'y', requires: ['yaml'], load: () => import('./no-such-file.js' as string) }] }] });
    const err2 = (await own.decode('...', { format: 'y' }).catch((e: unknown) => e)) as Error;
    expect((err2 as FormatcastError).code).toBe('DECODE_FAILED');
    const { isMissingModuleError } = await import('../src/errors.js');
    expect(isMissingModuleError(new Error("Cannot find module '/app/mods/midi/helpers.mjs'"), 'midi')).toBe(false);
    expect(isMissingModuleError(new Error("Cannot find package 'midi' imported from /app/x.js"), 'midi')).toBe(true);
    expect(isMissingModuleError(new Error('Failed to resolve module specifier "midi/sub"'), 'midi')).toBe(true);
  });
});

describe('names, in any case', () => {
  const pack = definePack({
    formats: [
      { id: 'MusicXML', extensions: ['musicxml'], mimeTypes: ['application/vnd.recordare.musicxml'], kind: 'songSpec', decode: (t: string) => ({ t }), encode: (v: { t: string }) => v.t },
    ],
  });

  it('finds a format or a kind registered with capitals, however it is written', async () => {
    const reg = createRegistry({ packs: [pack], preload: ['MusicXML'] });
    await reg.ready;
    expect(await reg.decode('x', { filename: 'a.musicxml' })).toEqual({ t: 'x' });
    for (const format of ['MusicXML', 'musicxml', 'MUSICXML', { id: 'MusicXML' }, 'application/vnd.recordare.musicxml'])
      expect(await reg.decode('x', { format, to: 'songSpec' })).toEqual({ t: 'x' });
    expect(await reg.decode('x', { format: 'musicxml', to: 'songspec' })).toEqual({ t: 'x' });
    expect(await reg.encode({ t: 'y' }, { format: 'musicxml' })).toBe('y');
    expect((await reg.decodeWithInfo('x', { format: 'musicxml' })).format).toBe('MusicXML');
    expect(reg.route('MusicXML', 'songSpec')!.map((s) => s.op)).toEqual(['decode']);
  });

  it('takes an extension or a MIME type before a kind that differs in case', async () => {
    const reg = createRegistry({ packs: [{ formats: [{ id: 'songfile', extensions: ['song'], kind: 'Song', decode: (t: string) => ({ t }), encode: (v: { t: string }) => `S${v.t}` }] }] });
    expect(await reg.decode('x', { format: 'song' })).toEqual({ t: 'x' });
    expect(await reg.encode({ t: 'y' }, { format: 'song' })).toBe('Sy');
    expect(await reg.decode('x', { format: 'songfile', to: 'Song' })).toEqual({ t: 'x' });
  });

  it('decodes a detected format whose id holds spec syntax', async () => {
    const reg = createRegistry({ packs: [{ formats: [{ id: 'a;b', extensions: ['ab'], decode: (t: string) => ({ t }) }] }] });
    expect(await reg.decode('x', { filename: 'f.ab' })).toEqual({ t: 'x' });
  });

  it('prefers the name as written when two differ only in case', async () => {
    const reg = createRegistry({ packs: [{ formats: [{ id: 'Song', extensions: ['s'], kind: 'song', decode: (t: string) => ({ t }) }] }] });
    expect(await reg.decode('x', { filename: 'a.s', to: 'song' })).toEqual({ t: 'x' });
    expect(await reg.decode('x', { format: 'Song' })).toEqual({ t: 'x' });
  });
});

describe('a direction ruled out keeps the rest of the codec', () => {
  it('makes a registered format, or an alias of it, read-only or write-only', async () => {
    const reg = createRegistry({
      packs: [{
        formats: [
          { id: 'csv', encodes: false },
          { id: 'psv', extends: 'csv', params: { delimiter: '|' } }, // inherits the read-only codec
          { id: 'json', encodes: false }, // inline functions, not a loaded module
          { id: 'json-out', extends: 'yaml', decodes: false },
        ],
      }],
    });
    expect(await reg.decode('a\n1\n', { format: 'csv' })).toEqual([{ a: '1' }]);
    expect(await reg.decode('a|b\n1|2\n', { format: 'psv' })).toEqual([{ a: '1', b: '2' }]);
    expect(await reg.decode('[1]', { format: 'json' })).toEqual([1]);
    expect(await reg.encode({ a: 1 }, { format: 'json-out' })).toBe('a: 1\n');
    for (const format of ['csv', 'psv', 'json']) await expect(reg.encode([{ a: 1 }], { format })).rejects.toMatchObject({ code: 'NO_ROUTE' });
    await expect(reg.decode('a: 1', { format: 'json-out' })).rejects.toMatchObject({ code: 'NO_ROUTE' });
  });

  it('can be allowed again, and counts for a definition with its own functions', async () => {
    const reg = createRegistry({ packs: [{ formats: [{ id: 'json', encodes: false }, { id: 'csv', encodes: false }] }] });
    reg.register({ formats: [{ id: 'json', encodes: true }, { id: 'csv', encodes: true }] });
    expect(await reg.encode([1], { format: 'json;indent=0' })).toBe('[1]');
    expect(await reg.encode([{ a: 1 }], { format: 'csv' })).toBe('a\n1\n');
    reg.register({ formats: [{ id: 'ro', decode: (t: string) => t, encode: (v: string) => v, encodes: false }] });
    await expect(reg.encode('x', { format: 'ro' })).rejects.toMatchObject({ code: 'NO_ROUTE' });
  });

  it('a new codec still replaces the old one as a whole', async () => {
    const reg = createRegistry({ packs: [{ formats: [{ id: 'csv', decode: () => 'mine' }] }] });
    expect(await reg.decode('a\n', { format: 'csv' })).toBe('mine');
    await expect(reg.encode([{ a: 1 }], { format: 'csv' })).rejects.toMatchObject({ code: 'NO_ROUTE' });
  });
});

describe('encode starts where decode ends', () => {
  it('writes what was decoded from a container back into it', async () => {
    const reg = createRegistry({
      packs: [{
        formats: [
          { id: 'zipped', kind: 'score', decode: (t: string) => t.slice(1), encode: (t: string) => `Z${t}` },
          { id: 'score', kind: 'song', decode: (t: string) => ({ notes: t.split(' ') }), encode: (v: { notes: string[] }) => v.notes.join(' ') },
        ],
      }],
    });
    const song = await reg.decode('ZC D', { format: 'zipped' });
    expect(song).toEqual({ notes: ['C', 'D'] });
    expect(await reg.encode(song, { format: 'zipped' })).toBe('ZC D');
    expect(await reg.encode('C D', { format: 'zipped', from: 'score' })).toBe('ZC D');
  });

  it('takes the container\'s own kind when nothing leads back from where decode ends', async () => {
    const box = (id: string, kind: string) => ({ id, kind, decode: (t: string) => t, encode: (t: string) => `${id}(${t})` });
    const reg = createRegistry({
      packs: [{ formats: [box('zipped', 'score'), { id: 'score', kind: 'song', decode: (t: string) => ({ t }) }, box('ying', 'yang'), box('yang', 'ying')] }],
    });
    expect(await reg.encode('C D', { format: 'zipped' })).toBe('zipped(C D)');
    expect(await reg.encode('v', { format: 'ying' })).toBe('ying(v)');
  });
});

describe('text codec params and CSV edges', () => {
  it('keeps every row of a one-column table with an empty cell', async () => {
    const rows = [{ a: 'x' }, { a: '' }, { a: null }, { a: 'y' }];
    const text = (await encode(rows, { format: 'csv' })) as string;
    expect(text).toBe('a\nx\n""\n""\ny\n');
    expect(await decode(text, { format: 'csv' })).toEqual([{ a: 'x' }, { a: '' }, { a: '' }, { a: 'y' }]);
    expect(await encode([['']], { format: "csv;quote='" })).toBe("''\n");
    expect(await encode([['', '']], { format: 'csv' })).toBe(',\n');
  });

  it('reads numbers in YAML options given as text, and leaves the others as text', async () => {
    const value = { a: { b: 1 } };
    expect(await encode(value, { format: 'yaml;indent=4' })).toBe('a:\n    b: 1\n');
    expect(await encode(value, { format: { id: 'yaml', indent: 4 } })).toBe('a:\n    b: 1\n');
    const long = { a: Array.from({ length: 40 }, () => 'word').join(' ') };
    expect(((await encode(long, { format: 'yaml;lineWidth=0' })) as string).trim().split('\n')).toHaveLength(1);
    expect(await encode({ a: null }, { format: 'yaml;nullStr=0' })).toBe('a: 0\n');
    expect(await encode({ a: 1 }, { format: 'json;indent=" "' })).toBe('{\n "a": 1\n}');
  });

  it('takes the CSV columns as text', async () => {
    const rows = [{ a: 1, b: 2, 'c,d': 3 }];
    expect(await encode(rows, { format: 'csv;columns=b' })).toBe('b\n2\n');
    expect(await encode(rows, { format: 'csv;columns="b,a"' })).toBe('b,a\n2,1\n');
    expect(await encode(rows, { format: { id: 'tsv', columns: '"c,d",a' } })).toBe('c,d\ta\n3\t1\n');
    expect(await encode(rows, { format: { id: 'csv', columns: ['b'] } })).toBe('b\n2\n');
    expect(await encode(rows, { format: { id: 'csv', columns: ' b , a ' } })).toBe('b,a\n2,1\n');
    expect(await encode([{ ' a': 1 }], { format: { id: 'csv', columns: '" a"' } })).toBe(' a\n1\n');
    expect(await encode([{ a: 1 }], { format: { id: 'csv', columns: null } })).toBe('a\n1\n');
    for (const columns of ['', 'a\nb', true, 3]) await expect(encode(rows, { format: { id: 'csv', columns } })).rejects.toMatchObject({ code: 'BAD_INPUT' });
  });

  it('refuses a column name used twice, unless strict=false or nothing is lost', async () => {
    await expect(decode('a,b,a\n1,2,3\n', { format: 'csv' })).rejects.toThrow(/more than one column "a"/);
    expect(await decode('a,b,a\n1,2,3\n', { format: 'csv;strict=false' })).toEqual([{ a: '3', b: '2' }]);
    expect(await decode('a,b,a\n1,2,3\n', { format: 'csv;header=false' })).toEqual([['a', 'b', 'a'], ['1', '2', '3']]);
    expect(await decode('a,,\n1,,\n', { format: 'csv' })).toEqual([{ a: '1', '': '' }]); // trailing delimiters are not data
    await expect(decode('a,,\n1,x,\n', { format: 'csv' })).rejects.toMatchObject({ code: 'BAD_INPUT' });
    expect(await decode('a, , \n1,,\n', { format: 'csv' })).toEqual([{ a: '1', ' ': '' }]);
  });

  it('says so for a detected file too, rather than reading it as a weaker format', async () => {
    const tsv = 'Name, first\tDate\tDate\nDoe, J\t1\t2\nRoe, K\t3\t4\n';
    await expect(decode(tsv)).rejects.toThrow(/more than one column "Date"/);
    await expect(decode('- a,b,b\n- 1,2,3\n')).rejects.toThrow(/more than one column "b"/);
  });
});
