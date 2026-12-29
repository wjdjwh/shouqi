'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const I=require('../src/core.js');

const field=(name,type,extra={})=>({name,type,required:true,aliases:[],...extra});
const schema=(fields,keys=[],scope=keys.length?'all':'none')=>({name:'验收',fields,keys,scope});
const single=(type,extra)=>schema([field('值',type,extra)]);
function add(b,i,text,indices,meta){
  const t=I.read(text);
  return I.submit(b,i,t,indices??I.guess(t,b.template),false,meta);
}
const review=b=>I.review(b.sources,b.template);
function check(type,extra,values,firstBad){
  const b=add(I.batch('验收',['一'],single(type,extra)),0,'值\n'+values.join('\n'));
  const errors=review(b).parts[0].errors;
  assert.deepEqual(errors.map(r=>r.cells[0]),values.slice(firstBad));
  for(const r of errors)assert.deepEqual(r.problemFields,[0]);
}

test('template rejects bad shapes, aliases, bounds, options and inconsistent keys',()=>{
  const base=I.template();
  const badFields=[
    {name:' '},{name:'x'.repeat(41)},{name:'\u2066name'},{type:'phone'},{required:'yes'},
    {aliases:'新列'},{aliases:[' a ','Ａ']},{aliases:['ID','id']},{aliases:['物资名称']},
    {aliases:['']},{aliases:['字段\t名']},{aliases:Array(21).fill('a')},
    {type:'enum',options:[]},{type:'enum',options:['甲',' 甲']},{options:['甲']},
    {type:'enum',options:Array.from({length:101},(_,j)=>String(j))},{type:'decimal',max:NaN},
    {type:'integer',min:1.5},{type:'integer',max:Number.MAX_SAFE_INTEGER+1},{type:'integer',min:1,max:0},
    {type:'integer',min:'1'},{type:'decimal',min:null},{min:1},{defaultValue:'未填'}
  ];
  for(const item of badFields){
    const t=I.template();
    Object.assign(t.fields[0],item);
    assert.throws(()=>I.template(t));
  }
  for(const edits of [
    {name:null},{fields:[]},{fields:new Array(2)},{fields:Array(31).fill(base.fields[0])},
    {keys:null},{scope:'none'},{scope:'external'},{keys:[1,1]},{keys:['0']},{keys:[]},{keys:[-1]},
    {fields:[field('备注','text',{required:false})]},{extra:'_meta'}
  ])assert.throws(()=>I.template({...base,...edits}));
  const custom=schema([field(' 原行号 ','id',{aliases:[' 表号 ']})],[0]);
  const b=I.batch(' 临时 ',[' 部门一 '],custom);
  custom.fields[0].aliases[0]='改动';
  assert.deepEqual(b.template.fields[0],field('原行号','id',{aliases:['表号']}));
  assert.equal(b.title,'临时');
  assert.equal(b.sources[0].name,'部门一');
  assert.throws(()=>I.batch('批次',['Ａ','a']));
  assert.equal(I.template(schema(Array.from({length:30},(_,i)=>field(String(i),'text')))).fields.length,30);
});

test('mapping ambiguity never picks a winner; surplus data is excluded from retained snapshots',()=>{
  const t=schema([field('票号','id',{aliases:['code']}),field('备注','text',{required:false}),
    field('时间','date',{required:false})],[0]);
  const original=I.batch('会务',['A'],t);
  const parsed=I.read('\uFEFF\r\n\r\nＣＯＤＥ,说明,票号,保密列\n00001,额外内容,另一编号,敏感值');
  assert.equal(parsed.headerLine,3);
  assert.deepEqual(I.guess(parsed,t),[-1,-1,-1]);
  assert.deepEqual(I.guess(I.read('ＣＯＤＥ\n00001'),t),[0,-1,-1]);
  for(const mapping of [[-1,1,3],[1,-1,1],[0,-2,-1],[0,1,4],['0',1,-1]])
    assert.throws(()=>I.submit(original,0,parsed,mapping));
  const b=I.submit(original,0,parsed,[0,-1,-1],true,{sheet:'会场',filename:'私密名称'});
  parsed.rows[0].cells[0]='外部改动';
  const s=b.sources[0];
  assert.deepEqual(s.headers,['ＣＯＤＥ','','']);
  assert.deepEqual(s.columns,[1,0,0]);
  assert.equal(s.headerLine,3);
  assert.deepEqual(s.rows,[{line:4,cells:['00001','','']}]);
  assert.doesNotMatch(JSON.stringify(b),/额外内容|另一编号|私密名称|保密列|敏感值/);
  assert.deepEqual(I.sheet(b,true)[1],['会务','A','1','迟交','会场','4','00001','','']);
  assert.throws(()=>{s.rows[0].cells[0]='改动';});
});

test('two-column keys use tuples, count local and peer duplicates, and allow opting out',()=>{
  const raw=['区域,序号\n甲|乙,丙\n甲,乙|丙\n甲,乙|丙\n甲,','区域,序号\n甲,乙|丙\n甲,'];
  for(const [scope,bad] of [['all',5],['source',4],['none',2]]){
    const t=schema([field('区域','text'),field('序号','id')],scope==='none'?[]:[0,1],scope);
    const b=add(add(I.batch('抽签',['西','东'],t),0,raw[0]),1,raw[1]);
    const result=review(b);
    assert.equal(result.bad,bad);
    assert.deepEqual(result.parts[0].rows[0].problems,[]);
    assert.deepEqual(result.parts[1].rows[1].problemFields,[1]);
    if(scope==='all'){
      assert.deepEqual(result.parts[0].rows[1].problemFields,[0,1]);
      assert.equal(result.parts[0].rows[1].problems.length,2);
      assert.match(I.feedback(b.sources,0,t),/第 1、2 列/);
      assert.equal(result.parts[1].rows[0].problems.length,1);
    }
  }
});

test('dates require calendar-valid Gregorian days and four-digit years',()=>{
  check('date',{},['2000-02-29','2024-02-29','0001-01-01','9999-12-31',
    '1900-02-29','0000-01-01','2024-04-31','2024-02-30','2024-00-01','2024-01-00',
    '2024-13-01','2024/03/01','2024-2-1','2024-01-01 ','43831'],4);
});

test('decimal bounds are inclusive with no floating point rounding, and integers are strict',()=>{
  check('decimal',{min:-0.1,max:0.1},['0','0.1','-0.100000','0.0999999999999999999',
    '-0.1000000000000000001','0.10000000000000000001','1e-2','+0.1','00.1','0.',' .0','.1','０'],4);
  check('decimal',{min:1e-7,max:0.000001},['0.00000010','0.000001','0.0000000999999999999999999','0'],2);
  check('integer',{min:-1},['-1','0','9007199254740993','-2','1.0','+1','１','01','1 2','9'.repeat(65)],3);
  const t=schema([field('值','decimal')],[0]);
  const b=add(I.batch('检查',['组'],t),0,'值\n0\n-0.00\n1\n1.0\n9007199254740992\n9007199254740993');
  assert.deepEqual(review(b).parts[0].errors.map(r=>r.line),[2,3,4,5]);
});

test('optional columns still validate supplied data; enum, ID and free text rules are distinct',()=>{
  check('enum',{required:false,options:['a','甲']},['a','甲','A','甲 ','乙'],2);
  check('id',{},['000','A','a','0'.repeat(64),'0'.repeat(65),' 0','0 ','0\u200b1'],4);
  check('text',{required:false},['A'.repeat(1000),'原 样 ', 'B'.repeat(1001),'  ','a\u200bb'],2);
});

test('feedback uses source positions and rule descriptions, never variable labels, contents or peer identifiers',()=>{
  const t=schema([field('私密名','id'),field('隐私名称','enum',{options:['内部选项']})],[0]);
  let b=I.batch('秘密批次',['部门甲','部门乙'],t);
  b=add(b,0,'\n\n保密表头,其他列,工号\n隐私值,敏感内容,内部单号',[2,0],{sheet:'保密页'});
  b=add(b,1,'\n\n\n\n\n私密名,隐私名称\n内部单号,内部选项');
  const feedback=I.feedback(b.sources,0,t);
  assert.match(feedback,/第 4 行.*第 1 列.*第 3 列/);
  assert.doesNotMatch(feedback,/私密|隐私|内部|部门|秘密|保密|敏感|其他列|工号|第 7 行/);
});

test('undo restores selected source with all metadata, recomputes peers, and permits a corrected re-import',()=>{
  const t=I.template();
  let original=I.batch('试收',['甲','乙'],t);
  original=add(add(original,0,'编号,名称,件数\n001,笔,1'),1,'编号,名称,件数\n002,盒,2');
  const table=I.read('\n名称,数量,编号\n盒,3,001');
  const b=I.submit(original,1,table,[2,0,1],true,{sheet:'补交'});
  assert.equal(review(b).bad,2);
  const reverted=I.undo(b,1);
  assert.deepEqual(reverted,original);
  assert.equal(review(reverted).ready,true);
  assert.deepEqual(I.submit(reverted,1,table,[2,0,1],true,{sheet:'补交'}),b);
  const empty=I.undo(reverted,0);
  assert.equal(review(empty).missing,1);
  assert.throws(()=>I.undo(empty,0));
  assert.equal(b.sources[1].history.length,2);
});

test('remapped, reordered and superseded versions are blocked even with duplicate rows',()=>{
  const one='编号,名称,数量\n001,笔,1\n001,笔,1\n002,夹,2';
  const same='名称,数量,编号,额外信息\n夹,2,002,X\n笔,1,001,Y\n笔,1,001,Z';
  const changed='编号,名称,数量\n001,笔,1\n002,夹,2\n002,夹,2';
  const b=add(I.batch('任务',['来源']),0,one);
  assert.throws(()=>add(b,0,same),/当前稿/);
  const updated=add(b,0,changed);
  assert.throws(()=>add(updated,0,same),/第 1 稿/);
  assert.equal(updated.sources[0].size,3);
});

test('snapshot replay checks structure, order, absent fields, provenance and revision continuity',()=>{
  const t=single('text',{required:false});
  t.fields.push(field('原行号','id'));
  const initial=I.batch('试收',['甲'],t);
  const b=add(initial,0,'原行号\n001\n002');
  const revision=b.sources[0].history[0];
  assert.deepEqual(I.replay(initial,0,JSON.parse(JSON.stringify(revision))),b);
  const labels=I.sheet(b,true)[0];
  assert.equal(labels.length,new Set(labels).size);
  assert.equal(labels.at(-1),'原行号');
  for(const edits of [
    {rev:2},{size:99},{unknown:'附注'},{headers:['绕过','原行号']},{columns:[1,1]},
    {columns:[0,101]},{columns:[0,'1']},{late:'否'},{headerLine:2},{sheet:'x'.repeat(32)},
    {rows:[revision.rows[1],revision.rows[0]]},{rows:[revision.rows[0],revision.rows[0]]},
    {rows:[revision.rows[0],{line:3,cells:['秘密','2']}]},
    {rows:[revision.rows[0],{line:3,cells:['',2]}]},
    {rows:[revision.rows[0],{line:3,cells:['','2'],memo:'!'}]},
    {rows:[revision.rows[0],{line:3,cells:['','X'.repeat(32768)]}]}
  ])assert.throws(()=>I.replay(initial,0,{...revision,...edits}));
  assert.equal(initial.sources[0].rev,0);
});

test('60,000 clean rows across 30 departments fit the aggregate budget and export unchanged',()=>{
  let b=I.batch('常规规模',Array.from({length:30},(_,i)=>'来源'+i));
  for(let i=0;i<30;i++){
    const data=Array.from({length:2000},(_,j)=>i+'-'+j+',纸,1').join('\n');
    b=add(b,i,'单号,物资,件数\n'+data);
  }
  const result=review(b);
  assert.equal(result.accepted,60000);
  assert.equal(result.pass,30);
  const rows=I.sheet(b,true);
  assert.equal(rows.length,60001);
  assert.deepEqual(rows.at(-1).slice(5),['2001','29-1999','纸','1']);
});

test('20,000 rows fit per department; history and exported character caps reject oversized replacements atomically',()=>{
  let b=I.batch('限额',['甲','乙'],single('text'));
  const large='值\n'+('a'.repeat(300)+'\n').repeat(5000);
  for(let i=0;i<7;i++)b=add(b,0,large+i);
  assert.throws(()=>add(b,0,large+'8'),/历史稿/);
  assert.equal(b.sources[0].rev,7);
  b=I.batch('限额',['甲','乙'],single('text'));
  const rows=Array.from({length:20000},(_,i)=>({line:i+2,cells:['A'.repeat(200)]}));
  b=I.submit(b,0,{headers:['值'],rows},[0]);
  assert.equal(b.sources[0].size,20000);
  assert.throws(()=>I.submit(b,1,{headers:['值'],rows},[0]),/800 万/);
  assert.equal(b.sources[1].history.length,0);
});

test('Excel drill reproduces cross-source conflict, encrypted resumption, correction and final Excel provenance',async()=>{
  const fs=require('node:fs'),path=require('node:path');
  const ExcelReader=require('../src/xlsx'),Receiving=require('../src/receiving');
  const Storage=require('../src/storage'),{workbook}=require('../src/workbook');
  async function input(b,id,source,index,headerLine){
    const file=fs.readFileSync(path.resolve(__dirname,'../Excel练习/'+source+'.xlsx'));
    const book=await ExcelReader.open(new Blob([file]));
    const {rows}=await book.read(index);
    assert.equal(Receiving.suggest(rows,b.template),headerLine);
    const table=Receiving.excel(rows,headerLine,false);
    return I.submit(b,id,table,I.guess(table,b.template),false,{sheet:book.sheets[index].name,headerLine});
  }
  const base=I.batch('市集领用',['东区','西区']);
  const east=await input(base,0,'东区',1,3);
  assert.deepEqual(east.sources[0].rows.map(r=>r.line),[4,6,7]);
  const both=await input(east,1,'西区',0,1);
  assert.equal(review(both).bad,3);
  assert.match(I.feedback(both.sources,0),/第 6 行.*第 1 列/);
  assert.match(I.feedback(both.sources,1),/第 2 行.*第 3 列.*\r\n第 3 行.*第 2 列/);
  assert.doesNotMatch(JSON.stringify(both),/内部备注|入口处|展示区|服务台/);
  const secret=crypto.randomUUID();
  const restored=await Storage.open(await Storage.save(both,1,secret),secret);
  assert.deepEqual(restored.batch,both);
  const fixed=await input(restored.batch,1,'西区修订',0,1);
  assert.equal(review(fixed).accepted,6);
  const result=I.sheet(fixed,true);
  assert.deepEqual(result.slice(1).map(r=>r[6]),['0001','0002','0003','0004','0005','0006']);
  assert.deepEqual(result[2].slice(1),['东区','1','常规','东区领用','6','0002','展示板','2']);
  assert.deepEqual(result[5].slice(1),['西区','2','常规','西区领用','3','0005','桌布','3']);
  const excel=await ExcelReader.open(new Blob([workbook(result)]));
  const reread=await excel.read(0);
  assert.deepEqual(reread.rows.map(r=>r.cells),result);
});
