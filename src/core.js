'use strict';
const Intake=(()=>{
  const parse=typeof module==='undefined'?parseTable:require('./parser').parseTable;
  const standard={
    name:'物资领用',
    fields:[
      {name:'领用单号',type:'id',required:true,aliases:['单号','编号','领用编号','id']},
      {name:'物资名称',type:'text',required:true,aliases:['物资','品名','名称','item']},
      {name:'数量',type:'integer',required:true,aliases:['件数','申请数量','qty'],min:1,max:99999}
    ],
    keys:[0],scope:'all'
  };
  const fields=Object.freeze(standard.fields.map(f=>f.name));
  const fail=s=>{throw Error(s);};
  const unsafe=/[\x00-\x1f\x7f-\x9f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufffe\uffff\ud800-\udfff]/u;
  const normalize=s=>s.normalize('NFKC').trim().toLowerCase();
  function checkObject(obj,keys,where){
    if(!obj||typeof obj!=='object'||Array.isArray(obj)||Object.keys(obj).some(k=>!keys.includes(k)))
      fail(where+'结构不正确，请检查是否有未知属性。');
  }
  function label(s,max,where){
    if(typeof s!=='string'||unsafe.test(s)||!s.trim()||s.trim().length>max)
      fail(where+'需要 1–'+max+' 字，不能含控制字符。');
    return s.trim();
  }
  function template(raw=standard){
    checkObject(raw,['name','fields','keys','scope'],'模板');
    const name=label(raw.name,40,'模板名');
    const {scope,keys}=raw;
    if(!Array.isArray(raw.fields)||!raw.fields.length||raw.fields.length>30)
      fail('模板需要 1–30 个字段。');
    const claimed=new Set();
    function register(s,max,where){
      const value=label(s,max,where),key=normalize(value);
      if(claimed.has(key))fail(where+'与其他字段名或别名重复。');
      claimed.add(key);
      return value;
    }
    const fields=Array.from(raw.fields,(input,i)=>{
      const loc='第 '+(i+1)+' 个字段';
      checkObject(input,['name','type','required','aliases','min','max','options'],loc);
      const name=register(input.name,40,loc+'的名称');
      const {type,required,aliases=[]}=input;
      if(!['id','text','date','enum','integer','decimal'].includes(type)||typeof required!=='boolean')
        fail(loc+'需要有效的类型和必填设置。');
      if(!Array.isArray(aliases)||aliases.length>20)fail(loc+'最多 20 个别名。');
      const field={name,type,required,aliases:Array.from(aliases,a=>register(a,50,loc+'的别名'))};
      for(const bound of ['min','max']){
        const v=input[bound];
        if(v===undefined)continue;
        if(!['integer','decimal'].includes(type)||!Number.isFinite(v)||
          Math.abs(v)>Number.MAX_SAFE_INTEGER||(type==='integer'&&!Number.isSafeInteger(v)))
          fail(loc+'的上下限须与数值类型相符且在安全范围内。');
        field[bound]=v;
      }
      if(field.min>field.max)fail(loc+'的最小值不能超过最大值。');
      if(type==='enum'){
        if(!Array.isArray(input.options)||!input.options.length||input.options.length>100)
          fail(loc+'需要 1–100 个选项。');
        field.options=Array.from(input.options,x=>label(x,100,loc+'的选项'));
        if(new Set(field.options).size!==field.options.length)fail(loc+'的选项不能重复。');
      }else if(input.options!==undefined)fail(loc+'仅枚举类型可设选项。');
      return field;
    });
    if(!['all','source','none'].includes(scope)||!Array.isArray(keys)||keys.length>fields.length||
       (scope==='none')!==(keys.length===0)||new Set(keys).size!==keys.length||
       Array.from(keys).some(k=>!Number.isInteger(k)||!fields[k]?.required))
      fail('查重需要选择不同的必填字段作为唯一键，关闭查重时请清空唯一键。');
    return {name,fields,keys:keys.slice(),scope};
  }

  function sourceState(name,history){
    const current=history.at(-1)||
      {rev:0,size:0,late:false,rows:[],headers:[],columns:[],sheet:'',headerLine:1};
    return {...current,name,history};
  }
  function batch(title,names,schema=standard){
    title=label(title,40,'批次名');
    if(!Array.isArray(names)||Array.from(names).some(n=>typeof n!=='string'))fail('请填写部门清单。');
    names=names.filter(n=>n.trim()).map(n=>label(n,40,'部门名'));
    if(!names.length||names.length>100)fail('请填写 1–100 个部门，每行一个。');
    if(new Set(names.map(normalize)).size!==names.length)fail('部门名称重复，请用唯一的名称。');
    return {title,demo:false,template:template(schema),sources:names.map(n=>sourceState(n,[]))};
  }

  function roster(b,names){
    if(b.demo)fail('示例不调整部门。');
    const next=batch(b.title,names,b.template);
    const picked=new Set(next.sources.map(s=>s.name));
    if(b.sources.some(s=>s.rev&&!picked.has(s.name)))
      fail('已收稿的部门不能改名或删除。请保留原名，或先核对并撤回其全部来稿。');
    const existing=new Map(b.sources.map(s=>[s.name,s]));
    return {...next,sources:next.sources.map(s=>existing.get(s.name)??s)};
  }
  function checkHeaders(headers){
    if(!Array.isArray(headers)||!headers.length||headers.length>100)fail('原表需要 1–100 列。');
    const labels=Array.from(headers,h=>label(h,100,'原表表头'));
    if(new Set(labels).size!==labels.length)fail('表头不能重名。');
    return labels;
  }
  function checkSize(rows){
    if(!Array.isArray(rows)||!rows.length||rows.length>20000)fail('每份表需要 1–20,000 条记录。');
  }
  function read(raw,format='auto'){
    if(typeof raw!=='string')fail('请先输入表格。');
    let table;
    try {table=parse(raw,format);}
    catch(e){
      const msg={
        empty:'请先输入表格。',width:'与表头列数不同，请补全空格位。',quote:'引号未配对，请检查源表。',
        blankHeader:'表头不能留空。',duplicateHeader:'表头不能重名。',nul:'请使用 UTF-8 文本表格。',
        tooLong:'文本表格最多 200 万字符。',tooManyColumns:'原表最多 100 列。',
        tooManyRows:'每份表最多 20,000 条记录。',tooManyCells:'文本表格含表头最多 25 万格。'
      };
      fail((e.line?'第 '+e.line+' 行 · ':'')+(msg[e.code]||'表格过大或格式不受支持。'));
    }
    checkHeaders(table.headers);
    checkSize(table.rows);
    // Empty leading lines belong to the source, including CRLF and pre-BOM data.
    const prefix=raw.replace(/^\uFEFF/,'').match(/^[\r\n]*/)[0];
    table.headerLine=1+prefix.replace(/\r\n?/g,'\n').length;
    return table;
  }
  function guess(table,schema=standard){
    const headers=checkHeaders(table.headers).map(normalize);
    return template(schema).fields.map(f=>{
      const matches=new Set([f.name,...f.aliases].map(normalize));
      const found=headers.map((h,i)=>matches.has(h)?i:-1).filter(i=>i>=0);
      return found.length===1?found[0]:-1;
    });
  }

  // Compare exact multisets. Sorting a submission, renaming columns or changing
  // the source sheet cannot bypass duplicate detection. Keep row multiplicity.
  function sameData(a,b){
    if(a.length!==b.length)return false;
    const counts=new Map();
    for(const row of a){
      const key=JSON.stringify(row.cells);
      counts.set(key,(counts.get(key)||0)+1);
    }
    for(const row of b){
      const key=JSON.stringify(row.cells),n=counts.get(key);
      if(!n)return false;
      counts.set(key,n-1);
    }
    return true;
  }

  const origins=['批次','来源部门','接收稿次','提交标记','原工作表','原行号'];
  function sheetHeaders(schema){
    const names=schema.fields.map(f=>f.name);
    const used=new Set(names.map(normalize));
    const meta=origins.map(h=>{
      while(used.has(normalize(h)))h='来源·'+h;
      used.add(normalize(h));
      return h;
    });
    return [...meta,...names];
  }
  // Stats are derived only from immutable, checked snapshots. Do not trust
  // counters supplied by a saved file or persist extra copies of row data.
  const stats=new WeakMap();
  function measure(snapshot){
    const existing=stats.get(snapshot);
    if(existing)return existing;
    let chars=0,lineChars=0;
    for(const row of snapshot.rows){
      lineChars+=String(row.line).length;
      for(const cell of row.cells)chars+=cell.length;
    }
    const values={chars,lineChars};
    if(Object.isFrozen(snapshot))stats.set(snapshot,values);
    return values;
  }
  function checkBudget(b){
    const headers=sheetHeaders(b.template);
    // Reserve bilingual metadata labels and collision prefixes in either UI.
    let exportCells=headers.length,exportChars=384+headers.slice(origins.length).join('').length;
    let totalRows=0,totalChars=0;
    for(const s of b.sources){
      let maxCells=0,maxChars=0;
      for(const v of s.history){
        const {chars,lineChars}=measure(v);
        totalRows+=v.size;
        totalChars+=chars;
        const repeated=b.title.length+s.name.length+String(v.rev).length+7+v.sheet.length;
        maxCells=Math.max(maxCells,v.size*headers.length);
        maxChars=Math.max(maxChars,chars+lineChars+v.size*repeated);
      }
      // Any single-source undo must remain exportable, regardless of replay order.
      exportCells+=maxCells;
      exportChars+=maxChars;
    }
    if(totalRows>200000||totalRows*b.template.fields.length>1200000||totalChars>12000000)
      fail('含历史稿每批最多 20 万条、120 万个映射单元格、1200 万个单元格字符，请分批收表。');
    if(exportCells>1000000||exportChars>8000000)
      fail('为保证撤回后仍能汇总，按各部门最大稿预留后含来源列最多 100 万格、800 万字符，请分批收表。');
  }
  function checkIndex(b,i){
    if(!Number.isInteger(i)||!b.sources[i])fail('请选择一个有效的部门。');
  }
  function update(b,i,history){
    const sources=b.sources.slice();
    sources[i]=sourceState(sources[i].name,history);
    return {...b,sources};
  }
  function checkLine(n){
    if(!Number.isInteger(n)||n<1||n>2000001)fail('原始行号超出范围。');
  }
  function checkMapping(indices,schema,width){
    if(!Array.isArray(indices)||indices.length!==schema.fields.length||
       Array.from(indices).some((c,j)=>!Number.isInteger(c)||c>=width||c<(schema.fields[j].required?0:-1)))
      fail('请为各字段选取不同的来源列，必填字段不能跳过。');
    const mapped=indices.filter(i=>i!==-1);
    if(!mapped.length||new Set(mapped).size!==mapped.length)fail('请选取至少一列，字段应对应不同的来源列。');
  }
  function submit(b,i,table,indices,late=false,meta={}){
    checkIndex(b,i);
    const labels=checkHeaders(table.headers);
    checkSize(table.rows);
    checkMapping(indices,b.template,labels.length);
    const sheet=meta.sheet??'',headerLine=meta.headerLine??table.headerLine??1;
    const snapshot={
      rev:b.sources[i].rev+1,size:table.rows.length,late,sheet,headerLine,
      headers:indices.map(c=>c===-1?'':labels[c]),columns:indices.map(c=>c+1),
      rows:Array.from(table.rows,row=>{
        if(!Array.isArray(row?.cells)||row.cells.length!==labels.length)
          fail('原表行宽与表头不符，请核对数据。');
        return {line:row.line,cells:indices.map(c=>c===-1?'':row.cells[c])};
      })
    };
    return replay(b,i,snapshot);
  }

  // Only a confirmed, previously missing team may file a nil return.
  // Never infer this from a blank sheet or replace a real submission with it.
  function nil(b,i,confirmed,late=false){
    checkIndex(b,i);
    if(confirmed!==true||b.sources[i].rev||b.demo||typeof late!=='boolean')
      fail('仅未交部门可在确认后记为零申报。');
    const empty=Object.freeze([]);
    const record=Object.freeze({nil:true,rev:1,size:0,rows:empty,columns:empty,headers:empty,sheet:'',headerLine:0,late});
    return update(b,i,[record]);
  }
  function replay(b,i,snapshot){
    checkIndex(b,i);
    const previous=b.sources[i],rev=previous.rev+1;
    if(rev>8)fail('每个部门最多接收 8 稿。');
    if(snapshot?.nil===true){
      checkObject(snapshot,['nil','rev','size','late','sheet','headerLine','columns','headers','rows'],'稿件');
      if(snapshot.rev!==1||snapshot.size!==0||snapshot.sheet!==''||snapshot.headerLine!==0||
         typeof snapshot.late!=='boolean'||[snapshot.columns,snapshot.headers,snapshot.rows].some(a=>!Array.isArray(a)||a.length))
        fail('零申报记录有误。');
      return nil(b,i,true,snapshot.late);
    }
    checkObject(snapshot,['rev','size','late','sheet','headerLine','columns','headers','rows'],'稿件');
    const {late,sheet,headerLine,columns,headers,rows}=snapshot;
    checkSize(rows);
    checkLine(headerLine);
    if(snapshot.rev!==rev||snapshot.size!==rows.length||typeof late!=='boolean'||
       typeof sheet!=='string'||sheet.length>31||unsafe.test(sheet))
      fail('稿次、行数、迟交标记或工作表名称不正确。');
    if(!Array.isArray(columns)||!Array.isArray(headers)||headers.length!==columns.length||
       Array.from(columns).some(c=>!Number.isInteger(c)))fail('来源列格式不正确。');
    checkMapping(columns.map(c=>c-1),b.template,100);
    const mapped=[];
    for(let j=0;j<headers.length;j++){
      const h=headers[j];
      if(columns[j]===0?h!=='':label(h,100,'原表表头')!==h)fail('原表表头与映射不匹配。');
      if(columns[j]!==0)mapped.push(h);
    }
    checkHeaders(mapped);
    let last=headerLine;
    const records=Array.from(rows,row=>{
      checkObject(row,['line','cells'],'记录');
      const {line,cells}=row;
      checkLine(line);
      if(line<=last||!Array.isArray(cells)||cells.length!==columns.length)
        fail('原始行号须递增且在表头之后，每条记录须与字段数相符。');
      last=line;
      for(let j=0;j<cells.length;j++){
        if(typeof cells[j]!=='string'||cells[j].length>32767||(!columns[j]&&cells[j]!==''))
          fail('第 '+line+' 行单元格格式异常、含跳过字段的内容或长度超过 32,767 字。');
      }
      return Object.freeze({line,cells:Object.freeze(cells.slice())});
    });
    for(const v of previous.history){
      if(sameData(v.rows,records))fail(v.rev===previous.rev?'与当前稿完全相同，未重复计入。':'与已被替换的第 '+v.rev+' 稿相同，已拦截回退。');
    }
    const current=Object.freeze({rev,size:records.length,late,sheet,headerLine,
      headers:Object.freeze(headers.slice()),columns:Object.freeze(columns.slice()),rows:Object.freeze(records)});
    const next=update(b,i,[...previous.history,current]);
    checkBudget(next);
    return next;
  }
  function undo(b,i){
    checkIndex(b,i);
    const history=b.sources[i].history;
    if(!history.length)fail('当前部门没有可撤回的稿件。');
    return update(b,i,history.slice(0,-1));
  }

  // Match Gregorian dates directly. Date.parse normalizes e.g. 31 April.
  function validDate(text){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(text))return false;
    const [year,month,day]=text.split('-').map(Number);
    const leap=year%4===0&&(year%100!==0||year%400===0);
    return year>0&&day>0&&day<=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31][month-1];
  }
  // Compare decimal strings at a common scale. Never round a submitted number
  // through Number, even when a configured bound is itself written as 1e-7.
  function decimalPair(text){
    const [significand,power='0']=text.split('e');
    const [whole,fraction='']=significand.split('.');
    return {value:BigInt(whole+fraction),scale:fraction.length-Number(power)};
  }
  function below(a,b){
    const scale=Math.max(a.scale,b.scale);
    return a.value*10n**BigInt(scale-a.scale)<b.value*10n**BigInt(scale-b.scale);
  }
  const numeric=/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;
  function numberKey(text){
    if(text.length>64||!numeric.test(text))return text;
    const key=text.includes('.')?text.replace(/0+$/,'').replace(/\.$/,''):text;
    return key==='-0'?'0':key;
  }
  function validator(f){
    const choices=new Set(f.options);
    const min=f.min===undefined?null:decimalPair(String(f.min));
    const max=f.max===undefined?null:decimalPair(String(f.max));
    const kind=f.type==='integer'?'整数':'小数或整数';
    const range=min&&max?f.min+'–'+f.max+' 的':min?'不小于 '+f.min+' 的':max?'不大于 '+f.max+' 的':'';
    return value=>{
      if(value==='')return f.required?'为空':'';
      if(unsafe.test(value))return '含换行或控制字符';
      if(!value.trim())return f.required?'为空':'不能只含空白';
      switch(f.type){
        case 'text':return value.length>1000?'超过 1000 字':'';
        case 'id':
          if(value!==value.trim())return '两端有空白';
          return value.length>64?'超过 64 字':'';
        case 'date':return validDate(value)?'':'须为有效日期（YYYY-MM-DD）';
        case 'enum':return choices.has(value)?'':'不在允许的选项中';
        case 'integer':
        case 'decimal':{
          if(value.length>64||!numeric.test(value)||(f.type==='integer'&&value.includes('.')))
            return '须为半角'+kind+'，最多 64 字，无多余前导零、空格或科学计数法';
          if(min||max){
            const n=decimalPair(value);
            if((min&&below(n,min))||(max&&below(max,n)))return '须为 '+range+kind;
          }
          return '';
        }
      }
    };
  }
  function issue(row,indices,display,reason){
    row.problems.push(display);
    for(const j of indices)if(!row.problemFields.includes(j))row.problemFields.push(j);
    row.reasons.push({indices,reason});
  }
  function review(sources,schema=standard){
    const {fields,keys,scope}=template(schema);
    const checks=fields.map(validator),groups=new Map();
    const parts=sources.map((source,i)=>{
      const rows=source.rows.map(({cells,line})=>{
        const row={line,cells,problems:[],problemFields:[],reasons:[]};
        for(let j=0;j<fields.length;j++){
          const reason=checks[j](cells[j]);
          if(reason)issue(row,[j],fields[j].name+reason,reason);
        }
        if(!row.problems.length&&cells.every(v=>v==='')){
          const selected=source.columns.flatMap((c,j)=>c?[j]:[]);
          issue(row,selected,'所接收的列全部为空','全部为空，请核对有效记录');
        }
        if(scope!=='none'&&keys.every(k=>cells[k].trim())){
          const values=keys.map(k=>{
            const value=cells[k].trim();
            return ['decimal','integer'].includes(fields[k].type)?numberKey(value):value;
          });
          // Use tuples to avoid collisions when values contain a delimiter.
          const key=JSON.stringify(scope==='all'?values:[i,...values]);
          if(!groups.has(key))groups.set(key,[]);
          groups.get(key).push({i,row});
        }
        return row;
      });
      return {rows};
    });
    const label=keys.map(k=>fields[k].name).join(' + ');
    for(const group of groups.values()){
      if(group.length===1)continue;
      // One list per duplicate key, shared by all members even on large imports.
      // Only the local coordinator view uses these locations.
      const locations=group.map(({i,row})=>({i,line:row.line}));
      const seen=new Map();
      for(const {i} of group)seen.set(i,(seen.get(i)||0)+1);
      for(const {i,row} of group){
        row.locations=locations;
        if(seen.get(i)>1)issue(row,keys,'本表'+label+'重复','本表唯一键重复');
        if(seen.size>1)issue(row,keys,'与其他来源'+label+'重复','与其他来源唯一键重复');
      }
    }
    let size=0,bad=0,pass=0,missing=0,late=0,accepted=0;
    parts.forEach((p,i)=>{
      p.errors=p.rows.filter(r=>r.problems.length);
      p.state=!sources[i].rev?'missing':p.errors.length?'fix':'pass';
      if(p.state==='missing')missing++;
      if(p.state==='pass'){pass++;accepted+=p.rows.length;}
      if(sources[i].late)late++;
      bad+=p.errors.length;size+=p.rows.length;
    });
    return {parts,bad,size,pass,missing,late,accepted,ready:pass===sources.length&&pass>0};
  }
  function feedback(sources,index,schema=standard){
    checkIndex({sources},index);
    const p=review(sources,schema).parts[index];
    if(p.state!=='fix')fail('当前部门没有待改记录。');
    // Exclude names (even user-defined header labels), file and sheet names,
    // option values, peer details and raw cell contents. Never reuse UI strings.
    return p.errors.map(row=>{
      const details=row.reasons.map(({indices,reason})=>{
        const columns=indices.map(j=>sources[index].columns[j]);
        return '第 '+columns.join('、')+' 列'+reason;
      });
      return '第 '+row.line+' 行　'+details.join('；');
    }).join('\r\n')+'\r\n';
  }
  function sheet(b,confirmed,fieldsOnly=false){
    if(confirmed!==true||!review(b.sources,b.template).ready)fail('请在所有部门通过后确认汇总。');
    checkBudget(b);
    if(fieldsOnly===true)return [b.template.fields.map(f=>f.name),...b.sources.flatMap(s=>s.rows.map(r=>r.cells.slice()))];
    const all=[sheetHeaders(b.template)];
    b.sources.forEach(s=>s.rows.forEach(r=>all.push([b.title,s.name,String(s.rev),
      s.late?'迟交':'常规',s.sheet,String(r.line),...r.cells])));
    return all;
  }
  const samples=[
    '编号,物资,件数\n0001,讲义夹,8\n0002,展示板,2\n0003,马克笔,30',
    '品名,申请数量,单号\n记号贴,15,0003\n装订夹,,0005\n折页纸,10,0006',
    '领用单号,物资名称,数量\n0007,水彩纸,6\n0008,手作包,35',
    '领用单号,物资名称,数量\n0009,包装纸,12\n0009,包装纸,12\n0010,标签纸,20'
  ];
  const fixes={
    1:'品名,申请数量,单号\n记号贴,15,0004\n装订夹,4,0005\n折页纸,10,0006',
    3:'领用单号,物资名称,数量\n0009,包装纸,12\n0010,标签纸,20',
    4:'领用单号,物资名称,数量\n0011,胸牌,18\n0012,签到笔,9'
  };
  function apply(b,i,text,late=false){
    const table=read(text);
    return submit(b,i,table,guess(table),late);
  }
  function demo(){
    let b=batch('春季市集 · 物资领用',['展陈组','宣传组','手作组','后勤组','志愿组']);
    samples.forEach((raw,i)=>b=apply(b,i,raw));
    return {...b,demo:true};
  }
  function nextDemo(b){
    if(!b.demo)return null;
    return [1,3,4].find(i=>b.sources[i].rev< (i===4?1:2))??null;
  }
  function repair(b){
    const i=nextDemo(b);
    if(i===null)fail('没有示例修订稿。');
    return apply(b,i,fixes[i],i===4);
  }
  return {fields,template,batch,roster,read,guess,review,submit,nil,replay,undo,feedback,sheet,demo,nextDemo,repair};
})();
if(typeof module!=='undefined')module.exports=Intake;
