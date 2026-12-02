import {expect,test} from 'bun:test';
import {t,translateFor} from './i18n';
import advice from './api/advise';
import reconstruct from './api/reconstruct';

test('one HTML entry provides both in-page language controls',async()=>{
  const source=await Bun.file(new URL('./index.html',import.meta.url)).text();
  expect(source).toContain('<html lang="zh-Hans">');
  expect(source).toContain('<button type="button" lang="zh-Hans" data-language="zh-Hans"');
  expect(source).toContain('<button type="button" lang="en" data-language="en"');
  expect(source).not.toContain('href="/en"');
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
