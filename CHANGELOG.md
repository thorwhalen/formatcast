# Changelog

## Unreleased

- CSV: with a header that uses a column name twice, decoding is an error in strict mode (the default). It kept only the last of the columns before. Pass `strict=false` for that, or `header=false` for rows as arrays.
- `encode` to a container format starts from the kind `decode` of it ends at (an `mxl` file is written from a song). Pass `from` to give it the inner format's own text.
- `decodes: false` or `encodes: false` on a registered format or an alias drops that direction and keeps the rest of the codec.
- Format ids and kinds registered with capitals are found, and names in a spec match in any case.
- CSV: a lone empty field is written as two quotes, so the row is still there when read back; `columns` may be given as text.
- YAML: numeric options work from a spec string (`yaml;indent=4`).
