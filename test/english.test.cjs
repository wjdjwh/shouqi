'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {english}=require('../src/localize.cjs');
const Chinese=require('../src/core.js');
const ChineseProgress=require('../src/storage.js');

// Exercise the translated modules together as the English page loads them.
// Use the host Uint8Array so progress files can cross the VM boundary.
const context=vm.createContext({
  Blob,ReadableStream,DecompressionStream,TextDecoder,TextEncoder,Uint8Array,crypto
});
for(const name of ['parser','workbook','xlsx','core','storage','receiving','template-editor']){
  const file=name+'.js';
  const source=fs.readFileSync(path.resolve(__dirname,'../src',file),'utf8');
  vm.runInContext(english(file,source),context,{filename:file});
}
const {Intake,TemplateEditor,ProgressFile,ExcelReader,Receiving,workbook}=vm.runInContext(
  '({Intake,TemplateEditor,ProgressFile,ExcelReader,Receiving,workbook})',context
);
const same=(actual,expected)=>assert.deepEqual(structuredClone(actual),structuredClone(expected));
const review=b=>Intake.review(b.sources,b.template);

function start(){
  return Intake.batch('Spring fair',['East','West'],TemplateEditor.presets()[0]);
}
async function accept(b,team,file){
  const bytes=fs.readFileSync(path.resolve(__dirname,'../examples',file));
  const x=await ExcelReader.open(new Blob([bytes]));
  same(x.sheets,[{name:'Data',hidden:false}]);
  const {rows,warnings}=await x.read(0);
  same(warnings,[]);
  const line=Receiving.suggest(rows,b.template);
  assert.equal(line,1);
  const table=Receiving.excel(rows,line,false);
  const columns=Intake.guess(table,b.template);
  same(columns,team===0?[0,1,2]:[2,0,1]);
  return Intake.submit(b,team,table,columns,false,{sheet:x.sheets[0].name,headerLine:line});
}

test('English demo shows the same review progression and source details',()=>{
  let b=Intake.demo();
  same(b.sources.map(s=>s.name),['Exhibits','Outreach','Crafts','Logistics','Volunteers']);
  for(const expected of [[1,5,1],[3,2,1],[4,0,1],[5,0,0]]){
    const r=review(b);
    same([r.pass,r.bad,r.missing],expected);
    if(!r.ready)b=Intake.repair(b);
  }
  const rows=Intake.sheet(b,true);
  same(rows[0],['Batch','Team','Revision','Timing','Source sheet','Source row','Request ID','Item name','Quantity']);
  assert.equal(rows.length,13);
  assert.equal(rows.at(-1)[3],'Late');
  assert.doesNotMatch(JSON.stringify(rows),/\p{Script=Han}/u);
  assert.throws(()=>Intake.template({...b.template,fields:[{}]}),/Field 1/);
});

test('English template aliases, choices and date checks survive the build and rules export',async()=>{
  const presets=TemplateEditor.presets();
  same(presets.map(t=>t.name),['Supplies','Event registration','Inventory']);
  const samples=[
    'Reference,Supply,Units\n0001,Paper,2',
    'Registration number,Attendee,Participation type\n0002,Lee,Onsite',
    'Bin,SKU,Product,Stock level,Date\nA,0003,Board,1.5,2024-02-29'
  ];
  for(const [i,t] of presets.entries()){
    same(TemplateEditor.compile(TemplateEditor.draft(t)),t);
    same(TemplateEditor.decode(TemplateEditor.encode(t)),t);
    const data=Intake.read(samples[i]);
    const batch=Intake.submit(Intake.batch('Example',['Main'],t),0,data,Intake.guess(data,t));
    assert.ok(review(batch).ready);
    const headers=t.fields.map(f=>f.name);
    const bytes=workbook([headers],t);
    const book=await ExcelReader.open(new Blob([bytes]));
    same((await book.read(0)).rows.map(r=>r.cells),[headers]);
    if(i===1)assert.match(Buffer.from(bytes).toString('utf8'),/<formula1>"Onsite,Online"<\/formula1>/);
  }
  const invalid=Intake.read(samples[2].replace('2024-02-29','2023-02-29'));
  const b=Intake.submit(Intake.batch('Example',['Main'],presets[2]),0,invalid,Intake.guess(invalid,presets[2]));
  assert.match(Intake.feedback(b.sources,0,b.template),/Row 2.*column 5.*YYYY-MM-DD/);
});

test('East and West workbooks flag the right cells, resolve on revision and export six text IDs',async()=>{
  const east=await accept(start(),0,'East.xlsx');
  assert.equal(review(east).pass,1);
  const b=await accept(east,1,'West.xlsx');
  same(review(b).parts.map(p=>p.errors.map(r=>r.line)),[[3],[2,3]]);
  assert.equal(review(b).pass,0);
  assert.throws(()=>Intake.sheet(b,true));
  const note=Intake.feedback(b.sources,1,b.template);
  assert.match(note,/Row 2.*column 3.*another team\r\nRow 3.*column 2.*empty/);
  assert.doesNotMatch(note,/East|West|0002|0005|Tablecloth|Internal|Spring fair|\.xlsx|\p{Script=Han}/u);
  assert.match(Intake.feedback(b.sources,0,b.template),/Row 3.*column 1/);
  same(b.sources[0].rows[1].cells,['0002','Display boards','2']);
  same(b.sources[1].rows[0].cells,['0002','Check-in pens','8']);
  same(b.sources[1].rows[1].cells,['0005','Tablecloths','']);
  const fixed=await accept(b,1,'West-revised.xlsx');
  assert.equal(review(fixed).accepted,6);
  same(fixed.sources.map(s=>s.rev),[1,2]);
  same(Receiving.compare(b.sources[1].rows,fixed.sources[1].rows),{same:1,old:2,fresh:2});
  assert.doesNotMatch(JSON.stringify(fixed),/Internal notes|Exhibit hall|Help desk|Entrance/);
  const result=Intake.sheet(fixed,true);
  same(result.slice(1).map(r=>r[6]),['0001','0002','0003','0004','0005','0006']);
  same(result[4],['Spring fair','West','2','Regular','Data','2','0004','Check-in pens','8']);
  same(result[5].slice(-3),['0005','Tablecloths','3']);
  const book=await ExcelReader.open(new Blob([workbook(result)]));
  same((await book.read(0)).rows.map(r=>r.cells),result);
  same(Intake.undo(fixed,1),b);
  await assert.rejects(accept(fixed,1,'West.xlsx'),/revision 1/);
});

test('an encrypted English .shouqi file opens in Chinese and returns with its review history intact',async()=>{
  const b=await accept(await accept(start(),0,'East.xlsx'),1,'West.xlsx');
  const fixed=await accept(b,1,'West-revised.xlsx');
  const passphrase=crypto.randomUUID();
  const bytes=await ProgressFile.save(fixed,1,passphrase);
  assert.ok(ChineseProgress.encrypted(bytes));
  const zh=await ChineseProgress.open(bytes,passphrase);
  same(zh.batch,fixed);
  assert.equal(zh.current,1);
  assert.equal(zh.review.accepted,6);
  const pending=Chinese.undo(zh.batch,1);
  assert.match(Chinese.feedback(pending.sources,1,pending.template),/第 2 行.*第 3 列/);
  const saved=await ChineseProgress.save(pending,0);
  const restored=await ProgressFile.open(saved);
  same(restored.batch,b);
  assert.equal(restored.current,0);
  assert.equal(restored.review.bad,3);
  assert.match(Intake.feedback(restored.batch.sources,1,restored.batch.template),/Row 2.*column 3/);
});

test('English review keeps Chinese field labels, team names and submitted values unchanged',async()=>{
  const base=Chinese.batch('市集',['东区']);
  const table=Chinese.read('编号,物资,件数\n0001,纸,1');
  const b=Chinese.submit(base,0,table,Chinese.guess(table,base.template));
  const {batch,review}=await ProgressFile.open(await ChineseProgress.save(b,0));
  same(batch,b);
  assert.equal(review.ready,true);
  const rows=Intake.sheet(batch,true);
  same(rows[0].slice(-3),['领用单号','物资名称','数量']);
  same(rows[1],['市集','东区','1','Regular','','2','0001','纸','1']);
});
