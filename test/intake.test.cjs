'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const I=require('../src/core.js');
const {workbook}=require('../src/workbook.js');
const fs=require('node:fs'),path=require('node:path');
const text=rows=>'领用单号,物资名称,数量\n'+rows;
const start=()=>I.batch('一月领用',['甲组','乙组']);
const add=(b,i,data,late=false)=>{
  const table=I.read(text(data));return I.submit(b,i,table,I.guess(table),late);
};

test('demo scores and export gate agree at every step',()=>{
  let b=I.demo();
  for(const [bad,size,pass,missing,accepted] of [[5,11,1,1,2],[2,11,3,1,8],[0,10,4,1,10],[0,12,5,0,12]]){
    const r=I.review(b.sources);
    assert.deepEqual([r.bad,r.size,r.pass,r.missing,r.accepted],[bad,size,pass,missing,accepted]);
    assert.throws(()=>I.sheet(b,false),/确认/);
    if(!r.ready){
      assert.throws(()=>I.sheet(b,true),/确认/);
      b=I.repair(b);
    }
  }
  assert.equal(I.nextDemo(b),null);
  assert.throws(()=>I.repair(b),/没有/);
  const rows=I.sheet(b,true);
  assert.equal(rows.length,13);
  assert.deepEqual(rows.at(-1),['春季市集 · 物资领用','志愿组','1','迟交','','3','0012','签到笔','9']);
  assert.equal(rows.flat().includes('0003'),true);
  assert.deepEqual(rows.filter(row=>row[6]==='0003').map(row=>row[1]),['展陈组']);
});
test('a source report has no peer name, batch, ID, item, filename or peer line',()=>{
  const b=add(add(start(),0,'001,私有甲,1\n123,私有乙,0'),1,'123,私有丙,2');
  assert.equal(I.feedback(b.sources,0),'第 3 行　第 3 列须为 1–99999 的整数；第 1 列与其他来源唯一键重复\r\n');
  assert.equal(I.feedback(b.sources,1),'第 2 行　第 1 列与其他来源唯一键重复\r\n');
  assert.throws(()=>I.feedback(b.sources,10));
  assert.throws(()=>I.feedback(start().sources,0));
});
test('replacement affects one source while rechecking previously accepted peers',()=>{
  const b=add(add(start(),0,'001,纸,1'),1,'002,卡,2');
  const next=add(b,1,'001,纸,20');
  assert.equal(b.sources[0],next.sources[0]);
  assert.equal(b.sources[1].rev,1);
  assert.equal(next.sources[1].rev,2);
  assert.equal(I.review(b.sources).ready,true);
  assert.equal(I.review(next.sources).pass,0);
  assert.throws(()=>I.sheet(next,true));
  const clean=add(next,1,'003,绳,5\n004,笔,4');
  assert.equal(I.review(clean.sources).size,3);
  assert.deepEqual(I.sheet(clean,true).slice(1).map(r=>r[2]),['1','3','3']);
});
test('report distinguishes cross-department and local duplicates, preserving all positions',()=>{
  const b=add(add(start(),0,'a,笔,3\na,本,2'),1,'a,箱,1');
  const r=I.review(b.sources);
  assert.equal(r.bad,3);
  assert.ok(r.parts[0].errors.every(row=>row.problems.length===2));
  assert.equal(r.parts[1].errors[0].problems.length,1);
});
test('missing ID values are not mistaken for a collision',()=>{
  const b=add(add(start(),0,',笔,3'),1,' ,板,2');
  for(const p of I.review(b.sources).parts)assert.deepEqual(p.errors[0].problems,['领用单号为空']);
});
test('leading zeroes, case and IDs beyond 53 bits remain distinct',()=>{
  const data=['001','01','1','A','a','9007199254740992','9007199254740993'];
  const b=add(I.batch('t',['s']),0,data.map(x=>x+',箱,1').join('\n'));
  assert.deepEqual(I.sheet(b,true).slice(1).map(r=>r[6]),data);
});
test('whitespace is reported and cannot hide a duplicate',()=>{
  const b=add(add(start(),0,' 001 ,纸,1'),1,'001,盒,2');
  const r=I.review(b.sources);
  assert.deepEqual(r.parts[0].errors[0].problems,['领用单号两端有空白','与其他来源领用单号重复']);
  assert.equal(r.bad,2);
});
test('empty rows, multiline fields and CRLF retain physical reference lines',()=>{
  const b=add(start(),0,'001,"纸\r\n盒",1\r\n\r\n002,笔,0');
  assert.deepEqual(I.review(b.sources).parts[0].errors.map(row=>row.line),[2,5]);
});
test('quantity is a positive integer with no alternate formats',()=>{
  const values=['1','99999','001','0','100000','1.0','1e3','+9','-1',' 2','3 ',''];
  const b=add(start(),0,values.map((x,i)=>i+',纸,'+x).join('\n'));
  assert.equal(I.review(b.sources).bad,values.length-2);
});
test('header aliases and reordering never change the meaning of a row',()=>{
  const t=I.read('\ufeff品名\t申请数量\t编号\n甲\t3\t0001');
  assert.deepEqual(I.guess(t),[2,0,1]);
  const b=I.submit(start(),0,t,I.guess(t),true);
  assert.deepEqual(b.sources[0].rows[0].cells,['0001','甲','3']);
  assert.equal(b.sources[0].late,true);
  assert.throws(()=>add(b,0,'0001,甲,3'),/当前稿/);
});
test('unknown and ambiguous headers require explicit one-to-one mapping',()=>{
  const table=I.read('编号,单号,箱数\n001,箱,3');
  assert.deepEqual(I.guess(table),[-1,-1,-1]);
  for(const map of [[0,1,1],[-1,1,2],[0,1],['0',1,2],[0,1,3]])assert.throws(()=>I.submit(start(),0,table,map),/不同/);
  assert.equal(I.submit(start(),0,table,[0,1,2]).sources[0].rev,1);
});
test('identical and superseded versions cannot be silently re-added',()=>{
  const first=add(start(),0,'001,盒,1');
  const second=add(first,0,'001,盒,2');
  assert.throws(()=>add(second,0,'001,盒,2'),/当前稿/);
  assert.throws(()=>add(second,0,'001,盒,1'),/第 1 稿/);
  assert.equal(second.sources[0].rev,2);
  assert.throws(()=>I.repair(second),/没有/);
});
test('extra columns are accepted but malformed rows still fail',()=>{
  assert.deepEqual(I.read('A,B,C,D\n1,2,3,4').headers,['A','B','C','D']);
  for(const input of ['',text(''),text('1,2'),text('1,2,3,4'),'A,B,B\n1,2,3',text('"a,2,3')])assert.throws(()=>I.read(input));
});
test('limits cap batch size, input count, control characters and revisions',()=>{
  assert.throws(()=>I.batch('', ['A']));
  assert.throws(()=>I.batch('a',['A',' A ']));
  assert.throws(()=>I.batch('a',Array.from({length:101},(_,k)=>String(k))));
  assert.throws(()=>I.batch('a',['a\u202db']));
  assert.throws(()=>I.read(text('001,a,1\n'.repeat(20001))),/20,000/);
  assert.throws(()=>I.read(text('0'.repeat(2000000))),/200 万/);
  let b=start();
  for(let i=1;i<=8;i++)b=add(b,0,'01,纸,'+i);
  assert.throws(()=>add(b,0,'01,纸,9'),/8/);
});
test('literal spreadsheet output includes no formulas and preserves source text',()=>{
  const b=add(I.batch('=A1',['=TEST']),0,'009,=1+2,1');
  const bytes=Buffer.from(workbook(I.sheet(b,true))).toString('utf8');
  assert.match(bytes,/inlineStr/);assert.match(bytes,/>009</);assert.match(bytes,/>=1\+2</);assert.doesNotMatch(bytes,/<f>/);
});
test('the four fictional input files reproduce replacement, rollback and remapping',()=>{
  const dir=path.resolve(__dirname,'../虚构来稿');
  const files=fs.readdirSync(dir).sort().map(name=>I.read(fs.readFileSync(path.join(dir,name),'utf8')));
  let b=I.batch('五月',['东区','西区']);
  for(const [k,p] of [[0,1],[1,0],[2,2]]){
    b=I.submit(b,k===0?0:1,files[k],I.guess(files[k]));
    assert.equal(I.review(b.sources).pass,p);
  }
  assert.throws(()=>I.submit(b,1,files[1],I.guess(files[1])),/第 1 稿/);
  assert.throws(()=>I.submit(b,1,files[2],I.guess(files[2])),/当前稿/);
  b=I.submit(b,1,files[3],[2,0,1]);
  assert.deepEqual(I.sheet(b,true).at(-1),['五月','西区','3','常规','','3','0004','展示板','2']);
});
test('all 100 sources participate in the global duplicate check',()=>{
  let b=I.batch('压力测试',Array.from({length:100},(_,i)=>String(i+1)));
  const rows=Array.from({length:120},(_,i)=>i+',纸,1').join('\n');
  for(let i=0;i<100;i++) b=add(b,i,rows);
  const r=I.review(b.sources);
  assert.equal(r.bad,12000);
  assert.equal(r.pass,0);
  assert.equal(r.parts[99].errors[119].line,121);
});
test('standalone preview does not load remote code or persist a batch',()=>{
  const page=fs.readFileSync(path.resolve(__dirname,'../index.html'),'utf8');
  assert.match(page,/default-src 'none'/);
  assert.doesNotMatch(page,/\.innerHTML|localStorage|indexedDB|sessionStorage|fetch\(|XMLHttpRequest|sendBeacon|WebSocket|clipboard\.read/);
});
