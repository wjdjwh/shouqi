// One worksheet, no cell formulas or external parts. All cell values are explicit text.
function workbook(rows, template) {
  if (!Array.isArray(rows) || !rows.length || !Array.isArray(rows[0]) || !rows[0].length) {
    throw Error('请提供包含表头的二维文本表格。');
  }
  const columns = rows[0].length;
  if (columns > 16384) throw Error('XLSX 最多支持 16,384 列。');
  if (rows.length > 1048576) throw Error('XLSX 最多支持 1,048,576 行。');
  if (rows.length * columns > 1_000_000) throw Error('一次最多导出 100 万个单元格（含表头）。');

  // Only blank workbooks receive input aids. Ordinary exports remain unchanged.
  let fields;
  if (template != null && rows.length === 1) {
    const engine = typeof module === 'undefined' ? Intake : require('./core.js');
    fields = engine.template(template).fields;
    if (fields.length !== columns || fields.some((f, i) => f.name !== rows[0][i])) {
      throw Error('空表列名或顺序与模板不一致。');
    }
  }

  function column(n) {
    let result = '';
    while (n > 0) {
      n--;
      result = String.fromCharCode(65 + n % 26) + result;
      n = Math.floor(n / 26);
    }
    return result;
  }
  const letters = Array.from({ length: columns }, (_, i) => column(i + 1));
  const widths = fields ? fields.map(f => {
    if (f.type === 'text') return 26;
    if (f.type === 'id') return 22;
    if (f.type === 'enum') return Math.min(44, Math.max(18, ...f.options.map(s => s.length * 2 + 5)));
    return 18;
  }) : Array(columns).fill(12);
  let total = 0;
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    if (!Array.isArray(row) || row.length !== columns) throw Error('第 ' + (r + 1) + ' 行与表头列数不同。');
    for (let c = 0; c < columns; c++) {
      const value = row[c];
      const address = letters[c] + (r + 1);
      if (typeof value !== 'string') throw Error(address + ' 不是文本，请先转换为字符串。');
      if (value.length > 32767) throw Error(address + ' 超过 32,767 个字符，无法完整导出。');
      total += value.length;
      if (total > 8_000_000) throw Error('表格文本总量超过 800 万字符，请分批导出。');
      if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uD800-\uDFFF\uFFFE\uFFFF]/u.test(value)) {
        throw Error(address + ' 含有 XML 不支持的字符。');
      }
      let width = 0, max = 0, breaks = 0;
      for (const char of value) {
        if (char === '\n') breaks++;
        if (char === '\n' || char === '\r') width = 0;
        else width += char === '\t' ? 4 : char.codePointAt(0) < 256 ? 1 : 2;
        max = Math.max(max, width);
      }
      if (breaks > 253) throw Error(address + ' 超过 253 个换行符，无法完整导出。');
      widths[c] = Math.min(54, Math.max(widths[c], max + (r ? 3 : 6)));
    }
  }

  function inline(value) {
    const escape = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/\r/g, '&#13;');
    const text = s => '<t xml:space="preserve">' + escape(s) + '</t>';
    // Keep a literal _xHHHH_ from becoming an OOXML escape. Splitting immediately
    // after its first underscore keeps each run literal even in simpler readers.
    const pattern = /_(?=[xX][0-9a-fA-F]{4}_)/g;
    let start = 0, runs = '';
    for (const match of value.matchAll(pattern)) {
      const next = match.index + 1;
      runs += '<r>' + text(value.slice(start, next)) + '</r>';
      start = next;
    }
    return start ? runs + '<r>' + text(value.slice(start)) + '</r>' : text(value);
  }

  // OOXML text escapes are separate from XML attribute escaping. Avoid splitting
  // a surrogate pair if a column title exceeds the prompt title limit.
  function attribute(value, limit) {
    const pieces = [];
    let pos = 0;
    for (const ch of value) {
      pieces.push(ch === '_' && /^_[xX][0-9a-fA-F]{4}_/.test(value.slice(pos)) ? '_x005F_' : ch);
      pos += ch.length;
    }
    let out = pieces.join('');
    if (out.length > limit) {
      let length = out.length;
      while (length >= limit) length -= pieces.pop().length;
      out = pieces.join('') + '…';
    }
    return out.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  }

  function validation(f, i) {
    let hint = f.required ? '必填 · ' : '选填 · ';
    let list = '';
    if (f.type === 'id') hint += '编号。按文本填写，保留前导零，前后不留空格。';
    else if (f.type === 'text') hint += '文本。请填写单行文字，最多 1,000 字。';
    else if (f.type === 'date') hint += '日期。请按 YYYY-MM-DD 填写，例如 2028-02-29。';
    else if (f.type === 'enum') {
      // Only a short, quoted literal list may occupy formula1. There is no
      // general-purpose formula path, reference, link, or secondary sheet.
      const joined = f.options.join(',');
      if (joined.length <= 200 && f.options.every(v => /^[a-zA-Z0-9\u4e00-\u9fff]{1,30}$/.test(v))) {
        list = '<formula1>"' + joined + '"</formula1>';
      }
      hint += '单选。';
      const choices = f.options.map(s => '「' + s + '」').join('、');
      hint += choices.length <= 230 ? '可选 ' + choices : '选项较多，请向收表人索取完整选项。';
    } else {
      hint += f.type === 'integer' ? '整数。' : '小数或整数。';
      if (f.min !== undefined) hint += '不小于 ' + f.min + '。';
      if (f.max !== undefined) hint += '不大于 ' + f.max + '。';
      hint += '使用半角数字，不加单位或千位分隔符。';
    }
    const mode = list ? 'type="list" showDropDown="0" showErrorMessage="1" errorStyle="stop" ' +
      'errorTitle="选项不匹配" error="请从下拉列表中选择一项。"' : 'type="none" showErrorMessage="0"';
    return '<dataValidation ' + mode + ' showInputMessage="1" allowBlank="' + (f.required ? 0 : 1) +
      '" promptTitle="' + attribute(f.name, 32) + '" prompt="' + attribute(hint, 255) +
      '" sqref="' + letters[i] + '2:' + letters[i] + '20001">' + list + '</dataValidation>';
  }

  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const relationships = entries => xml + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    entries.map(([type, target], i) => '<Relationship Id="rId' + (i + 1) + '" Type="' + rel + '/' +
      type + '" Target="' + target + '"/>').join('') + '</Relationships>';
  const styles = xml + '<styleSheet xmlns="' + main + '">' +
    '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font>' +
    '<font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts>' +
    '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FF245368"/><bgColor indexed="64"/></patternFill></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    [false, true].map(head => '<xf numFmtId="49" fontId="' + (head ? 1 : 0) + '" fillId="' +
      (head ? 2 : 0) + '" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1" applyFill="1" applyFont="1">' +
      '<alignment horizontal="left" vertical="center" wrapText="1"/></xf>').join('') +
    '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

  // Encode in chunks to avoid retaining a second full copy of the worksheet XML.
  const encoder = typeof TextEncoder === 'function' ? new TextEncoder() : null;
  function utf8(value) {
    if (encoder) return encoder.encode(value);
    // Plain node:vm contexts may omit Web APIs.
    const encoded = encodeURIComponent(value);
    const bytes = new Uint8Array(encoded.length);
    let used = 0;
    for (let i = 0; i < encoded.length; i++) {
      if (encoded[i] === '%') {
        bytes[used++] = parseInt(encoded.slice(i + 1, i + 3), 16);
        i += 2;
      } else bytes[used++] = encoded.charCodeAt(i);
    }
    return bytes.subarray(0, used);
  }
  const range = 'A1:' + letters[columns - 1] + rows.length;
  const chunks = [];
  let sheet = xml + '<worksheet xmlns="' + main + '"><dimension ref="' + range + '"/>' +
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' +
    '<selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>' +
    '<sheetFormatPr defaultRowHeight="19"/><cols>' +
    widths.map((w, i) => {
      const style = fields && ['text','id','enum'].includes(fields[i].type) ? ' style="1"' : '';
      return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"' + style + '/>';
    }).join('') +
    '</cols><sheetData>';
  for (let r = 0; r < rows.length; r++) {
    sheet += '<row r="' + (r + 1) + '"' + (r ? '' : ' ht="28" customHeight="1"') + '>';
    for (let c = 0; c < columns; c++) {
      sheet += '<c r="' + letters[c] + (r + 1) + '" s="' + (r ? 1 : 2) + '" t="inlineStr"><is>' +
        inline(rows[r][c]) + '</is></c>';
      if (sheet.length >= 65536) {
        chunks.push(utf8(sheet));
        sheet = '';
      }
    }
    sheet += '</row>';
  }
  const validations = fields ? '<dataValidations count="' + fields.length + '">' +
    fields.map(validation).join('') + '</dataValidations>' : '';
  chunks.push(utf8(sheet + '</sheetData><autoFilter ref="' + range + '"/>' + validations + '</worksheet>'));
  const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
  const files = [
    ['[Content_Types].xml', xml + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="' + mime + 'sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="' + mime + 'styles+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="' + mime + 'worksheet+xml"/></Types>'],
    ['_rels/.rels', relationships([['officeDocument', 'xl/workbook.xml']])],
    ['xl/workbook.xml', xml + '<workbook xmlns="' + main + '" xmlns:r="' + rel + '">' +
      '<bookViews><workbookView/></bookViews><sheets><sheet name="数据" sheetId="1" r:id="rId1"/></sheets></workbook>'],
    ['xl/_rels/workbook.xml.rels', relationships([['worksheet', 'worksheets/sheet1.xml'], ['styles', 'styles.xml']])],
    ['xl/styles.xml', styles],
    ['xl/worksheets/sheet1.xml', chunks]
  ];

  // Standard ZIP with stored entries and fixed timestamps, reproducible byte for byte.
  const table = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let i = 0; i < 8; i++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
    return n;
  });
  let size = 22;
  const records = files.map(([filename, content]) => {
    const name = utf8(filename);
    const parts = typeof content === 'string' ? [utf8(content)] : content;
    let crc = 0xffffffff, bytes = 0;
    for (const part of parts) {
      bytes += part.length;
      for (let i = 0; i < part.length; i++) crc = (crc >>> 8) ^ table[(crc ^ part[i]) & 255];
    }
    size += 30 + 46 + 2 * name.length + bytes;
    return { name, parts, bytes, crc: ~crc };
  });
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  let pos = 0;
  function u16(n) { view.setUint16(pos, n, true); pos += 2; }
  function u32(n) { view.setUint32(pos, n, true); pos += 4; }
  function append(bytes) { out.set(bytes, pos); pos += bytes.length; }
  function header(record, central) {
    u32(central ? 0x02014b50 : 0x04034b50);
    if (central) u16(20);
    u16(20); u16(0x800); u16(0); u16(0); u16(33);
    u32(record.crc); u32(record.bytes); u32(record.bytes);
    u16(record.name.length); u16(0);
    if (central) { u16(0); u16(0); u16(0); u32(0); u32(record.offset); }
    append(record.name);
  }
  for (const record of records) {
    record.offset = pos;
    header(record, false);
    for (const part of record.parts) append(part);
  }
  const directory = pos;
  for (const record of records) header(record, true);
  const directorySize = pos - directory;
  u32(0x06054b50); u16(0); u16(0); u16(records.length); u16(records.length);
  u32(directorySize); u32(directory); u16(0);
  return out;
}

if (typeof module !== 'undefined') module.exports = { workbook };
