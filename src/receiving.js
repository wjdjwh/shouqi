'use strict';
const Receiving=(()=>{
  const rules=typeof module==='undefined'?Intake:require('./core');
  const norm=s=>s.normalize('NFKC').trim().toLowerCase();
  function column(n){
    let name='';
    for(n++;n>0;n=Math.floor((n-1)/26))name=String.fromCharCode(65+(n-1)%26)+name;
    return name;
  }
  function suggest(rows,schema){
    if(!rows.length)throw Error('该工作表没有可读取的内容，请切换工作表。');
    let score=0,best=rows[0].line;
    const aliases=schema.fields.map(f=>new Set([f.name,...f.aliases].map(norm)));
    for(const row of rows.slice(0,100)){
      const cells=row.cells.map(norm);
      const count=aliases.filter(names=>cells.some(v=>names.has(v))).length;
      if(count>score){score=count;best=row.line;}
    }
    return best;
  }
  function excel(rows,line,double){
    const first=rows.findIndex(r=>r.line===line),last=first+(double?1:0);
    if(first===-1)throw Error('表头行为空或不存在，请按左侧原行号选择。');
    if(double&&rows[last]?.line!==line+1)throw Error('双层表头需要连续两行。');
    const data=rows.slice(last+1);
    if(!data.length||data.length>20000)throw Error('表头下方需要 1–20,000 行数据。');
    const headers=[],blank=[];
    let parent='';
    for(let c=0;c<rows[first].cells.length;c++){
      const top=rows[first].cells[c].trim(),sub=double?rows[last].cells[c].trim():'';
      if(top)parent=top;
      let label=sub&&parent&&sub!==parent?parent+' / '+sub:sub||top;
      if(!label){
        if(data.some(row=>row.cells[c]!==''))throw Error(column(c)+' 列有数据但缺表头，请重新选择表头行或补齐原表。');
        blank.push(c);label='〔空列 '+column(c)+'〕';
      }
      headers.push(label);
    }
    return {headers,rows:data,headerLine:rows[last].line,above:first,blank};
  }
  function match(file,sources){
    const stem=norm(file.replace(/\.[^.]+$/,''));
    const hits=sources.flatMap((s,i)=>norm(s.name)===stem?[i]:[]);
    return hits.length===1?hits[0]:-1;
  }
  function decode(bytes,encoding){
    if(!['utf-8','gb18030'].includes(encoding))throw Error('请选择可用编码。');
    try{return new TextDecoder(encoding,{fatal:true}).decode(bytes);}
    catch{throw Error('文件解码失败。请切换编码，或从 Excel 另存为 UTF-8 CSV。');}
  }
  function impact(before,after,i){
    const changes=[];
    after.parts.forEach((p,j)=>{
      const old=before.parts[j];
      if(i!==j&&(p.state!==old.state||p.errors.length!==old.errors.length||
          p.errors.some((r,k)=>r.line!==old.errors[k].line||r.problems.length!==old.errors[k].problems.length||
            r.problems.some((reason,m)=>reason!==old.errors[k].problems[m]))))
        changes.push({j,from:before.parts[j],to:p});
    });
    return changes;
  }
  // Respect duplicate counts. A modified row is counted once on either side.
  function compare(a,b){
    const counts=new Map();
    for(const r of a){
      const k=JSON.stringify(r.cells);counts.set(k,(counts.get(k)||0)+1);
    }
    let same=0;
    for(const r of b){
      const k=JSON.stringify(r.cells);
      if(counts.get(k)>0){same++;counts.set(k,counts.get(k)-1);}
    }
    return {same,old:a.length-same,fresh:b.length-same};
  }
  function checklist(batch,review){
    const states={pass:'通过',fix:'待改',missing:'未交'};
    return [['批次','部门','状态','接收稿次','行数','问题行','迟交'],...batch.sources.map((s,i)=>{
      const p=review.parts[i];
      return [batch.title,s.name,s.nil?'零申报':states[p.state],String(s.rev),String(s.size),String(p.errors.length),s.late?'是':''];
    })];
  }
  return {column,suggest,excel,match,decode,impact,compare,checklist};
})();
if(typeof module!=='undefined')module.exports=Receiving;
