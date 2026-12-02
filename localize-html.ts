import {translateFor,type Locale} from './i18n';

const hasHan=/\p{Script=Han}/u;

function escapeHtml(value:string){
  return value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
}

export function localizeHtml(markup:string,locale:Locale){
  const html=markup.replace('lang="zh-Hans"',`lang="${locale}"`)
    .replace(`data-language="${locale}"`,`data-language="${locale}" aria-current="page"`);
  if(locale==='zh-Hans') return html;
  return html.replace('data-home href="/"','data-home href="/en"').replace(/<!--[\s\S]*?-->|<[^>]*>|[^<]+/g,part=>{
    if(part.startsWith('<!--')) return part;
    if(part.startsWith('<')){
      return part.replace(/\b(title|aria-label|alt|placeholder|content)="([^"]*)"/g,(attribute,name,value)=>
        hasHan.test(value)?`${name}="${escapeHtml(translateFor(locale,value))}"`:attribute);
    }
    const value=part.trim();
    return hasHan.test(value)?part.replace(value,()=>escapeHtml(translateFor(locale,value))):part;
  });
}
