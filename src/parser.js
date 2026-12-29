// Parse a headed CSV/TSV table. Line numbers refer to the original text, not row indexes.
function parseTable(text, format = 'auto') {
  function fail(code, line = 0, extra = {}) {
    throw Object.assign(new Error(code), { code, line }, extra);
  }

  if (!['auto', 'csv', 'tsv', 'semicolon'].includes(format)) fail('format');
  if (text.length > 2_000_000) fail('tooLong');
  if (text.includes('\0')) fail('nul');
  const input = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  let pos = 0;
  let line = 1;

  function skipEmptyLines() {
    while (input[pos] === '\n') {
      pos++;
      line++;
    }
  }

  // Only inspect the header. In pasted TSV, commas often belong to a field.
  function detectDelimiter() {
    let quoted = false;
    for (let i = pos; i < input.length; i++) {
      if (input[i] === '"') quoted = !quoted; // A doubled quote toggles twice.
      if (!quoted && input[i] === '\t') return '\t';
      if (!quoted && input[i] === '\n') break;
    }
    return ',';
  }

  skipEmptyLines();
  if (pos === input.length) fail('empty');
  const delimiter = format === 'auto' ? detectDelimiter() : format === 'tsv' ? '\t' : format === 'semicolon' ? ';' : ',';

  function atBoundary() {
    return pos === input.length || input[pos] === delimiter || input[pos] === '\n';
  }

  function readField(startLine) {
    if (input[pos] !== '"') {
      const start = pos;
      while (!atBoundary()) {
        if (input[pos] === '"') fail('quote', startLine);
        pos++;
      }
      return input.slice(start, pos);
    }

    const start = ++pos;
    while (pos < input.length) {
      const ch = input[pos++];
      if (ch === '\n') line++;
      if (ch !== '"') continue;
      if (input[pos] === '"') {
        pos++;
        continue;
      }
      if (!atBoundary()) fail('quote', startLine);
      return input.slice(start, pos - 1).replace(/""/g, '"');
    }
    fail('quote', startLine);
  }

  let headers;
  const rows = [];
  while (pos < input.length) {
    const startLine = line;
    const cells = [];
    for (;;) {
      if (cells.length === 100) fail('tooManyColumns', startLine);
      cells.push(readField(startLine));
      if (input[pos] !== delimiter) break;
      pos++;
    }

    if (!headers) {
      headers = cells.map(name => name.trim());
      if (headers.includes('')) fail('blankHeader', startLine);
      if (new Set(headers).size !== headers.length) fail('duplicateHeader', startLine);
    } else {
      if (cells.length !== headers.length) {
        fail('width', startLine, { expected: headers.length, actual: cells.length });
      }
      if (rows.length === 20_000) fail('tooManyRows', startLine);
      if ((rows.length + 2) * headers.length > 250_000) fail('tooManyCells', startLine);
      rows.push({ line: startLine, cells });
    }
    skipEmptyLines();
  }
  return { headers, rows, delimiter };
}

if (typeof module !== 'undefined') module.exports = { parseTable };
