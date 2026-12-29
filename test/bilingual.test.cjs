'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const I=require('../src/core'),R=require('../src/receiving'),P=require('../src/storage');
const {english,catalogue}=require('../src/localize.cjs');
const read=file=>fs.readFileSync(path.resolve(__dirname,'../src',file),'utf8');

test('nil return requires explicit confirmation, never a blank file or replacement',()=>{
  const b=I.batch('Empty',['Blue','Green']);
  assert.throws(()=>I.nil(b,1,false));
  assert.throws(()=>I.nil(b,1,1));
  assert.throws(()=>I.read('id,item,qty\n'));
  const a=I.nil(b,1,true,true);
  assert.throws(()=>I.nil(a,1,true));
  const r=I.review(a.sources);
  assert.deepEqual([r.size,r.pass,r.late,r.missing],[0,1,1,1]);
  assert.equal(R.checklist(a,r)[2][2],'零申报');
  assert.throws(()=>I.sheet(a,true));
  const both=I.nil(a,0,true);
  assert.equal(I.sheet(both,true).length,1);
  const normal=I.submit(a,1,I.read('id,item,qty\n0001,Cup,1'),[0,1,2]);
  assert.throws(()=>I.nil(normal,1,true));
  assert.equal(normal.sources[1].rev,2);
  assert.equal(I.undo(normal,1).sources[1].nil,true);
  assert.equal(I.undo(a,1).sources[1].rev,0);
});
test('saved nil returns and regular submissions keep distinct semantics',async()=>{
  let b=I.batch('Mixed',['East','West']);
  b=I.nil(b,0,true);
  b=I.submit(b,1,I.read('id,item,qty\n0007,Cup,1'),[0,1,2]);
  const next=await P.open(await P.save(b,0));
  assert.equal(next.batch.sources[0].nil,true);
  assert.equal(next.review.ready,true);
  assert.equal(I.sheet(next.batch,true).length,2);
  const current=b.sources[0].history[0];
  for(const change of [{rows:[{}]},{rev:2},{columns:[1]},{size:1},{late:'false'},{headers:['x']},{sheet:'hidden'},{nil:1}]){
    assert.throws(()=>I.replay(I.batch('Review',['A']),0,{...current,...change}));
  }
});
test('semicolon delimited import preserves quoted fields, leading zeroes and physical lines',()=>{
  const data=I.read('id;item;qty\r\n0004;"A, B; C";2\r\n','semicolon');
  assert.deepEqual(data.rows,[{line:2,cells:['0004','A, B; C','2']}]);
  assert.equal(I.read('a,b\n"c;d",5').rows[0].cells[0],'c;d');
});
test('both bundles build with translated UI strings and unchanged literal input',()=>{
  for(const name of ['parser','core','xlsx','workbook','receiving','storage','template-editor','app']){
    const code=english(name+'.js',read(name+'.js'));
    assert.doesNotMatch(code.replaceAll('中文',''),/[\u4e00-\u9fff]/);
  }
  const words=catalogue('page');
  const tokens=read('page.html').matchAll(/>([^<>]+)<|(?:aria-label|placeholder|title)="([^"]+)"/g);
  for(const match of tokens){
    const value=(match[1]||match[2]).trim();
    if(/[\u4e00-\u9fff]/.test(value))assert.ok(words[value],value);
  }
});
