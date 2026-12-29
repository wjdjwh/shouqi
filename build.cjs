'use strict';
const path=require('node:path'),fs=require('node:fs');
const read=p=>fs.readFileSync(path.join(__dirname,p),'utf8').replace(/\r\n?/g,'\n');
const {english,catalogue}=require('./src/localize.cjs');
const modules=['parser','workbook','xlsx','core','storage','receiving','template-editor','app'];
const script=en=>modules.map(f=>en?english(f+'.js',read('src/'+f+'.js')):read('src/'+f+'.js')).join('\n;\n');
const code=read('src/boot.js').replace('/* LOCALE */',()=>JSON.stringify(catalogue('page')))
  .replace('/* EN */',()=>script(true)).replace('/* ZH */',()=>script(false));
new (require('node:vm').Script)(code);
const css=['style','template-editor'].map(f=>read('src/'+f+'.css')).join('\n'),license=read('LICENSE').trim();
if(/<\/script/i.test(code)||/<\/style/i.test(css)||license.includes('--'))throw Error('Invalid inline source');
const app=read('src/page.html').replace('<!-- LICENSE -->',()=>'<!--\n'+license+'\n-->').replace('/* CSS */',()=>css).replace('/* APP */',()=>code);
if(process.argv.includes('--check')){
 if(app!==read('index.html'))throw Error('Run node build.cjs');
}else fs.writeFileSync(path.join(__dirname,'index.html'),app);
