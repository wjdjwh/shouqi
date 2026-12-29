'use strict';
// Translate trusted source strings during a build, never a user's input at runtime.
const fs=require('node:fs'),path=require('node:path');
function catalogue(name){
  return JSON.parse(fs.readFileSync(path.join(__dirname,'locale',name+'.json'),'utf8'));
}
const required=/[\u3400-\u9fff]/;
function english(name,js){
  if(name==='parser.js')return js;
  const messages=catalogue(name);
  const contexts={
    'core.js':[
      ["const loc='第 '+(i+1)+' 个字段';","const loc='Field '+(i+1);"],
      ["return '第 '+columns.join('、')+' 列'+reason;","return (columns.length===1?'column ':'columns ')+columns.join(', ')+reason;"]
    ],
    'template-editor.js':[
      ["aliasesCount + ' 个别名'","aliasesCount + (aliasesCount===1?' alias':' aliases')"],
      ["lines(f.options).length + ' 个选项'","lines(f.options).length + (lines(f.options).length===1?' choice':' choices')"]
    ],
    'app.js':[
      ["'已收 '+r.size+' 行　·　'+r.bad+' 行有问题　·　整份通过 '+r.accepted+' 行'","'Rows received '+r.size+' · Flagged '+r.bad+' · In passed submissions '+r.accepted"],
      ["+' · 第 '+s.headerLine+' 行表头'","+' · Header row '+s.headerLine"],
      ["'第 '+r.line+' 行　'","'Row '+r.line+' · '"],
      ["batch.title+' · '+batch.sources.length+' 个部门 · '+batch.sources.reduce((n,s)=>n+s.rev,0)+' 份稿件（含历史）'",
       "batch.title+' · Teams '+batch.sources.length+' · Submissions '+batch.sources.reduce((n,s)=>n+s.rev,0)+' (all revisions)'"]
    ]
  };
  for(const [pattern,replacement] of contexts[name]||[]){
    if(!js.includes(pattern))throw Error('Review translation context in '+name+' for '+pattern);
    js=js.replace(pattern,replacement);
  }
  return js.replace(/'((?:[^'\\\n]|\\.)*)'/g,(source,content)=>{
    const s=content.replace(/\\([nrt'\\])/g,(_,c)=>({n:'\n',r:'\r',t:'\t'}[c]??c));
    if(Object.hasOwn(messages,s))return JSON.stringify(messages[s]);
    if(required.test(s))throw Error('Missing translation in '+name+' for '+s);
    return source;
  });
}
module.exports={english,catalogue};
