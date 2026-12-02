import english from './english.json';

export type Locale='zh-Hans'|'en';
const messages:Readonly<Record<string,string>>=english;

export function localeFrom(value:string|null|undefined):Locale{
  return value?.startsWith('en')?'en':'zh-Hans';
}

let locale=localeFrom(globalThis.document?.documentElement.lang);
export const currentLocale=()=>locale;
export function setLocale(value:Locale){locale=value;}

export function translateFor(language:Locale,source:string,...values:unknown[]){
  const template=language==='en'?messages[source]:source;
  if(template===undefined) throw new Error(`Missing English translation for ${source}`);
  return template.replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)]));
}

export function t(source:string,...values:unknown[]){
  return translateFor(locale,source,...values);
}

export function label(source:string){
  return locale==='en'&&Object.hasOwn(messages,source)?messages[source]:source;
}

export function knownLabel(source:string){
  return Object.hasOwn(messages,source);
}

export function relabelNotice(value:string,previous:Locale){
  if(previous==='zh-Hans') return label(value);
  if(locale==='zh-Hans'){
    return Object.keys(messages).find(key=>messages[key]===value)??value;
  }
  return value;
}
