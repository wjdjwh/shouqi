'use strict';
// File snapshots only. No browser database, account, or background save.
const ProgressFile=(()=>{
  const rules=typeof module==='undefined'?Intake:require('./core');
  const utf8=new TextEncoder(),text=new TextDecoder('utf-8',{fatal:true});
  const maxBytes=96*1024*1024;
  const fail=message=>{throw Error(message);};
  const plain='SHOUQI-1P\n',locked='SHOUQI-1E\n',start=plain.length;
  const join=(...parts)=>{
    const size=parts.reduce((n,p)=>n+p.length,0);
    if(size>maxBytes)fail('进度文件超过 96 MiB，请拆分批次。');
    const result=new Uint8Array(size);
    let cursor=0;
    for(const p of parts){result.set(p,cursor);cursor+=p.length;}
    return result;
  };
  function support(){
    if(!globalThis.crypto?.subtle)fail('当前环境不支持进度校验，请使用新版 Chrome 或 Edge 直接打开本地页面。');
  }
  function encrypted(bytes){
    if(!(bytes instanceof Uint8Array)||bytes.length>maxBytes||bytes.length<start+33)fail('进度文件太大或不完整。');
    const label=String.fromCharCode(...bytes.subarray(0,start));
    if(label===locked){
      if(bytes.length<start+45)fail('口令进度文件不完整。');
      return true;
    }
    if(label===plain)return false;
    fail('请选择受支持的 .shouqi 进度文件。模板 JSON 请在新建批次时导入。');
  }
  async function key(password,salt){
    const seed=await crypto.subtle.importKey('raw',utf8.encode(password),'PBKDF2',false,['deriveKey']);
    return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},
      seed,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  }
  function checkPassword(s){
    if(typeof s!=='string'||s.trim().length<10||s.length>256||/[\r\n\ud800-\udfff]/u.test(s))
      fail('请使用 10–256 个字符的口令。不要使用登录密码。');
  }
  async function save(batch,current,password=''){
    support();
    if(batch.demo)fail('示例可随时重载。请新建自己的批次后再保存。');
    if(!Number.isInteger(current)||!batch.sources[current])fail('当前部门无效。');
    if(password!=='')checkPassword(password);
    const data=utf8.encode(JSON.stringify({
      version:1,savedAt:new Date().toISOString(),title:batch.title,template:batch.template,
      sources:batch.sources.map(s=>({name:s.name,history:s.history})),current
    }));
    if(!password)return join(utf8.encode(plain),new Uint8Array(await crypto.subtle.digest('SHA-256',data)),data);
    const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
    const header=join(utf8.encode(locked),salt,iv);
    const bytes=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:header},await key(password,salt),data);
    return join(header,new Uint8Array(bytes));
  }
  const shape=(obj,keys)=>obj && typeof obj==='object'&&!Array.isArray(obj) &&
    Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k));
  function restore(obj){
    const invalid=()=>fail('进度结构或稿次不完整，未更换批次。');
    if(!shape(obj,['version','savedAt','title','template','sources','current'])||obj.version!==1||
       typeof obj.savedAt!=='string'||!Number.isFinite(Date.parse(obj.savedAt))||
       new Date(obj.savedAt).toISOString()!==obj.savedAt||
       typeof obj.title!=='string'||!Array.isArray(obj.sources)||obj.sources.length>100||
       !Number.isInteger(obj.current)||!obj.sources[obj.current]||!obj.template)invalid();
    const names=obj.sources.map(s=>{
      if(!shape(s,['name','history'])||typeof s.name!=='string'||!Array.isArray(s.history)||s.history.length>8)invalid();
      return s.name;
    });
    let batch=rules.batch(obj.title,names,obj.template);
    if(batch.sources.length!==names.length||batch.title!==obj.title||batch.sources.some((s,i)=>s.name!==names[i]))invalid();
    // Never import stored decisions, unchecked source objects or UI disclosure flags.
    for(const [i,source] of obj.sources.entries()){
      for(const snapshot of source.history)batch=rules.replay(batch,i,snapshot);
    }
    return {batch,current:obj.current,savedAt:obj.savedAt,review:rules.review(batch.sources,batch.template)};
  }
  async function open(bytes,password=''){
    support();
    let data;
    if(encrypted(bytes)){
      checkPassword(password);
      const salt=bytes.slice(start,start+16),iv=bytes.slice(start+16,start+28);
      const header=bytes.slice(0,start+28);
      try{
        data=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:header},await key(password,salt),bytes.subarray(header.length));
      }catch{fail('口令不正确或进度文件已损坏。原批次未改变。');}
    }else{
      data=bytes.subarray(start+32);
      const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',data));
      if(!digest.every((b,i)=>bytes[start+i]===b))fail('进度文件校验失败，请使用完整的原文件。');
    }
    let obj;
    try{obj=JSON.parse(text.decode(data));}catch{fail('进度内容无法解析，原批次未改变。');}
    return restore(obj);
  }
  return {save,open,encrypted,maxBytes};
})();
if(typeof module!=='undefined')module.exports=ProgressFile;
