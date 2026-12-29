'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const I=require('../src/core');
test('a roster edit cannot discard or rename a submitted department',()=>{
  const base=I.batch('验收',['一组','二组']);
  const received=I.submit(base,0,I.read('编号,名称,数量\n0001,纸,5'),[0,1,2]);
  assert.throws(()=>I.roster(received,['新一组','二组']),/不能改名/);
  assert.throws(()=>I.roster(received,['一组','一组']),/重复/);
  const updated=I.roster(received,['三组','一组']);
  assert.equal(updated.sources[1],received.sources[0]);
  assert.equal(updated.sources[0].rev,0);
  assert.throws(()=>I.sheet(updated,true,true));
  const final=I.roster(updated,['一组']);
  assert.deepEqual(I.sheet(final,true,true),[['领用单号','物资名称','数量'],['0001','纸','5']]);
  assert.throws(()=>I.sheet(final,false,true));
  assert.equal(I.sheet(final,true)[1][1],'一组');
});
test('explicit TSV keeps commas in a single-column submission',()=>{
  const table=I.read('说明\n甲,乙','tsv');
  assert.deepEqual(table.rows[0].cells,['甲,乙']);
});
test('all-optional fields cannot turn a discarded column into a valid empty record',()=>{
  const schema={name:'留言',scope:'none',keys:[],fields:[{name:'正文',type:'text',required:false}]};
  const b=I.submit(I.batch('留言',['甲'],schema),0,I.read('备注,正文\n内部,','csv'),[1]);
  assert.equal(I.review(b.sources,b.template).ready,false);
  assert.match(I.feedback(b.sources,0,b.template),/第 2 列全部为空/);
  assert.throws(()=>I.sheet(b,true));
});
test('only internal review gets references to duplicate lines, never the returned report',()=>{
  const b=I.demo(),r=I.review(b.sources,b.template);
  const first=r.parts[0].errors[0],second=r.parts[1].errors[0];
  assert.deepEqual(first.locations,[{i:0,line:4},{i:1,line:2}]);
  assert.equal(first.locations,second.locations);
  assert.doesNotMatch(I.feedback(b.sources,1,b.template),/展陈组|第 4 行|0003|locations/);
  const changed=I.repair(b);
  assert.equal(I.review(changed.sources,changed.template).parts[0].rows[2].locations,undefined);
});
