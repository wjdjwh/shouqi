'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const Intake = require('../src/core.js');
const Templates = require('../src/template-editor.js');
const Progress = require('../src/storage.js');

function submit(b, i, text, late = false) {
  const table = Intake.read(text);
  return Intake.submit(b, i, table, Intake.guess(table, b.template), late, {sheet:'活动报名汇总'});
}
function fixture() {
  const header = '\n参与方式,报名号,参加人,无需汇总的列\n';
  let b = Intake.batch('合成演练', ['甲组','乙组','丙组'], Templates.presets()[1]);
  b = submit(b, 0, header + '线上,0008,示例一,略去内容\n现场,0002,示例二,略去内容');
  b = submit(b, 1, header + '现场,0008,示例三,略去内容');
  return submit(b, 1, header + '现场,0009,示例三,略去内容', true);
}

test('plain backup retains mapped fields, original coordinates, revisions and selection only', async () => {
  const b = fixture();
  const bytes = await Progress.save({...b, reveal:true, ready:true}, 2);
  assert.equal(Progress.encrypted(bytes), false);
  const text = new TextDecoder().decode(bytes);
  assert.ok(text.includes('0008'));
  for (const value of ['略去内容','无需汇总的列','"reveal"','"ready"','"errors"']) {
    assert.equal(text.includes(value), false);
  }
  const {batch, current, savedAt, review} = await Progress.open(bytes);
  assert.deepEqual(batch, b);
  assert.equal(current, 2);
  assert.equal(new Date(savedAt).toISOString(), savedAt);
  assert.deepEqual(review, Intake.review(b.sources, b.template));
  assert.deepEqual(review.parts.map(p => p.state), ['pass','pass','missing']);
  assert.equal(batch.sources[1].headerLine, 2);
  assert.equal(batch.sources[1].rows[0].line, 3);
  assert.deepEqual(batch.sources[1].columns, [2,3,1,0]);
  const earlier = Intake.undo(batch, 1);
  assert.deepEqual(Intake.review(earlier.sources, earlier.template).parts.map(p => p.state), ['fix','fix','missing']);
  const next = submit(batch, 2, '报名编号,姓名,参加方式\n0010,示例四,线上');
  assert.ok(Intake.review(next.sources, next.template).ready);
  assert.equal(Intake.sheet(next, true)[1][6], '0008');
  assert.throws(() => submit(batch, 1, '报名编号,姓名,参加方式\n0008,示例三,现场'), /回退/);
});

test('locked backups need the exact passphrase and reject damaged contents', async () => {
  const passphrase = ' 仅供本地自动化测试的虚构口令42 ';
  const b = fixture();
  const bytes = await Progress.save(b, 1, passphrase);
  assert.equal(Progress.encrypted(bytes), true);
  assert.throws(() => Progress.encrypted(bytes.slice(0, 45)), /不完整/);
  for (const value of ['示例三', '合成演练', passphrase]) {
    assert.equal(new TextDecoder().decode(bytes).includes(value), false);
  }
  await assert.rejects(Progress.open(bytes), /口令/);
  await assert.rejects(Progress.open(bytes, passphrase.trim()), /口令/);
  const broken = bytes.slice();
  broken[broken.length - 1] ^= 1;
  await assert.rejects(Progress.open(broken, passphrase), /损坏/);
  const result = await Progress.open(bytes, passphrase);
  assert.deepEqual(result.batch, b);
  assert.equal(result.current, 1);
});

test('empty progress, bad file types, truncation and invalid save input', async () => {
  const b = Intake.batch('未收表', ['甲组']);
  const bytes = await Progress.save(b, 0);
  assert.deepEqual((await Progress.open(bytes)).batch, b);
  const broken = bytes.slice();
  broken[broken.length - 1] ^= 1;
  for (const bad of [null, new Uint8Array(), bytes.slice(0, 10), bytes.slice(0, -1), broken,
    new TextEncoder().encode(Templates.encode(b.template))]) {
    await assert.rejects(Progress.open(bad));
  }
  for (const bad of ['太短', ' '.repeat(12), 'a'.repeat(257), 'a'.repeat(10) + '\n']) {
    await assert.rejects(Progress.save(b, 0, bad), /口令/);
  }
  await assert.rejects(Progress.save(Intake.demo(), 0), /示例/);
  await assert.rejects(Progress.save(b, 5), /部门/);
});

test('restoration rebuilds review from history instead of trusting current rows or decisions', async () => {
  const b = Intake.undo(fixture(), 1);
  b.sources[1] = {...b.sources[1], rows:[], rev:0, state:'pass', errors:[]};
  const result = await Progress.open(await Progress.save(b, 0));
  assert.equal(result.batch.sources[1].rev, 1);
  assert.equal(result.batch.sources[1].rows.length, 1);
  assert.equal(result.review.bad, 2);
  assert.deepEqual(result.review.parts.map(p => p.state), ['fix','fix','missing']);
  assert.equal(result.review.ready, false);
});

test('well-formed files with inconsistent history or out-of-schema properties cannot be restored', async () => {
  for (const change of [
    b => { b.sources[2].name = '甲组'; },
    b => { b.sources[2].name = ''; },
    b => { b.sources[0].history[0].state = 'pass'; },
    b => { b.sources[0].history[0].rows[0].problems = []; },
    b => { b.sources[0].history[0].rows[0].line = 2; },
    b => { b.sources[0].history[0].rows[0].cells[3] = '未映射的值'; },
    b => { b.sources[1].history[1].size = 99; },
    b => { b.sources[1].history[1].rev = 4; },
    b => { b.sources[1].history[1].rows = b.sources[1].history[0].rows; },
    b => { b.sources[1].history[0].columns[0] = 3; },
    b => { b.sources[1].history.shift(); },
    b => { b.template.keys = [3]; }
  ]) {
    const malformed = structuredClone(fixture());
    change(malformed);
    await assert.rejects(async () => Progress.open(await Progress.save(malformed, 1)), String(change));
  }
});

test('all eight revisions remain available in order after saving and reopening', async () => {
  let b = Intake.batch('多稿测试', ['样例']);
  const submission = i => '领用单号,物资名称,数量\n0042,示例品,' + i;
  for (let i = 1; i <= 8; i++) b = submit(b, 0, submission(i));
  const result = await Progress.open(await Progress.save(b, 0));
  assert.throws(() => submit(result.batch, 0, submission(9)), /8 稿/);
  let earlier = result.batch;
  for (let i = 8; i > 0; i--) {
    assert.equal(earlier.sources[0].rows[0].cells[2], String(i));
    earlier = Intake.undo(earlier, 0);
  }
  assert.equal(earlier.sources[0].rev, 0);
  assert.throws(() => Intake.undo(earlier, 0));
});
