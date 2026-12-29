'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const I = require('../src/core.js');
const T = require('../src/template-editor.js');
const {workbook} = require('../src/workbook.js');
const ExcelReader = require('../src/xlsx.js');

function add(batch, source, text) {
  const table = I.read(text);
  return I.submit(batch, source, table, I.guess(table, batch.template));
}

test('presets are independent, usable rules, including optional columns and compound keys', () => {
  const presets = T.presets();
  assert.deepEqual(presets.map(t => t.name), ['物资领用', '活动报名', '库存报送']);
  for (const t of presets) {
    assert.deepEqual(T.compile(T.draft(t)), t);
    assert.deepEqual(T.decode('\uFEFF' + T.encode(t)), t);
  }
  presets[0].fields[0].aliases.push('本地测试别名');
  assert.deepEqual(T.presets()[0], I.template());

  let event = I.batch('合成活动', ['甲', '乙'], presets[1]);
  event = add(event, 0, '参与方式,报名号,参加人\n线上,001,示例一');
  event = add(event, 1, '参与方式,报名号,参加人\n现场,001,示例二');
  assert.equal(I.review(event.sources, event.template).bad, 2);
  event = add(event, 1, '参与方式,报名号,参加人\n现场,002,示例二');
  assert.equal(I.review(event.sources, event.template).ready, true);
  const rules = T.encode(event.template);
  for (const value of ['示例一','示例二','合成活动','001','甲','乙']) assert.equal(rules.includes(value), false);

  const header = '库位,SKU,品名,库存量,日期\n';
  const row = 'A,0001,合成品,2.5,2028-02-29';
  let stock = I.batch('合成盘点', ['甲', '乙'], presets[2]);
  stock = add(stock, 0, header + row + '\nB,0001,合成品,3,2028-02-29');
  stock = add(stock, 1, header + row);
  assert.equal(I.review(stock.sources, stock.template).ready, true);
  stock = add(stock, 1, header + row + '\n' + row);
  assert.equal(I.review(stock.sources, stock.template).bad, 2);
});

test('pasted headings accept TSV, quoted CSV and trailing newline but no data rows', () => {
  for (const text of ['\uFEFF名称\t规格,单位\r\n', '名称,"规格,单位"']) {
    const t = T.fromHeader(text);
    assert.deepEqual(t.fields.map(f => f.name), ['名称', '规格,单位']);
    assert.ok(t.fields.every(f => f.type === 'text' && f.required));
    assert.deepEqual(t.keys, []);
    assert.equal(t.scope, 'none');
  }
  assert.throws(() => T.fromHeader('姓名,编号\n虚构,009'), /真实信息/);
  for (const text of ['\t字段', '', '名称,名称', 'A,ａ', '"未闭合']) assert.throws(() => T.fromHeader(text));
  const limit = Array.from({length:30}, (_, i) => '列' + i).join('\t');
  assert.equal(T.fromHeader(limit).fields.length, 30);
  assert.throws(() => T.fromHeader(limit + '\t多余'));
});

test('editing and reordering follow the original key columns, keeping drafts out of saved rules', () => {
  const m = T.draft(T.presets()[2]);
  m.fields.reverse();
  const t = T.compile(m);
  assert.deepEqual(t.keys, [4, 3]);
  assert.deepEqual(t.keys.map(i => t.fields[i].name), ['仓位', '物料编码']);
  m.scope = 'none';
  assert.deepEqual(T.compile(m).keys, []);
  m.fields[1].type = 'enum';
  m.fields[1].options = '小,件\r\n大件\n';
  const choice = T.compile(m).fields[1];
  assert.deepEqual(choice.options, ['小,件', '大件']);
  assert.equal('min' in choice, false);
  assert.equal('keyOrder' in choice, false);
  m.fields[1].type = 'decimal';
  const number = T.compile(m).fields[1];
  assert.equal(number.min, 0);
  assert.equal('options' in number, false);
  for (const invalid of ['0x12','12元','1e500','1.3.5','NaN','1e-500','0.10000000000000001']) {
    m.fields[1].min = invalid;
    assert.throws(() => T.compile(m));
  }
  m.fields[1].min = '0.00000001000';
  assert.equal(T.compile(m).fields[1].min, 1e-8);
  m.fields[1].min = '-1.5';
  assert.equal(T.compile(m).fields[1].min, -1.5);
  m.fields[1].max = '-2';
  assert.throws(() => T.compile(m));
});

test('import rejects malformed, unsupported and mixed progress/template files', () => {
  const valid = JSON.parse(T.encode(T.presets()[0]));
  assert.deepEqual(Object.keys(valid), ['format','version','template']);
  for (const invalid of [
    {}, null, {...valid,format:'shouqi-progress'}, {...valid,version:2}, {...valid,sources:[]},
    {...valid,template:{...valid.template,history:[]}},
    {...valid,template:{...valid.template,fields:[{...valid.template.fields[0],rows:['私有记录']}]}},
    {...valid,template:{...valid.template,keys:[0,0]}}
  ]) assert.throws(() => T.decode(JSON.stringify(invalid)));
  assert.throws(() => T.decode('{'));
  assert.throws(() => T.encode(I.demo()));
});

async function blankWorkbook(template) {
  const header = template.fields.map(f => f.name);
  const bytes = workbook([header], template);
  const book = await ExcelReader.open(new Blob([bytes]));
  assert.deepEqual(book.sheets, [{name:'数据', hidden:false}]);
  const sheet = await book.read(0);
  assert.deepEqual(sheet.rows, [{line:1, cells:header}]);
  assert.deepEqual(sheet.warnings, []);
  // workbook() stores worksheet XML in ZIP without compression.
  const xml = Buffer.from(bytes).toString('utf8').match(/<worksheet\b.*?<\/worksheet>/s)[0];
  assert.doesNotMatch(xml, /<f\b|<hyperlink\b|<externalReference\b/);
  return xml;
}

test('blank workbooks use text column styles, bounded prompts and short literal dropdowns', async () => {
  const [materials, event, stock] = T.presets();
  const materialXML = await blankWorkbook(materials);
  assert.match(materialXML, /<col min="1"[^>]*style="1"/);
  assert.match(materialXML, /<col min="2"[^>]*style="1"/);
  assert.doesNotMatch(materialXML, /<col min="3"[^>]*style="1"/);
  assert.match(materialXML, /<dataValidations count="3">/);
  assert.match(materialXML, /必填 · 整数。[^"]*不小于 1。[^"]*不大于 99999。/);
  assert.match(materialXML, /sqref="A2:A20001"/);
  assert.match(materialXML, /sqref="C2:C20001"/);
  assert.doesNotMatch(materialXML, /<formula1>/);
  const eventXML = await blankWorkbook(event);
  assert.match(eventXML, /type="list" showDropDown="0"/);
  assert.match(eventXML, /<formula1>"现场,线上"<\/formula1>/);
  assert.match(eventXML, /allowBlank="1" promptTitle="备注" prompt="选填 · 文本/);
  const stockXML = await blankWorkbook(stock);
  assert.match(stockXML, /YYYY-MM-DD/);
  assert.match(stockXML, /不小于 0。/);
  assert.doesNotMatch(stockXML, /不大于/);
});

test('prompt content remains attribute text; unsupported options never become formulas or links', async () => {
  const t = T.presets()[1];
  t.fields[0].name = '编号" & <序号> \'_x0041_';
  t.fields[1].name = '标'.repeat(31) + '🌱' + '识';
  t.fields[3].name = '=1+2';
  for (const options of [
    ['=2+2','示例'], ['+3','-1','@值'], ['a,b','现场'], ['_x0022_'], ['甲条目","乙条目'],
    ['"><f>1</f>','<formula1>2</formula1>'], ['https://example.invalid/'],
    ['长'.repeat(31)], Array.from({length:20}, (_,i) => '较长的单选列表内容' + i)
  ]) {
    t.fields[2].options = options;
    const xml = await blankWorkbook(t);
    assert.match(xml, /promptTitle="编号&quot; &amp; &lt;序号&gt; &apos;_x005F_x0041_"/);
    assert.match(xml, /promptTitle="标{31}…"/);
    assert.match(xml, /prompt="必填 · 单选。/);
    assert.doesNotMatch(xml, /<formula1>|type="list"/);
  }
  t.fields[2].options = ['A组','B2','常规'];
  assert.match(await blankWorkbook(t), /<formula1>"A组,B2,常规"<\/formula1>/);
});

test('ordinary exports stay independent of the blank template path', () => {
  const t = T.presets()[1];
  const header = t.fields.map(f => f.name);
  const filled = [header, ['0001','虚构示例','线上','']];
  assert.deepEqual(workbook(filled,t), workbook(filled));
  assert.doesNotMatch(Buffer.from(workbook([header])).toString('utf8'), /<dataValidations/);
  assert.throws(() => workbook([header.slice().reverse()],t), /顺序/);
  assert.throws(() => workbook([header], {...t,fields:[{...t.fields[0],type:'invalid'}]}));
});
