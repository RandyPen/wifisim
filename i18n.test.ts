import {expect,test} from 'bun:test';
import {localizeHtml} from './localize-html';
import {t,translateFor} from './i18n';
import advice from './api/advise';
import reconstruct from './api/reconstruct';

test('the two HTML pages share controls and advertise the correct language and home route',async()=>{
  const source=await Bun.file(new URL('./index.html',import.meta.url)).text();
  const english=localizeHtml(source,'en'),chinese=localizeHtml(source,'zh-Hans');
  expect(english).toContain('<html lang="en">');
  expect(english).toContain('data-home href="/en"');
  expect(english).toContain('data-language="en" aria-current="page"');
  expect(english).toContain('Add extender');
  expect(english).not.toMatch(/\p{Script=Han}/u);
  expect(chinese).toContain('data-language="zh-Hans" aria-current="page"');
  expect(chinese).toContain('添加中继器');
});

test('translations preserve runtime substitutions',()=>{
  expect(translateFor('en','已将{0}放在{1}。','Extender 2','Floor 2')).toBe('Placed Extender 2 on Floor 2.');
  expect(t('已将{0}放在{1}。','中继器 2','二楼')).toBe('已将中继器 2放在二楼。');
});

test('the Vercel handlers return localized API errors without a Kimi key',async()=>{
  const response=await reconstruct.fetch(new Request('https://example.test/api/reconstruct',{
    method:'POST',headers:{'Content-Type':'application/json','Accept-Language':'en'},body:'{}'
  }));
  expect(response.status).toBe(401);
  expect(await response.json()).toEqual({error:'Enter a valid Kimi API key.'});
  const method=await advice.fetch(new Request('https://example.test/api/advise',{headers:{'Accept-Language':'zh-Hans'}}));
  expect(method.status).toBe(405);
  expect(method.headers.get('Allow')).toBe('POST');
  expect(await method.json()).toEqual({error:'此路由只接受 POST。'});
});
