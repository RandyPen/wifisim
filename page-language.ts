import {knownLabel,t,type Locale} from './i18n';

const attributes=['title','aria-label','alt','placeholder','content'];

export function bindPageLanguage(document:Document){
  const bindings:(()=>void)[]=[];
  function bind(read:()=>string|null,write:(value:string)=>void){
    const initial=read();
    if(initial===null) return;
    const key=initial.trim();
    if(!knownLabel(key)) return;
    let applied=initial;
    bindings.push(()=>{
      // A render may take ownership of a placeholder or accessibility label.
      if(read()!==applied) return;
      applied=initial.replace(key,()=>t(key));
      write(applied);
    });
  }
  const walker=document.createTreeWalker(document.documentElement,NodeFilter.SHOW_TEXT);
  for(let node=walker.nextNode();node;node=walker.nextNode()){
    const text=node;
    bind(()=>text.isConnected?text.nodeValue:null,value=>{text.nodeValue=value;});
  }
  for(const element of document.querySelectorAll(attributes.map(name=>`[${name}]`).join(','))){
    for(const name of attributes) bind(()=>element.getAttribute(name),value=>element.setAttribute(name,value));
  }
  const buttons=document.querySelectorAll<HTMLButtonElement>('button[data-language]');
  return (locale:Locale)=>{
    document.documentElement.lang=locale;
    for(const apply of bindings) apply();
    for(const button of buttons) button.setAttribute('aria-pressed',String(button.dataset.language===locale));
    document.querySelector('[data-home]')?.setAttribute('href',locale==='en'?'/?lang=en':'/');
  };
}
