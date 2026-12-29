'use strict';
(()=>{
const $=id=>document.getElementById(id);
const put=(id,v)=>{$(id).textContent=v;};
function el(tag,label='',cls='',id=''){
  const item=document.createElement(tag);
  if(tag==='textarea')item.autocomplete='off';
  if(label!=='')item.textContent=label;
  if(cls)item.className=cls;
  if(id)item.id=id;
  return item;
}
function group(cls,...nodes){
  const div=el('div','',cls);div.append(...nodes);return div;
}
function btn(label,action,id='',cls=''){
  const b=el('button',label,cls,id);b.type='button';b.onclick=action;return b;
}
function field(label,node){
  const l=el('label',label,'block');l.append(node);return l;
}
function input(id,type='text',value=''){
  const x=el('input','','',id);x.type=type;x.value=value;x.autocomplete='off';return x;
}
function check(id,text){
  const c=input(id,'checkbox'),l=el('label','','line');l.append(c,text);return l;
}
function choose(id,pairs,value){
  const select=el('select','','',id);
  pairs.forEach(([key,title])=>select.add(new Option(title,String(key))));
  select.value=String(value);
  return select;
}
function mark(node,on){node.setAttribute('aria-pressed',String(on));return node;}
function table(headers,rows,cls=''){
  const t=el('table'),head=t.createTHead().insertRow();
  headers.forEach(name=>{const th=el('th',name);th.scope='col';head.append(th);});
  const tb=t.createTBody();
  for(const row of rows){
    const tr=tb.insertRow();
    for(const item of row){
      if(item instanceof Node)tr.append(item);
      else tr.insertCell().textContent=item;
    }
  }
  return group('scroller '+cls,t);
}
const p=text=>el('p',text),badge=state=>el('span',stateName[state],'badge '+state);
const info=(s,warn=false)=>el('div',s,warn?'caution':'notice');
const dock=(...nodes)=>group('dock row',...nodes);
const stateName={all:'全部',pass:'通过',fix:'待改',missing:'未交'};
const types={text:'文本',integer:'整数',decimal:'小数',id:'编号',enum:'选项',date:'日期'};
const modal=$('modal'),body=$('body'),confirmExport=$('confirm'),search=$('search');
let batch=Intake.demo(),review=assess(batch),current=1,filter='all',onlyErrors=true,page=0;
let session=0,dirty=false,guard=()=>true,reading=false;
function assess(b){return Intake.review(b.sources,b.template);}
function note(s){put('event',s);}
function warn(s){
  put('warn',s);
  if(s)modal.scrollTop=modal.scrollHeight;
}
function close(){
  session++;guard=()=>true;reading=false;
  modal.close();body.replaceChildren();put('warn','');put('heading','');
}
function dismiss(){if(guard())close();}
modal.oncancel=e=>{e.preventDefault();dismiss();};
$('close').onclick=dismiss;
function open(title,wide=false){
  session++;guard=()=>true;
  modal.classList.toggle('wide',wide);put('heading',title);warn('');body.replaceChildren();
  if(!modal.open)modal.showModal();
  modal.scrollTop=0;
  return session;
}
function download(name,data,type='application/octet-stream'){
  const link=el('a'),url=URL.createObjectURL(new Blob([data],{type}));
  link.href=url;link.download=name;link.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
function excel(name,rows){
  download(name,workbook(rows),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}
function mayReplace(){
  return !dirty||window.confirm('本批有未保存的更改。继续将丢失当前页面中的工作，确定继续吗？');
}
window.onbeforeunload=e=>{
  if(dirty||reading){e.preventDefault();e.returnValue=true;}
};
function setBatch(next,index,message,modified=true){
  batch=next;review=assess(batch);dirty=modified&&!batch.demo;
  search.value='';filter='all';confirmExport.checked=false;$('fieldsOnly').checked=false;$('reveal').checked=batch.demo;
  pick(index);note(message);
}
function pick(index){
  current=index;page=0;onlyErrors=review.parts[current].state==='fix';
  $('mapping').open=false;
  render();
}
function overview(){
  const n=batch.sources.length,r=review,fix=n-r.missing-r.pass;
  put('kind',batch.demo?'虚构示例':'本地批次');put('batchTitle',batch.title);
  put('headline',r.ready?'全部通过，可以汇总了':r.missing&&fix?'差 '+r.missing+' 份，还有 '+fix+' 份要改':fix?'收齐了，还有 '+fix+' 份要改':'还差 '+r.missing+' 份，等提交');
  put('story','已收 '+r.size+' 行　·　'+r.bad+' 行有问题　·　整份通过 '+r.accepted+' 行');
  const empty=batch.sources.filter(s=>s.nil).length;
  if(empty)$('story').append(' · 零申报 '+empty);
  put('progress',r.pass+' / '+n+' 份通过');
  const rail=$('rail'),stats=$('stats');rail.replaceChildren();stats.replaceChildren();
  rail.classList.toggle('dense',n>45);
  for(const s of ['pass','fix','missing'])for(const part of r.parts)if(part.state===s)rail.append(el('i','',s));
  for(const [title,value] of [['已通过',r.pass],['待退改',fix],['还未交',r.missing],['标记迟交',r.late]]){
    const span=el('span');span.append(el('b',value),title);stats.append(span);
  }
  const i=Intake.nextDemo(batch);
  put('repair',!batch.demo?'＋ 导入来稿':i===null?'用自己的表开始 →':'接收'+batch.sources[i].name+(batch.sources[i].rev?'修订稿':'补交稿')+' →');
  put('next',r.ready?'查看汇总 ↓':'下一份待办 →');
  put('received','已收 '+(n-r.missing)+' / '+n);
  put('rules','模板 · '+batch.template.name+'  ›');
  put('status',batch.demo?'示例不保存，可直接试用':dirty?'有更改，关页前请保存':'工作保留在当前页');
  $('status').className=dirty?'dirty':'';
  $('reuse').hidden=batch.demo;$('save').hidden=batch.demo;$('roster').hidden=batch.demo;
  $('restore').hidden=!batch.demo;
  confirmExport.disabled=!r.ready;$('fieldsOnly').disabled=!r.ready;
  $('export').disabled=!r.ready||!confirmExport.checked;
  put('decision',r.ready?'共 '+r.size+' 行。'+($('fieldsOnly').checked?'按模板顺序仅导出原值，不含部门和行号等来源列。':'汇总含原值、来源与原行号，请妥善保管。'):'还需 '+(n-r.pass)+' 份通过。全部验收后再导出明细，避免漏掉整份来稿。');
}
function list(){
  const nav=$('filters'),items=$('departments');
  nav.replaceChildren();items.replaceChildren();
  for(const key of ['all','fix','missing','pass']){
    nav.append(mark(btn(stateName[key],()=>{filter=key;list();},'filter-'+key),filter===key));
  }
  const q=search.value.trim().toLowerCase();
  batch.sources.forEach((s,i)=>{
    const part=review.parts[i];
    if((filter!=='all'&&part.state!==filter)||!s.name.toLowerCase().includes(q))return;
    const card=mark(btn('',()=>{pick(i);if(innerWidth<761)$('sourceTitle').scrollIntoView();},'dept-'+i),i===current);
    const line=el('span',s.name);
    line.append(el('small',s.rev?'第 '+s.rev+' 稿 · '+s.size+' 行'+(part.errors.length?' · '+part.errors.length+' 行待改':'')+(s.late?' · 迟交':''):'尚未接收'));
    card.append(line,s.nil?el('span','零申报','badge pass'):badge(part.state));items.append(card);
  });
  if(!items.children.length)items.append(p('没有符合条件的部门。'));
}
function showMatches(row){
  const matches=row.locations;
  open('查找重复记录 · 共 '+matches.length+' 行');
  const host=el('div');
  body.append(info('仅供收表人核对。以下位置不会写入复核单。'),host);
  function show(start){
    const results=matches.slice(start,start+15).map(({i,line})=>{
      const target=batch.sources[i];
      const link=btn(current===i&&line===row.line?'当前行':'定位',()=>{
        close();filter='all';search.value='';pick(i);
        const position=review.parts[i].errors.findIndex(r=>r.line===line);
        page=Math.floor(position/10);rowsView();
        const focus=$('records').querySelectorAll('tbody tr')[position%10];
        focus.classList.add('located');focus.tabIndex=-1;focus.focus();
      });
      return [target.name,target.rev,target.sheet||'文本',line,groupCell(link)];
    });
    host.replaceChildren(table(['部门','稿次','工作表','原行号','位置'],results));
    if(matches.length>15){
      const back=btn('上一页',()=>show(start-15)),forward=btn('下一页',()=>show(start+15));
      back.disabled=start===0;forward.disabled=start+15>=matches.length;
      host.append(dock(back,el('small',(start+1)+'–'+Math.min(start+15,matches.length)+' / '+matches.length),forward));
    }
  }
  show(0);
}
function groupCell(node){const td=el('td');td.append(node);return td;}
function problemCell(row){
  const cell=el('td',row.problems.join(' / ')||'通过',row.problems.length?'problem':'');
  if(row.locations)cell.append(btn('查看重复位置 ›',()=>showMatches(row),'','locate'));
  return cell;
}
function rowsView(){
  const part=review.parts[current],records=$('records'),pager=$('pager');
  const rows=onlyErrors?part.errors:part.rows,show=$('reveal').checked,per=10;
  records.replaceChildren();pager.replaceChildren();
  put('errors','问题行 '+part.errors.length);put('all','全部 '+part.rows.length);
  mark($('errors'),onlyErrors);mark($('all'),!onlyErrors);
  $('errors').disabled=!part.errors.length;
  $('tabs').parentElement.hidden=part.state==='missing'||!!batch.sources[current].nil;
  if(batch.sources[current].nil){
    records.append(group('empty',p('本期已确认没有记录。收表清单保留该部门，汇总不增加空行。')));
    return;
  }
  if(part.state==='missing'){
    const placeholder=group('empty',p(batch.demo?'该组还未交表。依次接收示例稿件，体验最后一份补交。':'还没有这份来稿。可选 Excel、CSV、TSV 或直接粘贴表格。'));
    if(!batch.demo)placeholder.append(btn('接收此部门来稿',()=>importDialog(current),'receive','solid'));
    if(!batch.demo)placeholder.append(btn('登记零申报',nilDialog,'nil'));
    records.append(placeholder);
    return;
  }
  const result=rows.slice(page*per,(page+1)*per).map(row=>[
    String(row.line),problemCell(row),
    ...row.cells.map((v,j)=>el('td',v===''?'空':show?v:'•••',row.problemFields.includes(j)?'issue':''))
  ]);
  records.append(table(['原行号','检查结果',...batch.template.fields.map(f=>f.name)],result));
  const count=Math.ceil(rows.length/per);
  if(count>1){
    const prev=btn('上一页',()=>{page--;rowsView();}),next=btn('下一页',()=>{page++;rowsView();});
    prev.disabled=!page;next.disabled=page+1===count;
    pager.append(prev,el('small',(page+1)+' / '+count),next);
  }
}
function render(){
  overview();list();
  const s=batch.sources[current],part=review.parts[current];
  put('sourceTitle',s.name);put('state',stateName[part.state]);$('state').className='badge '+part.state;
  $('replace').hidden=batch.demo;put('replace',s.rev?'替换此稿':'接收来稿');
  $('history').hidden=!s.rev;$('report').hidden=part.state!=='fix';
  put('revision',s.rev?'第 '+s.rev+' 稿 · '+s.size+' 行 · '+(s.late?'迟交':'常规提交')+' · '+(s.sheet?'工作表「'+s.sheet+'」':'文本表格')+' · 第 '+s.headerLine+' 行表头':'尚未交表');
  if(s.nil){put('state','零申报');put('revision',s.late?'迟交':'常规提交');}
  $('mapping').hidden=!s.rev||!!s.nil;
  if(s.rev&&!s.nil){
    put('mapTitle','核对来源列　'+s.headers.filter(Boolean).length+' / '+s.headers.length+' 个字段已对应');
    $('mapBody').replaceChildren(table(['模板字段','原列','原表头'],batch.template.fields.map((f,j)=>[
      f.name,s.columns[j]?Receiving.column(s.columns[j]-1):'未选',s.headers[j]||'—'
    ])));
  }
  rowsView();
  put('tips',part.state==='fix'?'可将复核单交给本部门。只列原行列与原因，隐藏原值和其他部门信息。':
    part.state==='pass'?'该稿已通过。任一部门换稿，都会重新检查整批。':'');
}
function nilDialog(){
  const s=batch.sources[current];
  open(s.name+' · 零申报');
  const submit=btn('确认登记',()=>{
    const next=Intake.nil(batch,current,$('nilConfirmed').checked,$('nilLate').checked);
    close();setBatch(next,current,s.name+' · 零申报');
  },'recordNil','solid');
  submit.disabled=true;
  body.append(info('请先核对该部门的明确回复，并另存必要凭证。没有回复应保留为未交。',true),
    check('nilConfirmed','已收到该部门本期无记录的明确回复'),check('nilLate','标记迟交'),
    p('零申报会计入通过数，不增加明细行。可在稿件记录里撤回。'),dock(submit));
  $('nilConfirmed').onchange=()=>{submit.disabled=!$('nilConfirmed').checked;};
}
search.oninput=list;
$('errors').onclick=()=>{onlyErrors=true;page=0;rowsView();};
$('all').onclick=()=>{onlyErrors=false;page=0;rowsView();};
$('reveal').onchange=rowsView;
confirmExport.onchange=overview;
$('fieldsOnly').onchange=()=>{confirmExport.checked=false;overview();};
$('next').onclick=()=>{
  if(review.ready)return $('finish').scrollIntoView();
  const n=review.parts.length;
  for(let j=1;j<=n;j++){
    const i=(current+j)%n;
    if(review.parts[i].state!=='pass'){
      filter='all';search.value='';pick(i);
      $('dept-'+i).scrollIntoView({block:'nearest'});break;
    }
  }
};
$('repair').onclick=()=>{
  if(!batch.demo)return importDialog();
  const i=Intake.nextDemo(batch);
  if(i===null)return newBatch();
  const next=Intake.repair(batch),changes=effects(review,assess(next),i);
  setBatch(next,i,'已接收'+batch.sources[i].name+'第 '+next.sources[i].rev+' 稿。'+changes);
};
function effects(before,after,index){
  const changed=Receiving.impact(before,after,index);
  return changed.length?'其他部门也有变化　'+changed.map(({j,from,to})=>{
    const delta=from.errors.length===to.errors.length?'问题位置或原因有变化':
      stateName[from.state]+'（'+from.errors.length+' 行待改） → '+stateName[to.state]+'（'+to.errors.length+' 行待改）';
    return batch.sources[j].name+' '+delta;
  }).join('，'):'';
}
$('restore').onclick=()=>setBatch(Intake.demo(),1,'已重载虚构示例。');
$('replace').onclick=()=>importDialog(current);
$('report').onclick=()=>{
  const s=batch.sources[current],text=Intake.feedback(batch.sources,current,batch.template);
  open(s.name+' · 第 '+s.rev+' 稿复核单');
  body.append(p('以下是文件全部内容。列号对应来稿原位置，请核对收件人后自行转交。'),
    el('pre',text,'','reportPreview'),dock(btn('保存复核单 TXT',()=>{
      download('复核单-'+String(current+1).padStart(2,'0')+'-v'+s.rev+'.txt','\uFEFF'+text,'text/plain;charset=utf-8');
    },'saveReport','solid')));
};
$('register').onclick=()=>{
  open('收表清单 · 仅供汇总人使用');
  const rows=Receiving.checklist(batch,review);
  body.append(p('含批次名、部门和进度，不含来稿原值。不会发送提醒。'),table(rows[0].slice(1),rows.slice(1).map(row=>row.slice(1))),
    dock(btn('导出清单 Excel',()=>excel('收表清单.xlsx',rows),'saveList','solid')));
};
$('export').onclick=()=>{
  const plain=$('fieldsOnly').checked;
  try{excel(plain?'收齐-仅模板列.xlsx':'收齐-验收汇总.xlsx',Intake.sheet(batch,confirmExport.checked,plain));note('已生成汇总表。要继续保留各稿和收表记录，请另存进度。');}
  catch(e){note(e.message);}
};
$('history').onclick=()=>{
  const s=batch.sources[current];
  open(s.name+' · 稿件记录');
  body.append(table(['稿次','行数','工作表','表头行','标记'],s.history.map(r=>[r.rev,r.size,r.nil?'零申报':r.sheet||'文本',r.headerLine||'—',r.late?'迟交':'常规'])));
  if(batch.demo)return;
  const next=Intake.undo(batch,current);
  const r=assess(next),change=effects(review,r,current);
  body.append(info('撤回将移除第 '+s.rev+' 稿，本部门变为'+stateName[r.parts[current].state]+'。'+change,true),
    p('如果需要保留原稿，请先保存进度文件。'),dock(btn('撤回本次接收',()=>{
      if(!window.confirm('确定撤回本次接收并重新验收吗？'))return;
      close();setBatch(next,current,'已撤回 '+s.name+' 的第 '+s.rev+' 稿。'+change);
    },'undo','danger')));
};


$('roster').onclick=()=>{
  open('调整应交名单');
  const names=el('textarea','','','newNames'),original=batch.sources.map(s=>s.name).join('\n');
  names.rows=8;names.value=original;
  body.append(p('可以补充遗漏的部门，调整顺序，或移除未交部门。已接收稿件按部门原名保留。'),field('每行一个部门',names),
    dock(btn('更新名单',()=>{
      try{
        const next=Intake.roster(batch,names.value.split(/\r?\n/));
        const removed=batch.sources.filter(s=>!next.sources.some(t=>t.name===s.name));
        if(removed.length&&!window.confirm('以下未交部门将不再计入验收，确认移除？\n'+removed.map(s=>s.name).join('、')))return;
        const index=next.sources.findIndex(s=>s.name===batch.sources[current].name);
        close();setBatch(next,Math.max(0,index),'已按新名单重新验收。请按新顺序核对部门和复核单。');
      }catch(e){warn(e.message);}
    },'updateRoster','solid')));
  guard=()=>names.value===original||window.confirm('放弃此次名单编辑吗？');
};
function newBatch(reuse=false){
  open(reuse?'复用模板与部门 · 开始新一批':'新建收表批次',true);
  const title=input('title'),names=el('textarea','','','names'),holder=el('div');
  title.maxLength=40;title.placeholder='例如　市集领用';
  names.rows=3;names.placeholder='东区\n西区';
  const initial=reuse?batch.sources.map(s=>s.name).join('\n'):'';
  names.value=initial;
  const create=btn('开始收表',()=>{
    try{
      const next=Intake.batch(title.value,names.value.split(/\r?\n/),editor.get());
      if(!mayReplace())return;
      close();setBatch(next,0,'已建立空批次。可直接导入多份来稿，也可以先从「模板」导出空白 Excel。');
    }catch(e){warn(e.message);}
  },'create','solid');
  body.append(p(reuse?'只复用规则和部门名单，不带入原始数据。请先保存上一批进度。':'先列出应该交表的部门、班级或小组。每行一个，最多 100 个。'),
    group('split',field('批次名称',title),field('应交部门',names)),holder,dock(el('small','开始后可复用模板另开一批'),create));
  const editor=TemplateEditor.mount(holder,reuse?batch.template:Intake.template(),{save:download,error:warn,workbook});
  guard=()=>!(title.value||names.value!==initial||editor.dirty())||window.confirm('放弃本次尚未使用的批次设置吗？');
  title.focus();
}
$('newBatch').onclick=()=>newBatch();
$('reuse').onclick=()=>newBatch(true);
$('rules').onclick=()=>{
  const t=batch.template;
  open('验收模板 · '+t.name,true);
  const scope=t.scope==='none'?'不查重':(t.scope==='all'?'全批次':'各部门内部')+'按「'+t.keys.map(k=>t.fields[k].name).join(' + ')+'」查重';
  body.append(info(scope),table(['字段','类型','必填','接受的别名','范围或选项'],t.fields.map(f=>[
    f.name,types[f.type],f.required?'是':'否',f.aliases.join('、')||'—',
    f.options?.join('、')||(f.min!==undefined||f.max!==undefined?(f.min??'不限')+' 至 '+(f.max??'不限'):'—')
  ])),p('空表和规则文件可能含字段、范围或选项，分享前请检查是否有敏感内容。修改模板需另开一批，已收稿件保持原规则。'),
  dock(btn('导出空表 Excel',()=>download('收齐-空白模板.xlsx',workbook([t.fields.map(f=>f.name)],t),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),'emptyBook'),
    btn('保存规则 JSON',()=>download('收齐-模板.json',TemplateEditor.encode(t),'application/json;charset=utf-8'),'exportRules'),
    btn('以此新建批次',()=>newBatch(!batch.demo),'clone','solid')));
};
$('help').onclick=()=>{
  open('快速上手');
  for(const [h,s] of [
    ['1　新建批次，列齐应交部门','选择物资、报名或库存模板，或粘贴一行表头后逐列设置。复用本批可沿用部门和规则，清空来稿。'],
    ['2　逐份预览后接收','可多选 .xlsx、CSV 或 TSV。文件主名与部门一致时建议归属。一个文件一次选一张表，检查表头、列对应和忽略项。旧版 .xls 请先另存为 .xlsx。公式请在副本中粘贴为值。'],
    ['3　核对问题，换稿后复查','问题行对应原行号。复核单只给本部门，不包含原值。替换后重新验收所有部门，可在稿件记录中撤回上一次接收。'],
    ['4　离开前另存进度','关闭页面不会自动保存。进度含名单、模板和每次接收的原值，可设置口令。恢复时选 .shouqi 文件。只打开可信文件，并按本单位要求保管。'],
    ['5　汇总与隐私','验收只检查已设规则。全批通过后核对并导出文本型 Excel。隐藏原值仅遮挡屏幕内容，清单和汇总含部门信息。工具不发送通知，不联网收集来稿。']
  ])body.append(el('h3',h),p(s));
  body.append(dock(btn('打开虚构示例',()=>{
    if(mayReplace()){close();setBatch(Intake.demo(),1,'已打开示例。');}
  }),btn('知道了',close,'','solid')));
};
$('save').onclick=()=>{
  const id=open('保存本批进度');
  const password=input('password','password'),again=input('again','password');
  password.autocomplete=again.autocomplete='new-password';
  password.maxLength=again.maxLength=256;
  const fields=group('split',field('设置口令 · 至少 10 个字符',password),field('再次输入',again));
  const caution=info('忘记口令将无法找回。请另行保管口令，不要使用登录密码。',true);
  const protect=check('lock','使用口令保护这份文件（推荐）');
  const write=btn('生成进度文件',async()=>{
    const lock=$('lock').checked;
    if(lock&&(!password.value||password.value!==again.value))return warn('请输入并核对两次口令。');
    write.disabled=true;warn('');
    try{
      const data=await ProgressFile.save(batch,current,lock?password.value:'');
      if(id!==session)return;
      const stamp=new Date().toISOString().slice(0,19).replace(/[-:]/g,'').replace('T','-');
      download('收齐-'+stamp+'Z.shouqi',data);
      password.value=again.value='';
      body.replaceChildren(info('已生成'+(lock?'口令保护的':'未加密的')+'进度文件。请检查浏览器下载记录，确认文件已保存。'),
        p('点「已确认保存」后才会清除未保存提醒。若下载被取消，关闭此窗口再保存一次。'),
        dock(btn('已确认保存',()=>{dirty=false;close();overview();note('进度已标记为保存。下一次可用「恢复进度」继续工作。');},'saved','solid')));
    }catch(e){if(id===session){warn(e.message);write.disabled=false;}}
  },'write','solid');
  body.append(p(batch.title+' · '+batch.sources.length+' 个部门 · '+batch.sources.reduce((n,s)=>n+s.rev,0)+' 份稿件（含历史）'),
    info('进度文件包含模板、部门和已接收的各版原值。请勿把它当作空白模板或复核单发给别人。'),
    protect,fields,caution,dock(write));
  $('lock').checked=true;
  $('lock').onchange=()=>{
    const lock=$('lock').checked;
    fields.hidden=!lock;password.value=again.value='';
    caution.textContent=lock?'忘记口令将无法找回。请妥善保管口令。':'文件将以明文保存，任何拿到它的人都可读取内容。';
    put('write',lock?'生成进度文件':'确认保存明文文件');
  };
};
$('resume').onclick=()=>{
  const id=open('从本机恢复进度'),file=input('archive','file'),panel=el('div');
  file.accept='.shouqi';
  body.append(p('选取之前保存的 .shouqi 文件。预览并确认后才会替换当前批次。'),file,panel);
  let attempt=0;
  file.onchange=async()=>{
    const turn=++attempt,valid=()=>session===id&&turn===attempt;
    panel.replaceChildren();warn('');
    const source=file.files[0];
    if(!source)return;
    try{
      if(source.size>ProgressFile.maxBytes)throw Error('进度文件超过 96 MiB。');
      const data=new Uint8Array(await source.arrayBuffer());
      if(!valid())return;
      const locked=ProgressFile.encrypted(data);
      const secret=input('secret','password');
      secret.maxLength=256;
      const read=btn('解锁并检查',verify,'unlock','solid');
      async function verify(){
        warn('');read.disabled=true;
        try{
          const saved=await ProgressFile.open(data,secret.value);
          if(!valid())return;
          const {batch:b,review:r,savedAt}=saved;
          secret.value='';
          panel.replaceChildren(el('h3',b.title),p(new Date(savedAt).toLocaleString()+' · '+b.template.name+' · '+(locked?'口令保护':'明文进度')),
            info('已重新验收 '+b.sources.length+' 个部门，'+r.pass+' 份通过，'+r.missing+' 份未交，'+r.bad+' 行待改。'),
            p('恢复后会回到「'+b.sources[saved.current].name+'」，默认隐藏原值。'),
            dock(btn('确认恢复此批次',()=>{
              if(!mayReplace())return;
              close();setBatch(b,saved.current,'已从文件恢复，并按原模板重新检查全批来稿。',false);
            },'load','solid')));
        }catch(e){if(valid())warn(e.message);}
        finally{read.disabled=false;}
      }
      if(locked)panel.append(field('进度文件口令',secret),dock(read));
      else await verify();
    }catch(e){if(valid())warn(e.message);}
  };
};


function importDialog(fixed=-1){
  const id=open('接收来稿',true),files=input('file','file'),raw=el('textarea','','','raw');
  files.accept='.xlsx,.csv,.tsv';files.multiple=true;
  raw.rows=5;raw.placeholder='把含一行表头的区域粘贴到这里';
  const parse=btn('检查粘贴内容',()=>{
    try{const table=Intake.read(raw.value);start([{table,name:'粘贴的表格'}]);}
    catch(e){warn(e.message);}
  },'parse','solid');
  const paste=el('details');paste.append(el('summary','或直接粘贴 CSV / TSV 表格'),field('含表头的内容',raw),parse);
  body.append(p('可多选文件，逐份确认部门和列对应。每次从一份工作簿接收一张表。'),
    field('Excel 工作簿 (.xlsx) 或文本表格 (.csv / .tsv)',files),paste,
    info('按文件名建议部门，不会自动接收。已接收的来稿会留在当前页面，请在退出前保存进度。'));
  guard=()=>!raw.value||window.confirm('放弃尚未接收的粘贴内容吗？');
  files.onchange=()=>{
    if(!files.files.length)return;
    if(files.files.length>100){files.value='';return warn('一次最多选择 100 个文件。');}
    if(raw.value&&!window.confirm('改用文件导入，将清空粘贴内容，确定继续吗？')){files.value='';return;}
    start(Array.from(files.files));
  };
  function start(queue){
    const receipts=[];
    let cursor=0,epoch=0;
    reading=true;
    guard=()=>window.confirm('结束此次导入？尚未接收的 '+(queue.length-cursor)+' 份不会加入。之前确认的稿件仍在当前页面中。');
    function advance(label,received){
      receipts.push({name:queue[cursor].name,label,received});
      cursor++;
      if(cursor<queue.length)return dispatch();
      const count=receipts.filter(r=>r.received).length;
      reading=false;
      if(queue.length===1&&count===1){close();return;}
      open('来稿处理完毕',true);
      body.append(info('接收 '+count+' 份，跳过 '+(queue.length-count)+' 份。'+(count?'请保存进度文件。':'')),
        table(['本次文件','处理结果'],receipts.map(r=>[r.name,r.label])),dock(btn('返回验收台',close,'done','solid')));
    }
    async function dispatch(){
      const turn=++epoch,active=()=>session===id&&turn===epoch;
      const file=queue[cursor],ext=file.name.split('.').pop().toLowerCase();
      const proposed=Receiving.match(file.name,batch.sources);
      const conflict=fixed>=0&&proposed>=0&&fixed!==proposed;
      const auto=conflict?-1:proposed>=0?proposed:queue.length===1?fixed:-1;
      const dept=choose('department',[[-1,'请选择部门'],...batch.sources.map((s,i)=>[i,s.name+(s.rev?'　已有 '+s.rev+' 稿':'')])],auto);
      const late=check('late','标记迟交'),controls=el('div'),view=el('div'),mapping=el('div'),approval=el('div');
      const submit=btn('确认接收',()=>{},'submit','solid');
      const skip=btn('跳过这份',()=>advance('已跳过',false),'skip');
      submit.disabled=true;warn('');modal.scrollTop=0;
      put('heading','核对来稿　'+(cursor+1)+' / '+queue.length);
      const visible=check('showPreview','显示原值与未识别表头');
      body.replaceChildren(el('h3',file.name),field('接收部门'+(proposed>=0&&!conflict?' · 按文件名建议，请核实':''),dept),
        group('row',late,visible),controls,view,mapping,approval,dock(skip,submit));
      if(conflict)body.children[1].before(info('当前部门是「'+batch.sources[fixed].name+'」，文件名却对应「'+batch.sources[proposed].name+'」。请核准后手动选择。',true));
      const canonical=s=>s.normalize('NFKC').trim().toLowerCase();
      const known=new Set(batch.template.fields.flatMap(f=>[f.name,...f.aliases]).map(canonical));
      const heading=h=>$('showPreview').checked||known.has(canonical(h))?h:'未识别列';
      let source=null,selectors=[],refresh=()=>{},sheet='',warnings=[],readingVersion=0;
      function clear(){
        source=null;selectors=[];view.replaceChildren();mapping.replaceChildren();
        approval.replaceChildren();submit.disabled=true;warn('');refresh=()=>{};
      }
      function problem(e){approval.replaceChildren(info(e.message,true));submit.disabled=true;}
      function preview(heads,rows,chosen=[]){
        const t=table(heads,rows.map(r=>[r.line,...r.cells.map(v=>
          $('showPreview').checked||(chosen.includes(r.line)&&known.has(canonical(v)))?(v.length>120?v.slice(0,120)+'…':v):v?'•••':'')]),'preview');
        Array.from(t.firstChild.tBodies[0].rows).forEach((tr,i)=>{
          if(chosen.includes(rows[i].line))tr.className='chosen';
        });
        return t;
      }
      function bind(data){
        source=data;
        const guessed=Intake.guess(data,batch.template);
        mapping.append(el('h3','列对应 · '+data.rows.length+' 行来稿'));
        selectors=batch.template.fields.map((f,j)=>{
          const available=data.headers.flatMap((h,c)=>data.blank?.includes(c)?[]:[[c,Receiving.column(c)+' · '+heading(h)]]);
          const menu=choose('column-'+j,[[-1,f.required?'请指定来源列':'不接收此字段'],...available],guessed[j]);
          const l=el('label',f.name+(f.required?' *':'')+' · '+types[f.type],'mapping');l.append(menu);
          menu.onchange=inspect;mapping.append(l);
          return menu;
        });
        inspect();
      }
      function inspect(){
        if(!source||!selectors.length)return;
        submit.disabled=true;approval.replaceChildren();warn('');
        const index=Number(dept.value);
        if(index<0){approval.append(info('请先在上方指定这份来稿属于哪个部门。',true));return;}
        try{
          const indices=selectors.map(s=>Number(s.value)),s=batch.sources[index];
          const next=Intake.submit(batch,index,source,indices,$('late').checked,{sheet,headerLine:source.headerLine});
          const result=assess(next),part=result.parts[index],peer=effects(review,result,index);
          const omitted=source.headers.flatMap((h,c)=>!indices.includes(c)&&!source.blank?.includes(c)?[Receiving.column(c)+' · '+heading(h)]:[]);
          const dropped=batch.template.fields.filter((_,i)=>indices[i]<0);
          const alerts=[...warnings];
          if(omitted.length)alerts.push('不会接收原列　'+omitted.join('、'));
          if(dropped.length)alerts.push('以下模板列将留空　'+dropped.map(f=>f.name).join('、'));
          if(s.rev){
            const diff=Receiving.compare(s.rows,next.sources[index].rows);
            alerts.push('将替换第 '+s.rev+' 稿。相同行 '+diff.same+' 条，仅旧稿 '+diff.old+' 条，仅新稿 '+diff.fresh+' 条。修改一行会在两侧各计一次。');
          }
          approval.append(info(s.name+' · 第 '+(s.rev+1)+' 稿　'+part.rows.length+' 行中 '+part.errors.length+' 行待改。接收后全批 '+result.pass+' / '+next.sources.length+' 份通过。',!!part.errors.length));
          if(part.errors.length)approval.append(p(part.errors.slice(0,3).map(r=>'第 '+r.line+' 行　'+r.problems.join('、')).join('　')+(part.errors.length>3?' …':'')));
          if(peer)alerts.push(peer);
          if(alerts.length){
            const list=el('ul');alerts.forEach(a=>list.append(el('li',a)));
            const box=group('caution',list,check('ack','已核对上述提示，确认按此范围接收'));
            approval.append(box);
            $('ack').onchange=()=>{submit.disabled=!$('ack').checked;};
          }else submit.disabled=false;
          submit.textContent='接收'+s.name+'第 '+(s.rev+1)+' 稿'+(cursor+1<queue.length?' →':'');
          submit.onclick=()=>{
            if(!active()||submit.disabled||(alerts.length&&!$('ack')?.checked))return;
            submit.disabled=true;
            setBatch(next,index,'已接收 '+s.name+' 第 '+(s.rev+1)+' 稿，'+part.errors.length+' 行待改。'+peer);
            advance(s.name+' · 第 '+(s.rev+1)+' 稿 · 接收时'+stateName[part.state],true);
          };
        }catch(e){problem(e);}
      }
      dept.onchange=()=>{$('late').checked=false;inspect();};
      $('late').onchange=inspect;
      $('showPreview').onchange=()=>{
        refresh();
        if(!source||!selectors.length)return;
        for(const menu of selectors)for(const option of menu.options){
          const c=Number(option.value);
          if(c>=0)option.textContent=Receiving.column(c)+' · '+heading(source.headers[c]);
        }
        inspect();
      };
      function showText(data){
        refresh=()=>view.replaceChildren(p('前 3 行 · 仅预览'),preview(['原行号',...data.headers.map(heading)],data.rows.slice(0,3)));
        refresh();bind(data);
      }
      try{
        if(file.table)return showText(file.table);
        if(['csv','tsv'].includes(ext)){
          if(file.size>8*1024*1024)throw Error('文本文件不能超过 8 MiB。');
          const bytes=await file.arrayBuffer();
          if(!active())return;
          const encoding=choose('encoding',[['utf-8','UTF-8'],['gb18030','GB18030 / GBK']],'utf-8');
          const separator=choose('separator',[['auto','自动 · 逗号或制表符'],['csv','逗号 ,'],['tsv','制表符 Tab'],['semicolon','分号 ;']],ext==='tsv'?'tsv':'auto');
          controls.append(group('split',field('文本编码',encoding),field('列分隔符',separator)));
          separator.onchange=encoding.onchange=()=>{
            clear();
            try{showText(Intake.read(Receiving.decode(bytes,encoding.value),separator.value));}
            catch(e){problem(e);}
          };
          return encoding.onchange();
        }
        if(ext!=='xlsx')throw Error('只接收 .xlsx、.csv 或 .tsv。旧版 Excel 请先另存为 .xlsx 文件。');
        view.append(p('正在读取工作簿…'));
        const book=await ExcelReader.open(file);
        if(!active())return;
        const sheetSelect=choose('sheet',book.sheets.map((s,i)=>[i,s.name+(s.hidden?'（隐藏）':'')]),Math.max(0,book.sheets.findIndex(s=>!s.hidden)));
        const chooseHeader=el('div');
        controls.append(field('工作表 · 共 '+book.sheets.length+' 张，本次只接收所选表',sheetSelect),chooseHeader);
        sheetSelect.onchange=async()=>{
          const ticket=++readingVersion,selected=Number(sheetSelect.value);
          const currentRead=()=>active()&&ticket===readingVersion;
          clear();chooseHeader.replaceChildren();view.append(p('正在检查工作表…'));
          try{
            const read=await book.read(selected);
            if(!currentRead())return;
            sheet=book.sheets[selected].name;
            const header=input('headerLine','number',String(Receiving.suggest(read.rows,batch.template)));
            header.min='1';header.max='1048576';
            const two=check('two','连续两行作为双层表头');
            chooseHeader.replaceChildren(group('split',field('表头起始行 · 按 Excel 原行号',header),two));
            function arrange(){
              clear();
              const line=Number(header.value),double=$('two').checked;
              const start=Math.max(0,read.rows.findIndex(r=>r.line===line)-2);
              const chosen=double?[line,line+1]:[line];
              refresh=()=>view.replaceChildren(p('绿色行为所选表头，附近最多预览 6 行。请确认上方没有遗漏的记录。'),
                preview(['原行号',...read.rows[0].cells.map((_,i)=>Receiving.column(i))],read.rows.slice(start,start+6),chosen));
              refresh();
              try{
                const data=Receiving.excel(read.rows,line,double);
                warnings=read.warnings.slice();
                if(data.above)warnings.push('表头上方有 '+data.above+' 个有值行，已略过。');
                if(double)warnings.push('按上层标题向右延用、上下层拼接生成列名，请核对对应关系。');
                bind(data);
              }catch(e){problem(e);}
            }
            header.oninput=arrange;$('two').onchange=arrange;arrange();
          }catch(e){if(currentRead()){clear();problem(e);}}
        };
        sheetSelect.onchange();
      }catch(e){if(active()){clear();problem(e);}}
    }
    dispatch();
  }
}
const language=btn(isEnglish?'中文':'English',()=>{
  const steps=batch.demo?batch.sources.reduce((n,s)=>n+s.rev,0)-4:null;
  switchLanguage(!isEnglish,{steps,batch:batch.demo?null:batch,current,dirty,fieldsOnly:$('fieldsOnly').checked});
},'language');
document.querySelector('.private').after(language);
if(previous){
  let next=previous.batch;
  if(!next){
    next=Intake.demo();
    for(let n=0;n<previous.steps;n++)next=Intake.repair(next);
  }
  setBatch(next,previous.current,'',previous.dirty);
  $('fieldsOnly').checked=!!previous.fieldsOnly;
  overview();
}else{
  $('reveal').checked=batch.demo;
  render();
}
})();
