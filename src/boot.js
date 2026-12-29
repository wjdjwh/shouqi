'use strict';
(()=>{
  // Each UI starts from an untouched copy of the public page, not live data.
  const shell=[...document.body.children].filter(node=>node.tagName!=='SCRIPT').map(n=>n.cloneNode(true));
  const title=document.title;
  const messages=/* LOCALE */;
  function switchLanguage(isEnglish,previous=null){
    document.body.replaceChildren(...shell.map(n=>n.cloneNode(true)));
    document.documentElement.lang=isEnglish?'en':'zh-CN';
    document.title=isEnglish?messages[title]:title;
    if(isEnglish){
      const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
      while(walker.nextNode()){
        const node=walker.currentNode,key=node.data.trim();
        if(Object.hasOwn(messages,key))node.data=node.data.replace(key,()=>messages[key]);
      }
      for(const node of document.querySelectorAll('[placeholder],[aria-label],[title]')){
        for(const attribute of ['placeholder','aria-label','title']){
          const key=node.getAttribute(attribute);
          if(Object.hasOwn(messages,key))node.setAttribute(attribute,messages[key]);
        }
      }
    }
    if(previous){
      try{history.replaceState(null,'',isEnglish?'#en':'#zh');}catch{}
    }
    if(isEnglish){
      /* EN */
    }else{
      /* ZH */
    }
  }
  switchLanguage(location.hash==='#en'||(location.protocol!=='file:'&&location.hash!=='#zh'&&!/^zh\b/i.test(navigator.language)));
  window.addEventListener('hashchange',()=>{
    if(!['#zh','#en'].includes(location.hash)||document.querySelector('dialog[open]'))return;
    if((location.hash==='#en')!==(document.documentElement.lang==='en'))
      document.getElementById('language').click();
  });
})();
