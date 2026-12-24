# Changelog

## Unreleased

- CSV: with a header that uses a column name twice, decoding is an error in strict mode (the default). It kept only the last of the columns before. Pass `strict=false` for that, or `header=false` for rows as arrays. Detection does not go on to a weaker format after this error.
- `encode` to a container format starts from the kind `decode` of it ends at (an `mxl` file is written from a song), when the inner format can be written. Pass `from` to give it the inner format's own text.
- `decodes: false` or `encodes: false` on a registered format or an alias drops that direction and keeps the rest of the codec; it also counts for inline `decode` and `encode` functions.
- Format ids and kinds registered with capitals are found, and names in a spec match in any case. A name as written goes first: with an id or extension `song` and a kind `Song`, the spec `Song` is now the kind.
- CSV: a lone empty field is written as two quotes, so the row is still there when read back; `columns` may be given as text.
- YAML: numeric options work from a spec string (`yaml;indent=4`, `lineWidth`, `minContentWidth`, `doubleQuotedMinMultiLineLength`, `maxAliasCount`). As text they were ignored or an error, so a spec that already carried one may now change the output or, for `maxAliasCount`, refuse a file.
