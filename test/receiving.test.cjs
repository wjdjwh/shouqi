'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const I = require('../src/core.js');
const R = require('../src/receiving.js');
const row = (line, ...cells) => ({line, cells});

test('choose the source row with most matching aliases, preserving gaps and source columns', () => {
  const rows = [
    row(1, '模拟领用表', '', '', '', ''),
    row(2, '编号', '', '', '', ''),
    row(5, '物资', '  ＩＤ  ', '', '无需汇总', '件数'),
    row(7, '样品', '001', '', '额外内容', '2')
  ];
  assert.equal(R.suggest(rows, I.template()), 5);
  const table = R.excel(rows, 5, false);
  assert.equal(table.above, 2);
  assert.equal(table.headerLine, 5);
  assert.deepEqual(table.blank, [2]);
  const guessed = I.guess(table);
  assert.deepEqual(guessed, [1,0,4]);
  const batch = I.submit(I.batch('测试', ['甲']), 0, table, guessed);
  assert.deepEqual(batch.sources[0].columns, [2,1,5]);
  assert.deepEqual(batch.sources[0].rows, [row(7, '001', '样品', '2')]);
  assert.equal(JSON.stringify(batch).includes('额外内容'), false);
  assert.equal(JSON.stringify(batch).includes('无需汇总'), false);
  assert.throws(() => R.suggest([], I.template()), /没有/);
  assert.equal(R.suggest([row(4, '未知列'), row(6, '未知值')], I.template()), 4);
});

test('two-level headings inherit a merged group, keep standalone columns and support manual mapping', () => {
  const rows = [
    row(3, '单号', '申领', '', '说明', ''),
    row(4, '', '品名', '件数', '说明', ''),
    row(9, '004', '样品', '3', '示例', '')
  ];
  const table = R.excel(rows, 3, true);
  assert.deepEqual(table.headers, ['单号','申领 / 品名','申领 / 件数','说明','〔空列 E〕']);
  assert.equal(table.headerLine, 4);
  assert.deepEqual(table.blank, [4]);
  assert.deepEqual(I.guess(table), [0,-1,-1]);
  const b = I.submit(I.batch('测试', ['甲']), 0, table, [0,1,2]);
  assert.equal(b.sources[0].rows[0].line, 9);
  assert.ok(I.review(b.sources).ready);
  const template = I.template();
  template.fields[1].aliases.push('申领 / 品名');
  template.fields[2].aliases.push('申领 / 件数');
  assert.deepEqual(I.guess(table, template), [0,1,2]);
  assert.throws(() => R.excel(rows, 4, true), /连续/);
  assert.throws(() => R.excel(rows, 9, false), /数据/);
  assert.throws(() => R.excel(rows, 1, false), /表头/);
});

test('columns with missing or ambiguous headings cannot be silently used', () => {
  assert.deepEqual([0,25,26,51,52,99].map(R.column), ['A','Z','AA','AZ','BA','CV']);
  const blank = Array(27).fill('');
  assert.throws(() => R.excel([row(3,...blank), row(5,...blank.slice(1),'有值')], 3, false), /AA 列/);
  const table = R.excel([row(2, '编号','单号','物资','数量'), row(5,'001','002','示例','3')], 2, false);
  assert.deepEqual(I.guess(table), [-1,2,3]);
  assert.throws(() => I.submit(I.batch('测试', ['甲']), 0, table, I.guess(table)), /必填/);
});

test('filenames match only a unique complete department name and encoding errors are explicit', () => {
  const sources = [{name:'A组'}, {name:'A组二队'}, {name:'B.1'}];
  assert.equal(R.match(' ａ组 .XLSX', sources), 0);
  assert.equal(R.match('A组二队.csv', sources), 1);
  assert.equal(R.match('B.1.tsv', sources), 2);
  assert.equal(R.match('A组_修订.xlsx', sources), -1);
  assert.equal(R.match('A组.xlsx', [...sources, {name:'ａ组'}]), -1);
  assert.equal(R.decode(new TextEncoder().encode('\uFEFF数量'), 'utf-8'), '数量');
  const chinese = Uint8Array.of(0xd6,0xd0,0xce,0xc4);
  assert.equal(R.decode(chinese, 'gb18030'), '中文');
  assert.throws(() => R.decode(chinese, 'utf-8'), /解码/);
  assert.throws(() => R.decode(chinese, 'unsupported'), /编码/);
});

test('revision comparison ignores sorting but counts duplicates and distinguishes field boundaries', () => {
  const rows = [row(2,'ab','c'), row(3,'001','样例'), row(4,'001','样例')];
  assert.deepEqual(R.compare(rows, rows.slice().reverse()), {same:3, old:0, fresh:0});
  assert.deepEqual(R.compare(rows, [row(2,'001','样例'), row(3,'a','bc')]), {same:1, old:2, fresh:1});
  assert.deepEqual(R.compare([], rows), {same:0, old:0, fresh:3});
});

test('impact detects changed peer lines or reasons even with unchanged error totals', () => {
  function add(batch, index, rows, late = false) {
    const table = I.read('编号,物资,数量\n' + rows);
    return I.submit(batch, index, table, I.guess(table), late);
  }
  const base = add(I.batch('合成收表', ['甲','乙','丙']), 0, '001,示例一,1\n002,示例二,3');
  const first = add(base, 1, '001,示例三,2');
  const second = add(first, 1, '002,示例三,2', true);
  const third = add(second, 1, '002,示例三,4');
  const review = b => I.review(b.sources);
  const changes = (a,b) => R.impact(review(a),review(b),1);
  assert.deepEqual(changes(base, first).map(x => x.j), [0]);
  const impact = changes(first, second);
  assert.equal(impact.length, 1);
  assert.equal(impact[0].from.errors[0].line, 2);
  assert.equal(impact[0].to.errors[0].line, 3);
  assert.deepEqual(changes(second, third), []);

  const invalid = add(I.batch('合成收表', ['甲','乙']), 0, '002,样例,0');
  assert.equal(changes(invalid, add(invalid, 1, '002,示例,1')).length, 1);
  assert.deepEqual(R.checklist(second, review(second)).slice(1), [
    ['合成收表','甲','待改','1','2','1',''],
    ['合成收表','乙','待改','2','1','1','是'],
    ['合成收表','丙','未交','0','0','0','']
  ]);
});
