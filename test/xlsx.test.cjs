'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const {deflateRawSync, crc32} = require('node:zlib');
const {workbook} = require('../src/workbook.js');
const {open} = require('../src/xlsx.js');

// Generate small compressed workbooks entirely in memory. No fixtures
// containing personal details, third-party library or network access needed.
function archive(files, tweak = () => {}) {
  const local = [], index = [];
  let offset = 0;
  for (const [path, value] of files) {
    const name = Buffer.from(path), data = Buffer.from(value), packed = deflateRawSync(data);
    const info = {size:data.length, crc:crc32(data)};
    tweak(path, info);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20,4);
    header.writeUInt16LE(8,8);
    header.writeUInt32LE(info.crc,14);
    header.writeUInt32LE(packed.length,18);
    header.writeUInt32LE(info.size,22);
    header.writeUInt16LE(name.length,26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(20,4);
    header.copy(central,6,4);
    central.writeUInt32LE(offset,42);
    local.push(header,name,packed);
    index.push(central,name);
    offset += header.length + name.length + packed.length;
  }
  const dir = Buffer.concat(index), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(files.length,8);
  end.writeUInt16LE(files.length,10);
  end.writeUInt32LE(dir.length,12);
  end.writeUInt32LE(offset,16);
  return new Blob([...local,dir,end]);
}

const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pkg = 'http://schemas.openxmlformats.org/package/2006';
const types = '<Types xmlns="' + pkg + '/content-types"><Override PartName="/xl/workbook.xml" ' +
  'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>';
const wrap = content => '<Relationships xmlns="' + pkg + '/relationships">' + content + '</Relationships>';
const link = (id, kind, dest) => '<Relationship Id="' + id + '" Type="' + rel + '/' + kind + '" Target="' + dest + '"/>';
function book(body, options = {}) {
  const {before = '', after = '', props = '', shared = '', styles = '', second, extra = [], tweak} = options;
  const sheet = content => '<worksheet xmlns="' + ns + '" xmlns:r="' + rel + '">' + before +
    '<sheetData>' + content + '</sheetData>' + after + '</worksheet>';
  const files = [
    ['[Content_Types].xml',options.types ?? types],
    ['_rels/.rels',wrap(link('main','officeDocument','xl/workbook.xml'))],
    ['xl/workbook.xml','<workbook xmlns="' + ns + '" xmlns:id="' + rel + '">' + props +
      '<sheets><sheet id:id="A" name="明细" sheetId="1"/>' +
      (second ? '<sheet id:id="B" name="备用" sheetId="2" state="veryHidden"/>' : '') + '</sheets></workbook>'],
    ['xl/_rels/workbook.xml.rels',wrap(link('A','worksheet','/xl/tables/data.xml') +
      (second ? link('B','worksheet','tables/second.xml') : '') +
      (shared ? link('strings','sharedStrings','strings.xml') : '') +
      (styles ? link('style','styles','fmt.xml') : ''))],
    ['xl/tables/data.xml',sheet(body)],
    ...extra
  ];
  if (shared) files.push(['xl/strings.xml','<sst xmlns="' + ns + '">' + shared + '</sst>']);
  if (styles) files.push(['xl/fmt.xml','<styleSheet xmlns="' + ns + '">' + styles + '</styleSheet>']);
  if (second) files.push(['xl/tables/second.xml',sheet(second)]);
  return archive(files,tweak);
}
const read = async (...args) => (await open(book(...args))).read(0);
const row = contents => '<row>' + contents + '</row>';
const number = (value, style = 0) => '<c s="' + style + '"><v>' + value + '</v></c>';

test('supports extension defaults and gives explicit OPC media types precedence', async () => {
  const fallback = types.replace('Override PartName="/xl/workbook.xml"', 'Default Extension="xml"');
  const valid = types.replace('</Types>','<Default Extension="xml" ContentType="application/xml"/></Types>');
  const wrong = fallback.replace('</Types>','<Override PartName="/xl/workbook.xml" ContentType="application/xml"/></Types>');
  for (const manifest of [fallback, valid]) {
    const {rows} = await read(row(number(7)), {types:manifest});
    assert.deepEqual(rows[0].cells,['7']);
  }
  await assert.rejects(read(row(number(7)), {types:wrong}), /工作簿类型/);
});

test('reads local writer output, CR/LF, literal escapes and formula-like text intact', async () => {
  const values = [['编号','名称','备注'],['0001','=SUM(1,2)','🌸\r\n_x0041_ & < >'],['前',' 后 ','末']];
  const result = await open(new Blob([workbook(values)]));
  assert.deepEqual(result.sheets,[{name:'数据',hidden:false}]);
  assert.deepEqual(await result.read(0),{rows:values.map((cells,i)=>({line:i+1,cells})),warnings:[]});
  await assert.rejects(result.read(-1),/请选择/);
});

test('relationship paths, hidden sheets, sparse physical cells, rich and phonetic runs', async () => {
  const result = await open(book('<row r="2"><c r="C2" t="s"><v>0</v></c></row><row r="5"/>' +
    '<row r="12"><c r="B12" t="inlineStr"><is><t> 0001&#13; </t></is></c></row>', {
    shared:'<si><r><t>中</t></r><r><t>文&amp;_x0041_</t></r><rPh sb="0" eb="2"><t>忽略注音</t></rPh></si>',
    second:row('<c t="b"><v>1</v></c><c t="str"><v>_x005F_x0041_</v></c>')
  }));
  assert.deepEqual(result.sheets,[{name:'明细',hidden:false},{name:'备用',hidden:true}]);
  assert.deepEqual((await result.read(0)).rows,[
    {line:2,cells:['','','中文&A']},{line:12,cells:['',' 0001\r ','']}
  ]);
  const other = await result.read(1);
  assert.deepEqual(other.rows,[{line:1,cells:['TRUE','_x0041_']}]);
  assert.match(other.warnings.join(''),/隐藏工作表/);
});

const styles = '<numFmts><numFmt numFmtId="165" formatCode="000000"/>' +
  '<numFmt numFmtId="166" formatCode="yyyy&quot;年&quot;mm&quot;月&quot;dd&quot;日&quot;"/></numFmts>' +
  '<cellXfs>' + [0,14,20,22,46,165,166,9].map(id=>'<xf numFmtId="'+id+'"/>').join('') + '</cellXfs>';
test('1900 epoch and fictitious leap day, 1904 epoch, clock, duration, custom dates and ISO dates', async () => {
  const {rows} = await read(row(number(1,1)+number(59,1)+number(61,6)+number(61.5,3)+number(0.5,2)+
    number(1.5,4)+'<c t="d"><v>2024-02-29T01:02:03</v></c>'), {styles});
  assert.deepEqual(rows[0].cells,['1900-01-01','1900-02-28','1900-03-01','1900-03-01 12:00:00',
    '12:00:00','36:00:00','2024-02-29 01:02:03']);
  const result = await read(row(number(0,1)+number(59,1)), {styles,props:'<workbookPr date1904="true"/>'});
  assert.deepEqual(result.rows[0].cells,['1904-01-01','1904-02-29']);
  await assert.rejects(read(row(number(60,1)),{styles}),/A1.*日期/);
  assert.deepEqual((await read(row('<c t="d"><v>09:07:04.025</v></c>'))).rows[0].cells,['09:07:04.025']);
  await assert.rejects(read(row('<c t="d"><v>25:00:00</v></c>')),/日期无效/);
  await assert.rejects(read(row('<c t="d"><v>2023-02-29</v></c>')),/日期无效/);
});
test('identifiers keep decimal digits, zero padding and exponents. Potential precision loss is visible', async () => {
  const result = await read(row(number('123',5)+number('9.007199254740993E+15')+number('1.20E-4')+
    number('0.75',7)+number('-1.0')), {styles});
  assert.deepEqual(result.rows[0].cells,['000123','9007199254740993','0.00012','0.75','-1']);
  assert.match(result.warnings.join(''),/精度.*B1/);
  assert.match(result.warnings.join(''),/百分比.*D1/);
});

test('includes filtered or hidden values and never synthesizes merged-cell data or follows links', async () => {
  const {rows,warnings} = await read('<row r="9" hidden="1"><c r="B9"><v>10</v></c></row>' +
    '<row r="14"><c r="C14"><v>20</v></c></row>', {
    before:'<cols><col min="2" max="2" hidden="true"/></cols>',
    after:'<mergeCells><mergeCell ref="B9:C9"/></mergeCells><hyperlinks><hyperlink ref="B9" r:id="x"/></hyperlinks>'
  });
  assert.deepEqual(rows,[{line:9,cells:['','10','']},{line:14,cells:['','','20']}]);
  for (const re of [/隐藏列.*B9/, /隐藏.*第 9 行/, /合并.*B9:C9/, /链接/]) assert.match(warnings.join(''),re);
});

test('preserves consistent multi-section ID masks in re-saved Office files without guessing ambiguous masks', async () => {
  // WPS inserts a backslash before the minus sign. Excel can also export
  // literal escaped dashes in a custom date mask.
  const masks = ['000000;[Red]\\-000000;000000;@','000000;-000000;000000;@',
    'yyyy\\-mm\\-dd','000000;-000;0;@','[>100]000000;000000','0.0%'];
  const styles = '<numFmts>' + masks.map((code,i) =>
    '<numFmt numFmtId="'+(176+i)+'" formatCode="'+code.replace('>','&gt;')+'"/>').join('') +
    '</numFmts><cellXfs>' + masks.map((_,i)=>'<xf numFmtId="'+(176+i)+'"/>').join('') + '</cellXfs>';
  const result = await read(row(number(20)+number(-18,1)+number(0)+number(61,2)+
    number(7,3)+number(8,4)+number(0.25,5)+number('1.5',1)), {styles});
  assert.deepEqual(result.rows[0].cells,['000020','-000018','000000','1900-03-01','7','8','0.25','1.5']);
  assert.equal(result.warnings.length,1);
  assert.match(result.warnings[0],/E1、F1、G1、H1/);
});
test('cached formulas, errors and shared-string corruption never become accepted data', async () => {
  const result = await open(book(row(number(1)), {second:'<row r="4"><c r="C4"><f>1+2</f><v>3</v></c></row>'}));
  assert.deepEqual((await result.read(0)).rows[0].cells,['1']);
  await assert.rejects(result.read(1), /C4.*公式/);
  await assert.rejects(read(row('<c t="e"><v>#N/A</v></c>')),/A1.*错误值/);
  await assert.rejects(read(row('<c t="s"><v>25</v></c>')),/索引/);
  await assert.rejects(read(row(number(1,9))),/样式/);
  await assert.rejects(read(row(number('1+2'))),/数值格式/);
});
test('rejects misplaced cells, repeated coordinates, malformed XML and DTDs', async () => {
  await assert.rejects(read(row('<c r="A2"/>')),/错位/);
  await assert.rejects(read(row('<c r="A1"/><c r="A1"/>')),/重复/);
  await assert.rejects(read('<row r="2"/><row r="1"/>'),/乱序/);
  await assert.rejects(read('<row><c></row>'),/XML/);
  await assert.rejects(read('<!DOCTYPE data>'),/DTD/);
  await assert.rejects(read(row('<c t="inlineStr"><is><t>&entity;</t></is></c>')),/XML/);
  await assert.rejects(read('<row xmlns="urn:unknown"/>'),/无法识别/);
  await assert.rejects(read(row('<c t="inlineStr"><is><other>bad</other></is></c>')),/无法识别/);
  await assert.rejects(read(row('<c t="s"><v>0</v></c>'), {shared:'<si>bad</si>'}),/XML/);
});
test('rejects unexpected packaging, macros, external data, embedded objects and damaged ZIP entries', async () => {
  await assert.rejects(open(new Blob(['bad'])),/过短/);
  await assert.rejects(open(new File(['bad'],'old.xls')),/另存/);
  for (const path of ['xl/vbaProject.bin','xl/externalLinks/externalLink1.xml','xl/embeddings/other.bin']) {
    await assert.rejects(open(book('',{extra:[[path,'placeholder']]})),/宏.*外部/);
  }
  for (const path of ['xl/../x.xml','XL/WORKBOOK.XML']) {
    await assert.rejects(open(book('',{extra:[[path,'']]})),/路径/);
  }
  const tweak = (path, info) => { if (path === 'xl/tables/data.xml') info.crc = (info.crc + 1) >>> 0; };
  await assert.rejects(read('',{tweak}),/不完整/);
  await assert.rejects(read('',{tweak:(path, info)=>{info.size=1;}}),/长度异常/);
  await assert.rejects(read('',{tweak:(path, info)=>{info.size=100*1024**2;}}),/128 MiB/);
});
test('limits actual data and padded area regardless of misleading worksheet dimensions', async () => {
  const before = '<dimension ref="A1:XFD1048576"/>';
  assert.deepEqual((await read(row(number(4)),{before})).rows,[{line:1,cells:['4']}]);
  await assert.rejects(read(row('<c r="CW1"><v>7</v></c>')),/100 列/);
  await assert.rejects(read(row(number(2)).repeat(20101)),/20,100/);
  await assert.rejects(read(row('<c r="CV1"><v>7</v></c>')+row(number(2)).repeat(2500)),/25 万/);
  await assert.rejects(read(row('<c t="s"><v>0</v></c>').repeat(62),{
    shared:'<si><t>'+'a'.repeat(32767)+'</t></si>'
  }),/200 万/);
});
