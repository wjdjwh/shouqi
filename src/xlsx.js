// Offline .xlsx reader. ZIP and XML functions adapted from FormHarvest,
// DraftSift and PackRoll (MIT). See LICENSE.
const ExcelReader = (() => {
'use strict';

// Central directory reader shared with the PackRoll project. No writes to disk.
async function readZipDirectory(file) {
  const length = file.size;
  if (length > 24 * 1024 ** 2) throw Error('单份文件不能超过 24 MiB。');
  if (length < 22) throw Error('文件过短，无法读取 ZIP 目录。');
  async function read(start, end) {
    let bytes;
    try {
      bytes = await file.slice(start, end).arrayBuffer();
    } catch {
      throw Error('ZIP 文件无法读取，请重新选择文件。');
    }
    if (bytes.byteLength !== end - start) throw Error('ZIP 文件读取不完整。');
    return new DataView(bytes);
  }

  // The end record is 22 bytes followed by an optional 0–65535 byte comment.
  let tail = await read(length - 22, length);
  let pos = 0;
  if (tail.getUint32(0, true) !== 0x06054b50 || tail.getUint16(20, true)) {
    tail = await read(Math.max(0, length - 22 - 65535), length);
    for (pos = tail.byteLength - 22; pos >= 0; pos--) {
      if (tail.getUint32(pos, true) === 0x06054b50 &&
          pos + 22 + tail.getUint16(pos + 20, true) === tail.byteLength) break;
    }
    if (pos < 0) throw Error('无法读取完整的工作簿，请确认文件未加密并另存为 .xlsx。');
  }

  const end = length - tail.byteLength + pos;
  const count = tail.getUint16(pos + 10, true);
  const size = tail.getUint32(pos + 12, true);
  const start = tail.getUint32(pos + 16, true);
  const zip64 = '暂不支持 ZIP64 压缩包。';
  const split = '暂不支持分卷 ZIP，请使用单个完整压缩包。';
  const invalid = 'ZIP 中心目录不完整或格式有误。';
  if (count === 0xffff || size === 0xffffffff || start === 0xffffffff) throw Error(zip64);
  if (tail.getUint16(pos + 4, true) || tail.getUint16(pos + 6, true) ||
      tail.getUint16(pos + 8, true) !== count) throw Error(split);
  if (count > 2_000) throw Error('压缩包最多包含 2,000 项。');
  if (size > 2 * 1024 ** 2) throw Error('ZIP 中心目录不能超过 2 MiB。');
  if (start + size <= end - 20 && (await read(end - 20, end)).getUint32(0, true) === 0x07064b50) {
    throw Error(zip64);
  }
  if (start + size !== end || size < 46 * count) throw Error(invalid);

  const utf = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  const entries = [];
  const dir = await read(start, end);
  let at = 0;
  for (let i = 0; i < count; i++) {
    if (at + 46 > size || dir.getUint32(at, true) !== 0x02014b50) throw Error(invalid);
    const flags = dir.getUint16(at + 8, true);
    const packed = dir.getUint32(at + 20, true);
    const unpacked = dir.getUint32(at + 24, true);
    const nameLength = dir.getUint16(at + 28, true);
    const nameEnd = at + 46 + nameLength;
    const extraEnd = nameEnd + dir.getUint16(at + 30, true);
    const next = extraEnd + dir.getUint16(at + 32, true);
    const disk = dir.getUint16(at + 34, true);
    const attr = dir.getUint32(at + 38, true);
    const local = dir.getUint32(at + 42, true);
    if (!nameLength || nameLength > 1024 || next > size) throw Error(invalid);
    if (disk === 0xffff || [packed, unpacked, local].includes(0xffffffff)) throw Error(zip64);
    if (disk) throw Error(split);
    for (let p = nameEnd; p < extraEnd;) {
      if (p + 4 > extraEnd) throw Error(invalid);
      if (dir.getUint16(p, true) === 1) throw Error(zip64);
      p += 4 + dir.getUint16(p + 2, true);
      if (p > extraEnd) throw Error(invalid);
    }
    if (local + 30 + packed > start) throw Error(invalid);
    const bytes = new Uint8Array(dir.buffer, at + 46, nameLength);
    let path;
    try { path = utf.decode(bytes); }
    catch { throw Error('文档内部文件名编码有误。'); }
    if (!path || path.includes('\0')) throw Error('ZIP 中含有无效文件名。');
    const isDir = path.endsWith('/') || !!(attr & 16) || (attr >>> 28) === 4;
    entries.push({ path, size: unpacked, dir: isDir, encrypted: !!(flags & 0x41),
      method: dir.getUint16(at + 10, true), packed, local, start,
      checksum: dir.getUint32(at + 16, true) });
    at = next;
  }
  if (at !== size) throw Error(invalid);
  return entries;
}

const crcTable = Uint32Array.from({length:256}, (_, i) => {
  for (let b=0;b<8;b++) i = i&1 ? (i>>>1)^0xedb88320 : i>>>1;
  return i;
});
function checksumOf(data) {
  let value = 0xffffffff;
  for (const byte of data) value = crcTable[(value ^ byte) & 255] ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}

// Only the selected XML parts are read. Cap output while streaming, even when
// the declared size is wrong. Disallow encrypted and unsupported members.
async function readPart(file, e, limit) {
  if (e.encrypted || ![0,8].includes(e.method)) throw Error('文档包含加密或不支持的压缩格式。');
  if (e.size > limit * 1024 ** 2) throw Error('单个 Excel 部件解压后超过 ' + limit + ' MiB。');
  const head = new DataView(await file.slice(e.local,e.local+30).arrayBuffer());
  if (head.byteLength!==30 || head.getUint32(0,true)!==0x04034b50 ||
      head.getUint16(8,true)!==e.method || (head.getUint16(6,true)&0x41)) throw Error('无法核对文件目录。');
  const nameLength = head.getUint16(26,true);
  const at = e.local+30+nameLength+head.getUint16(28,true);
  if (!(head.getUint16(6,true) & 8) &&
      (head.getUint32(14,true) !== e.checksum || head.getUint32(18,true) !== e.packed ||
       head.getUint32(22,true) !== e.size)) throw Error('文件部件长度或校验码不一致。');
  if (at+e.packed>e.start || await file.slice(e.local+30,e.local+30+nameLength).text()!==e.path)
    throw Error('文件部件索引不一致。');
  const data = file.slice(at,at+e.packed);
  // Keep individual input chunks small even for a forged uncompressed size.
  let cursor = 0;
  let stream = new ReadableStream({
    async pull(controller) {
      if (cursor >= data.size) return controller.close();
      const next = Math.min(cursor + 8192, data.size);
      controller.enqueue(new Uint8Array(await data.slice(cursor, next).arrayBuffer()));
      cursor = next;
    }
  });
  if (e.method===8) {
    let ds;
    try { ds = new DecompressionStream('deflate-raw'); }
    catch { throw Error('请用支持原始 DEFLATE 的新版浏览器打开。'); }
    stream = stream.pipeThrough(ds);
  }
  const out = new Uint8Array(e.size), reader = stream.getReader();
  let used = 0;
  for (;;) {
    let chunk;
    try { chunk = await reader.read(); }
    catch { throw Error('解压工作簿失败，请检查文件是否受损。'); }
    const {value,done} = chunk;
    if (done) break;
    if (used+value.length>out.length) {
      await reader.cancel();
      throw Error('XML 部件长度异常。');
    }
    out.set(value,used);
    used+=value.length;
  }
  if (used!==e.size || checksumOf(out)!==e.checksum) throw Error('XML 部件不完整。');
  const encoding = out[0]===255 && out[1]===254 ? 'utf-16le' : out[0]===254 && out[1]===255 ? 'utf-16be' : 'utf-8';
  try { return new TextDecoder(encoding,{fatal:true}).decode(out); }
  catch { throw Error('文档内部的 XML 编码有误。'); }
}


const mainNS = new Set(['http://schemas.openxmlformats.org/spreadsheetml/2006/main',
  'http://purl.oclc.org/ooxml/spreadsheetml/main']);
const relationshipNS = new Set(['http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  'http://purl.oclc.org/ooxml/officeDocument/relationships']);
const packageNS = new Set(['http://schemas.openxmlformats.org/package/2006/relationships']);
const typesNS = new Set(['http://schemas.openxmlformats.org/package/2006/content-types']);
const invalidXML = () => { throw Error('Excel 内部 XML 结构有误，请检查文件或另存为 .xlsx。'); };
const xmlInvalidChar = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/u;
const named = new Map([['amp','&'],['quot','"'],['apos',"'"],['lt','<'],['gt','>']]);
function decodeText(text) {
  if (!text.includes('&')) return text;
  return text.replace(/&(?:([a-z]+|#[0-9]{1,9}|#x[\da-fA-F]{1,8});)?/g, (_, key) => {
    if (!key) invalidXML();
    if (named.has(key)) return named.get(key);
    if (!key.startsWith('#')) invalidXML();
    const num = Number(key.slice(1).replace(/^x/, '0x'));
    if (!Number.isInteger(num) || num > 0x10ffff) invalidXML();
    const ch = String.fromCodePoint(num);
    if (xmlInvalidChar.test(ch)) invalidXML();
    return ch;
  });
}

// Strict, bounded subset of XML for the same behavior with or without a DOM.
// No entity declarations, external resources, processing instructions or callbacks into markup.
function walkXML(xml, root, open, chars = () => {}, close = () => {}) {
  if (typeof xml !== 'string' || xml.length > 24 * 1024 ** 2) throw Error('正文 XML 过大。');
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error('不支持带 DTD 或自定义实体的文档。');
  if (xmlInvalidChar.test(xml)) invalidXML();
  xml = xml.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const namePattern = /[A-Za-z_][A-Za-z0-9._-]*(?::[A-Za-z_][A-Za-z0-9._-]*)?/y;
  const spacesForRoot = root === 'Types' ? typesNS : root === 'Relationships' ? packageNS : mainNS;
  let pos = 0, nodes = 0, rootSeen = false;
  const stack = [];
  const base = Object.create(null);
  base.xml = 'http://www.w3.org/XML/1998/namespace';
  function name() {
    namePattern.lastIndex = pos;
    const entry = namePattern.exec(xml);
    if (!entry || entry[0].length > 200) invalidXML();
    pos = namePattern.lastIndex;
    return entry[0];
  }
  function spaces() {
    const start = pos;
    while (pos < xml.length && /[ \n\t]/.test(xml[pos])) pos++;
    return pos - start;
  }
  function endNode() {
    const node = stack.pop();
    if (!node) invalidXML();
    close(node.local);
  }
  if (xml.startsWith('<?xml') && /\s/.test(xml[5])) {
    const end = xml.indexOf('?>');
    if (end < 0 || end > 512 || xml.slice(1,end).includes('<')) invalidXML();
    pos = end + 2;
  }
  while (pos < xml.length) {
    const parent = stack[stack.length-1];
    if (xml[pos] !== '<') {
      let end = xml.indexOf('<',pos);
      if (end === -1) end = xml.length;
      const value = xml.slice(pos,end);
      if ((!parent && value.trim()) || value.includes(']]>')) invalidXML();
      const literal = decodeText(value);
      if (parent) chars(parent.local, literal);
      pos = end;
      continue;
    }
    if (xml.startsWith('<!--',pos)) {
      const end = xml.indexOf('--',pos+4);
      if (end < 0 || xml[end+2] !== '>') invalidXML();
      pos = end + 3;
      continue;
    }
    if (xml.startsWith('<![CDATA[',pos)) {
      const end = xml.indexOf(']]>',pos+9);
      if (!parent || end < 0) invalidXML();
      chars(parent.local, xml.slice(pos+9,end));
      pos = end + 3;
      continue;
    }
    ++pos;
    if (xml[pos] === '/') {
      ++pos;
      if (!parent || name() !== parent.tag) invalidXML();
      spaces();
      if (xml[pos++] !== '>') invalidXML();
      endNode();
      continue;
    }
    if (++nodes > 1_200_000 || stack.length >= 80) throw Error('正文的 XML 节点或嵌套层数过多。');
    const tag = name();
    const attrs = new Map();
    let ns = parent ? parent.ns : base;
    let own = false;
    while (spaces() && xml[pos] !== '/' && xml[pos] !== '>') {
      const key = name();
      if (attrs.has(key) || attrs.size >= 192) invalidXML();
      spaces();
      if (xml[pos++] !== '=') invalidXML();
      spaces();
      const quote = xml[pos++];
      if (quote !== '"' && quote !== "'") invalidXML();
      const end = xml.indexOf(quote,pos);
      if (end < 0 || end - pos > 65536) invalidXML();
      const raw = xml.slice(pos,end);
      if (raw.includes('<')) invalidXML();
      const value = decodeText(raw);
      attrs.set(key,value);
      if (key === 'xmlns' || key.startsWith('xmlns:')) {
        if (!own) { ns = Object.create(ns); own = true; }
        const prefix = key === 'xmlns' ? '' : key.slice(6);
        if (prefix === 'xmlns' || (prefix === 'xml' && value !== base.xml)) invalidXML();
        Object.defineProperty(ns, prefix, { value });
      }
      pos = end + 1;
    }
    const isEmpty = xml[pos] === '/';
    if (isEmpty) ++pos;
    if (xml[pos++] !== '>') invalidXML();
    const colon = tag.indexOf(':');
    const prefix = colon < 0 ? '' : tag.slice(0,colon);
    if (prefix && !ns[prefix]) invalidXML();
    const local = spacesForRoot.has(ns[prefix]) ? tag.slice(colon+1) : '';
    if (!parent) {
      if (rootSeen || local !== root) invalidXML();
      rootSeen = true;
    }
    if (parent && (parent.local === 't' || parent.local === 'v')) invalidXML();
    let relId;
    for (const [key,value] of attrs) {
      const cut = key.indexOf(':');
      if (cut < 0) continue;
      const prefix = key.slice(0,cut);
      if (prefix === 'xmlns') continue;
      if (!ns[prefix]) invalidXML();
      if (relationshipNS.has(ns[prefix]) && key.slice(cut+1) === 'id') {
        if (relId !== undefined) invalidXML();
        relId = value;
      }
    }
    open(local, parent?.local, attrs, relId, stack.at(-2)?.local);
    stack.push({tag,local,ns});
    if (isEmpty) endNode();
  }
  if (!rootSeen || stack.length) invalidXML();
}


function integer(s) {
  if (typeof s !== 'string' || !/^\d{1,9}$/.test(s)) invalidXML();
  return Number(s);
}
function flag(value) {
  if (value === undefined || value === '0' || value === 'false') return false;
  if (value !== '1' && value !== 'true') invalidXML();
  return true;
}

// OOXML escape sequences belong to individual text runs, not to the joined
// string. Skip phonetic annotations (rPh) and other non-display metadata.
function unescapeText(value) {
  const decoded = value.replace(/_x([0-9a-f]{4})_/gi, (_, hex) => String.fromCharCode(parseInt(hex,16)));
  if (xmlInvalidChar.test(decoded)) throw Error('文本含有无法安全保留的控制字符。');
  return decoded;
}
function textRuns(owner) {
  let reading = false, part = '', value = '';
  return {
    start(tag, parent, grandparent) {
      if ((parent === owner && !['r','t','rPh','phoneticPr'].includes(tag)) ||
          (grandparent === owner && parent === 'r' && !['t','rPr'].includes(tag))) {
        throw Error('单元格使用了无法识别的文本格式，请在副本中粘贴为值后重试。');
      }
      if (tag === 't' && (parent === owner || (parent === 'r' && grandparent === owner))) {
        reading = true;
      }
    },
    add(text) {
      if (reading) part += text;
    },
    end(tag) {
      if (reading && tag === 't') {
        value += unescapeText(part);
        if (value.length > 32767) throw Error('单元格文本超过 32,767 个字符。');
        part = '';
        reading = false;
      }
    },
    take() {
      const result = value;
      value = '';
      return result;
    }
  };
}
function parseShared(xml) {
  const strings = [], runs = textRuns('si');
  let total = 0;
  walkXML(xml, 'sst', (tag, parent, attrs, id, grandparent) => {
    if (tag === 'si' && parent !== 'sst') invalidXML();
    if (parent === 'sst' && !['si','extLst'].includes(tag)) invalidXML();
    runs.start(tag, parent, grandparent);
  }, (tag,text) => {
    if (['si','sst','r'].includes(tag) && text.trim()) invalidXML();
    runs.add(text);
  }, tag => {
    runs.end(tag);
    if (tag === 'si') {
      const value = runs.take();
      total += value.length;
      if (strings.length >= 500000 || total > 8_000_000) throw Error('工作簿共享文本过多，请拆分工作簿。');
      strings.push(value);
    }
  });
  return strings;
}

function formatKind(id, code) {
  if (code === undefined) {
    if ([14,15,16,17,27,28,29,30,31,34,35,36,50,51,52,53,54,55,56,57,58].includes(id)) return 'date';
    if ([18,19,20,21,32,33,45,47].includes(id)) return 'time';
    if (id === 22) return 'datetime';
    if (id === 46) return 'duration';
    return [0,1,2,3,4,49].includes(id) ? 'plain' : 'raw';
  }
  if (/^0{2,100}(?:;@)?$/.test(code)) return code.split(';')[0].length;
  // The same fixed-width identifier can be saved as separate positive,
  // negative and zero masks. WPS may escape the minus sign. Require all
  // numeric sections to agree before adding any leading zeros.
  const padded = /^(0{2,100});(?:\[(?:Black|Blue|Cyan|Green|Magenta|Red|White|Yellow)\])?\\?-\1(?:;\1(?:;@)?)?$/i.exec(code);
  if (padded) return padded[1].length;
  if (/^general$|^@$/i.test(code)) return 'plain';
  // Drop literal text, colors and locale markers. Avoid guessing across
  // conditional or differently formatted sections.
  const clean = code.replace(/"[^"]*"|[\\_*]./g, '').replace(/;@$/, '');
  if (/[;<>]|\[=?\d/.test(clean)) return 'raw';
  if (/\[(?:h+|m+|s+)\]/i.test(clean)) return 'duration';
  const mask = clean.replace(/\[[^\]]*\]/g, '').toLowerCase();
  const time = /[hs]/.test(mask);
  const date = /[yd]/.test(mask) || (!time && /m/.test(mask));
  if (date) return time ? 'datetime' : 'date';
  return time ? 'time' : 'raw';
}
function parseStyles(xml) {
  const formats = new Map(), styles = [];
  walkXML(xml, 'styleSheet', (tag, parent, attrs) => {
    if (tag === 'numFmt' && parent === 'numFmts') {
      const id = integer(attrs.get('numFmtId')), code = attrs.get('formatCode');
      if (formats.has(id) || !code || code.length > 1024) invalidXML();
      formats.set(id, code);
    }
    if (tag === 'xf' && parent === 'cellXfs') {
      if (styles.length >= 65536) throw Error('单元格样式过多。');
      styles.push(integer(attrs.get('numFmtId') ?? '0'));
    }
  });
  const kinds = new Map();
  return styles.length ? styles.map(id => {
    if (!kinds.has(id)) kinds.set(id, formatKind(id, formats.get(id)));
    return kinds.get(id);
  }) : ['plain'];
}

// No local time zone conversion. Excel's fictitious leap day cannot be mapped
// to a real calendar date without silently changing the submitted value.
function serialDate(num, kind, use1904, address) {
  const invalid = () => { throw Error(address + ' 的日期或时间无效，请核对原表。'); };
  if (num < 0 || num > 2958466) invalid();
  const millis = Math.round(num * 86400000);
  const day = Math.floor(millis / 86400000);
  const clock = new Date(millis % 86400000).toISOString().slice(11,23).replace(/\.000$/, '');
  if (kind === 'duration') return String(Math.floor(millis / 3600000)).padStart(2,'0') + clock.slice(2);
  if (kind === 'time' && day === 0) return clock;
  if (!use1904 && (day === 60 || day === 0)) invalid();
  const epoch = use1904 ? Date.UTC(1904,0,1) : Date.UTC(1899,11,31);
  const date = new Date(epoch + (day - (!use1904 && day > 60 ? 1 : 0)) * 86400000);
  if (date.getUTCFullYear() > 9999) invalid();
  return date.toISOString().slice(0,10) + (kind !== 'date' || millis % 86400000 ? ' ' + clock : '');
}

// Expand scientific notation as decimal text. Never run identifiers through
// Number(). The original precision may already have been lost in Excel.
function decimal(raw, address) {
  const bad = () => { throw Error(address + ' 的数值格式有误，请核对原表。'); };
  if (raw.length > 512 || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d{1,3})?$/i.test(raw)) bad();
  const [mantissa, e = '0'] = raw.replace(/^[+-]/, '').split(/e/i);
  if (Math.abs(Number(e)) > 324 || !Number.isFinite(Number(raw))) bad();
  const [whole, fraction = ''] = mantissa.split('.');
  const digits = whole + fraction;
  const pos = whole.length + Number(e);
  const left = (pos <= 0 ? '0' : digits.padEnd(pos,'0').slice(0,pos)).replace(/^0+(?=\d)/, '');
  const right = ('0'.repeat(Math.max(0,-pos)) + digits.slice(Math.max(0,pos))).replace(/0+$/, '');
  return (raw.startsWith('-') && (left !== '0' || right) ? '-' : '') + left + (right ? '.' + right : '');
}

function cellValue(cell, settings, warn) {
  const {type, address, raw, style, inline} = cell;
  if (type === 'e') throw Error(address + ' 含 Excel 错误值，请修正后重新导入。');
  if (type === 'inlineStr') return inline;
  if (type === 'str') return unescapeText(raw);
  const text = raw.trim();
  if (type === 's') {
    const index = integer(text);
    if (index >= settings.shared.length) throw Error(address + ' 的共享文本索引无效。');
    return settings.shared[index];
  }
  if (!text && type === 'n') return '';
  if (type === 'b') {
    if (text !== '0' && text !== '1') invalidXML();
    return text === '1' ? 'TRUE' : 'FALSE';
  }
  if (type === 'd') {
    // With iso_dates enabled some writers store a time without a date.
    const time = /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?$/;
    if (time.test(text)) return text;
    const iso = /^(\d{4}-\d{2}-\d{2})(?:T(.+))?$/.exec(text);
    if (!iso || (iso[2] && !time.test(iso[2])) || !Number.isFinite(Date.parse(iso[1])) ||
        new Date(iso[1]).toISOString().slice(0,10) !== iso[1]) throw Error(address + ' 的日期无效。');
    return text.replace('T', ' ');
  }
  if (type !== 'n') throw Error(address + ' 的单元格类型不支持，请先转为文本。');
  const value = decimal(text, address), kind = settings.styles[style];
  if (kind === undefined) throw Error(address + ' 引用了不存在的单元格样式。');
  if (['date','datetime','time','duration'].includes(kind)) return serialDate(Number(text), kind, settings.use1904, address);
  if (value.replace(/^-/,'').split('.')[0].length > 15) {
    warn('长数字在 Excel 中可能已丢失精度，请对照原始编号并改用文本格式', address);
  }
  if (typeof kind === 'number' && !value.includes('.')) {
    return (value.startsWith('-') ? '-' : '') + value.replace(/^-/,'').padStart(kind,'0');
  }
  if (kind === 'raw' || typeof kind === 'number') warn('按原始数值读取，未套用百分比、货币或复杂自定义格式', address);
  return value;
}

function columnLabel(n) {
  let result = '';
  for (; n; n = Math.floor((n-1)/26)) result = String.fromCharCode(65 + (n-1)%26) + result;
  return result;
}
function position(address) {
  const match = /^([A-Z]{1,3})([1-9]\d{0,6})$/.exec(address);
  if (!match) invalidXML();
  let column = 0;
  for (const letter of match[1]) column = column * 26 + letter.charCodeAt(0) - 64;
  const line = Number(match[2]);
  if (column > 16384 || line > 1048576) invalidXML();
  return {column, line};
}

function parseSheet(xml, settings) {
  const rows = [], issues = new Map(), runs = textRuns('is');
  const hiddenCols = new Set(), columnStyles = new Map();
  let sheetData = false, itemCount = 0, width = 0, total = 0;
  let line = 0, hidden, rowStyle, cells, column, cell;
  function warn(message, where) {
    if (!issues.has(message)) issues.set(message, {locations:[], count:0});
    const issue = issues.get(message);
    if (++issue.count <= 4 && where) issue.locations.push(where);
  }
  if (settings.hidden) warn('正在读取隐藏工作表');
  if (settings.external) warn('工作簿含有外部链接，已忽略链接目标');
  walkXML(xml, 'worksheet', (tag, parent, attrs, relId, grandparent) => {
    if ((parent === 'sheetData' && tag !== 'row') ||
        (parent === 'row' && !['c','extLst'].includes(tag)) ||
        (parent === 'c' && !['v','is','f','extLst'].includes(tag))) {
      throw Error('工作表数据区含有无法识别的内容，请在副本中粘贴为值后重试。');
    }
    if (tag === 'sheetData') {
      if (sheetData || parent !== 'worksheet') invalidXML();
      sheetData = true;
    }
    if (tag === 'sheetFormatPr' && flag(attrs.get('zeroHeight'))) warn('工作表默认隐藏行，仍会读取有值的行');
    if (tag === 'col' && parent === 'cols') {
      const min = integer(attrs.get('min')), max = integer(attrs.get('max'));
      if (!min || min > max || max > 16384) invalidXML();
      const isHidden = flag(attrs.get('hidden')) || /^0(?:\.0+)?$/.test(attrs.get('width'));
      const style = integer(attrs.get('style') ?? '0');
      for (let i = min; i <= Math.min(100, max); i++) {
        if (isHidden) hiddenCols.add(i);
        if (style) columnStyles.set(i, style);
      }
    }
    if (tag === 'row') {
      if (cells || parent !== 'sheetData') invalidXML();
      const next = attrs.has('r') ? integer(attrs.get('r')) : line + 1;
      if (next <= line || next > 1048576) throw Error('行号重复、乱序或超出工作表范围。');
      line = next;
      column = 0;
      hidden = flag(attrs.get('hidden')) || /^0(?:\.0+)?$/.test(attrs.get('ht'));
      rowStyle = attrs.has('s') ? integer(attrs.get('s')) : undefined;
      cells = [];
    }
    if (tag === 'c') {
      if (!cells || cell || parent !== 'row') invalidXML();
      const address = attrs.get('r') ?? columnLabel(column + 1) + line;
      const ref = position(address);
      if (ref.line !== line || ref.column <= column) throw Error('第 ' + line + ' 行存在重复、错位或乱序的单元格。');
      column = ref.column;
      const style = attrs.has('s') ? integer(attrs.get('s')) : rowStyle ?? columnStyles.get(column) ?? 0;
      cell = {address, style, type:attrs.get('t') ?? 'n', raw:'', inline:'', hasValue:false};
    }
    if (tag === 'f') throw Error((cell?.address ?? '工作表') + ' 含公式。请在副本中复制并粘贴为值后重新导入，避免使用过期的计算结果。');
    if (tag === 'is' || tag === 'v') {
      if (!cell || parent !== 'c' || cell.hasValue || (tag === 'is') !== (cell.type === 'inlineStr')) invalidXML();
      cell.hasValue = true;
    }
    if (tag === 'mergeCell') {
      const range = attrs.get('ref') || '';
      const [start,end,...more] = range.split(':');
      if (more.length || !end) invalidXML();
      position(start);
      position(end);
      warn('含合并单元格，按原单元格读取，不向空白处填充，请核对表头和数据', range);
    }
    if (tag === 'hyperlink' && relId) warn('超链接只读取单元格的值，不访问链接目标');
    if (tag === 'oleObjects' || tag === 'controls') throw Error('不支持包含嵌入对象或控件的工作表。');
    runs.start(tag, parent, grandparent);
  }, (tag,text) => {
    if (tag === 'v') cell.raw += text;
    else if (tag === 't') runs.add(text);
    else if (['sheetData','row','c','is','r'].includes(tag) && text.trim()) invalidXML();
  }, tag => {
    runs.end(tag);
    if (tag === 'is') cell.inline = runs.take();
    if (tag === 'c') {
      const value = cellValue(cell, settings, warn);
      const {address} = cell;
      cell = undefined;
      if (!value.length) return;
      if (value.length > 32767) throw Error(address + ' 超过 32,767 个字符。');
      if (column > 100) throw Error(address + ' 超过前 100 列，请拆分工作表后再导入。');
      if (++itemCount > 250000) throw Error('单表最多读取 25 万个单元格。');
      total += value.length;
      if (total > 2_000_000) throw Error('单表文本总量超过 200 万字符。');
      if (hiddenCols.has(column)) warn('已包含隐藏列中的单元格，请核对是否需要', address);
      while (cells.length < column - 1) cells.push('');
      cells.push(value);
    }
    if (tag === 'row') {
      if (cells.length) {
        if (hidden) warn('已包含隐藏或被筛选掉的行，请核对是否需要', '第 ' + line + ' 行');
        width = Math.max(width, cells.length);
        rows.push({line,cells});
        if (rows.length > 20100) throw Error('工作表有值的行超过 20,100 行，请分批导入。');
        if (rows.length * width > 250000) throw Error('补齐空白列后超过 25 万格，请拆分工作表。');
      }
      cells = null;
    }
  });
  if (!sheetData) throw Error('工作表缺少数据区。');
  for (const row of rows) while (row.cells.length < width) row.cells.push('');
  const warnings = Array.from(issues, ([message, {locations, count}]) =>
    message + (locations.length ? '（' + locations.join('、') + (count > 4 ? ' 等 ' + count + ' 处' : '') + '）' : '') + '。');
  return {rows, warnings};
}

const disallowed = /(?:vbaProject|macroEnabled|macroSheet|activeX|oleObject|embeddings|externalLink|connections\.xml|queryTables)/i;
const disallowedMessage = '检测到宏、嵌入对象或外部数据连接。请另存一份仅含值的 .xlsx。';

function resolvePart(base, target) {
  if (!target || /[\\?#:%\0]/.test(target)) throw Error('工作簿部件路径无效。');
  const result = target.startsWith('/') ? [] : base.split('/').slice(0,-1);
  for (const item of target.replace(/^\//,'').split('/')) {
    if (item === '.') continue;
    if (item === '..') {
      if (!result.pop()) throw Error('工作簿部件路径超出范围。');
    } else if (item) result.push(item);
    else invalidXML();
  }
  return result.join('/');
}

function relationships(xml, base, warn) {
  const entries = new Map(), byType = new Map();
  walkXML(xml, 'Relationships', (tag, parent, attrs) => {
    if (tag !== 'Relationship') return;
    const id = attrs.get('Id'), type = attrs.get('Type') ?? '', target = attrs.get('Target');
    if (parent !== 'Relationships' || !id || entries.has(id)) invalidXML();
    if (disallowed.test(type)) throw Error(disallowedMessage);
    entries.set(id, null);
    if (attrs.get('TargetMode') === 'External') {
      warn();
      return;
    }
    const cut = type.lastIndexOf('/'), kind = type.slice(cut+1);
    if (!relationshipNS.has(type.slice(0,cut)) ||
        !['worksheet','sharedStrings','styles','officeDocument','chartsheet'].includes(kind)) return;
    const path = resolvePart(base, target);
    entries.set(id, {kind,path});
    if (kind !== 'worksheet' && kind !== 'chartsheet') {
      if (byType.has(kind)) throw Error('工作簿存在重复的部件引用。');
      byType.set(kind,path);
    }
  });
  return {entries, byType};
}

async function open(file) {
  if (!file || typeof file.slice !== 'function' || !Number.isSafeInteger(file.size)) throw Error('请选择一个 .xlsx 文件。');
  if (file.name && /\.(?:xls|xlsm|xlsb)$/i.test(file.name)) throw Error('请先在电子表格软件中另存为不含宏的 .xlsx 文件。');
  const entries = await readZipDirectory(file);
  let bytes = 0, external = false;
  const parts = new Map(), names = new Set();
  for (const e of entries) {
    bytes += e.size;
    if (bytes > 128 * 1024 ** 2) throw Error('工作簿解压总量超过 128 MiB，请精简文件。');
    if (e.encrypted) throw Error('暂不支持加密工作簿。');
    if (disallowed.test(e.path)) throw Error(disallowedMessage);
    const name = e.path.toLowerCase();
    if (names.has(name) || /[\\:]|(?:^|\/)\.{1,2}(?:\/|$)|^\/|\/\//.test(e.path)) throw Error('工作簿部件路径重复或无效。');
    names.add(name);
    if (!e.dir) parts.set(e.path,e);
  }
  const read = (path, limit = 4) => {
    if (!parts.has(path)) throw Error('工作簿部件缺失，请确认文件是完整且未加密的 .xlsx。');
    return readPart(file, parts.get(path), limit);
  };
  const markExternal = () => { external = true; };
  const root = relationships(await read('_rels/.rels'), '', markExternal);
  const main = root.byType.get('officeDocument');
  if (!main) throw Error('文件缺少 Excel 工作簿。');
  // OPC media type lookup prefers a part's Override to the extension Default.
  const extension = main.split('.').at(-1).toLowerCase();
  let fallback, override;
  walkXML(await read('[Content_Types].xml'), 'Types', (tag, parent, attrs) => {
    const type = attrs.get('ContentType') ?? '';
    if (disallowed.test(type)) throw Error(disallowedMessage);
    if (tag === 'Default' && attrs.get('Extension')?.toLowerCase() === extension) {
      if (fallback !== undefined) invalidXML();
      fallback = type;
    }
    if (tag === 'Override' && attrs.get('PartName') === '/' + main) {
      if (override !== undefined) invalidXML();
      override = type;
    }
  });
  if ((override ?? fallback) !== 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml') {
    throw Error('无法确认 .xlsx 工作簿类型，请检查文件。');
  }
  const split = main.lastIndexOf('/') + 1;
  const relPath = main.slice(0,split) + '_rels/' + main.slice(split) + '.rels';
  const rels = relationships(await read(relPath), main, markExternal);
  const sheets = [], paths = new Set(), labels = new Set();
  let use1904 = false, hasProperties = false;
  walkXML(await read(main), 'workbook', (tag, parent, attrs, id) => {
    if (tag === 'workbookPr') {
      if (hasProperties || parent !== 'workbook') invalidXML();
      use1904 = flag(attrs.get('date1904'));
      hasProperties = true;
    }
    if (parent === 'sheets' && tag !== 'sheet') invalidXML();
    if (tag === 'externalReferences' || tag === 'externalReference') throw Error(disallowedMessage);
    if (tag !== 'sheet') return;
    const name = unescapeText(attrs.get('name') ?? ''), state = attrs.get('state') ?? 'visible';
    const link = rels.entries.get(id);
    if (parent !== 'sheets' || !name || name.length > 255 || !['hidden','veryHidden','visible'].includes(state) ||
        !link || !['worksheet','chartsheet'].includes(link.kind) || !parts.has(link.path)) {
      throw Error('工作表名称、状态或引用有误。');
    }
    if (labels.has(name.toLowerCase()) || paths.has(link.path)) throw Error('工作表重名或引用重复。');
    labels.add(name.toLowerCase());
    paths.add(link.path);
    sheets.push({name, hidden:state !== 'visible', ...link});
  });
  if (!sheets.length) throw Error('工作簿中没有工作表。');
  const strings = rels.byType.get('sharedStrings'), formats = rels.byType.get('styles');
  const shared = strings ? parseShared(await read(strings,24)) : [];
  const styles = formats ? parseStyles(await read(formats)) : ['plain'];
  return {
    sheets: sheets.map(({name,hidden}) => ({name,hidden})),
    async read(index) {
      if (!Number.isInteger(index) || !sheets[index]) throw Error('请选择要读取的工作表。');
      const {kind,path,hidden} = sheets[index];
      if (kind !== 'worksheet') throw Error('这是图表页，请选择包含数据的工作表。');
      return parseSheet(await read(path,24), {shared, styles, use1904, external, hidden});
    }
  };
}

return {open};
})();
if (typeof module !== 'undefined') module.exports = ExcelReader;
