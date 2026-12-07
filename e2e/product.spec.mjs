import { test, expect } from '@playwright/test'
const group='120363000000000001@g.us'
const api=path=>'/aharane/api/'+path
async function home(page){await page.goto('/aharane/studio/');await expect(page.getByRole('heading',{name:'Home',exact:true})).toBeVisible()}
async function chats(page){await home(page);await page.getByRole('button',{name:'Chats',exact:true}).click();await expect(page.locator('[data-chat-row]')).toHaveCount(2)}
async function thread(page){await chats(page);await page.locator('[data-chat-row]').filter({hasText:/Design collective|Updated collective/}).locator('[data-c]').click();await expect(page.locator('#msgs .b')).toHaveCount(100)}
test('five destinations, true analytics, historical controls and own-origin assets',async({page})=>{
 const external=[],errors=[];page.on('request',request=>{if(!request.url().startsWith('http://127.0.0.1:8791')&&!/^(data|blob):/.test(request.url()))external.push(request.url())});page.on('pageerror',error=>errors.push(error.message));
 await home(page);await expect(page.locator('.activity-card')).toContainText('44');
 const response=await page.request.get(api('analytics/messages?period=last30'));const report=await response.json();expect(report.totals.owner).toBe(44);
 await page.getByRole('button',{name:'Commands',exact:true}).click();await expect(page.locator('.chart-stats')).toContainText('Invocations');
 await page.locator('#activity-account').selectOption('public');await expect(page.locator('.chart-stat').first()).toContainText('1');
 await page.locator('#activity-period').selectOption('month');await page.locator('#activity-month').fill('2025-02');await expect(page.locator('.chart-stats')).toContainText('0');
 for(const name of ['Files','ENV','More','Home']){await page.getByRole('button',{name,exact:true}).click();await expect(page.locator('#view')).toBeVisible()}
 expect(external).toEqual([]);expect(errors).toEqual([]);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy()
})
test('actual group identity, participant attribution, pushed receive and duplicate suppression',async({page,request})=>{
 await request.post('/__test__/incoming',{data:{subject:'Design collective'}});await thread(page);await expect(page.locator('#cn')).toHaveText('Design collective');await expect(page.locator('#msgs')).toContainText('Amara');
 const id='live-'+Date.now(),text='Incoming without refresh '+id,start=Date.now();await request.post('/__test__/incoming',{data:{id,text}});await expect(page.locator('#msgs')).toContainText(text,{timeout:2500});expect(Date.now()-start).toBeLessThan(2500);
 await request.post('/__test__/incoming',{data:{id,text}});await expect(page.locator('[data-message-id="'+id+'"]').first()).toBeVisible();expect(await page.locator('[data-message-id="'+id+'"]').count()).toBe(1);await expect(page.locator('#cn')).toHaveText('Design collective');
 await request.post('/__test__/incoming',{data:{subject:'Updated collective'}});await expect(page.locator('#cn')).toHaveText('Updated collective');
})
test('older history merges, scroll anchor remains and search finds messages',async({page,request})=>{
 await request.post('/__test__/incoming',{data:{subject:'Design collective'}});await thread(page);
 const anchor=await page.locator('#msgs .b').first().getAttribute('data-message-id');
 await page.locator('.load-older').evaluate(button=>button.click());await expect(page.locator('#msgs .b')).toHaveCount(131+(await page.request.get(api('chats/private/'+encodeURIComponent(group)+'/messages?limit=500')).then(r=>r.json())).messages.filter(m=>m.id.startsWith('live-')).length);
 await expect(page.locator('[data-message-id="'+anchor+'"]')).toBeAttached();
 await page.getByRole('button',{name:'Search in conversation'}).click();await page.getByRole('textbox',{name:'Search this conversation'}).fill('Design review 10');await expect(page.locator('#chat-search-count')).toContainText('of');
})
test('sticker failure is actionable and cached WebP is actually served',async({page,request})=>{
 await request.post('/__test__/reset-sticker');await request.post('/__test__/incoming',{data:{subject:'Design collective'}});await thread(page);
 const sticker=page.locator('[data-message-id="fixture-sticker"]');await sticker.getByRole('button',{name:'Load sticker'}).click();await expect(sticker).toContainText('Connect this WhatsApp account',{timeout:3000});await expect(sticker.getByRole('button',{name:'Retry attachment'})).toBeVisible();
 await request.post('/__test__/materialize-sticker');await page.reload();await page.getByRole('button',{name:'Chats',exact:true}).click();await page.locator('[data-chat-row]').filter({hasText:'Design collective'}).locator('[data-c]').click();
 await expect.poll(()=>page.locator('[data-message-id="fixture-sticker"] img').evaluate(img=>img.naturalWidth)).toBeGreaterThan(0)
})
test('keyboard message menu, reply preview, failed send and persistent isolated outbox',async({page,request})=>{
 await request.post('/__test__/incoming',{data:{subject:'Design collective'}});await thread(page);
 const message=page.locator('.b[data-message-id="fixture-0129"]');await message.focus();await message.press('Enter');await expect(page.locator('#chat-message-pop')).toContainText('Reply');
 await page.getByRole('menuitem',{name:'Reply',exact:true}).click();await expect(page.locator('#rpb')).toContainText('Design review 129');
 await page.route('**/aharane/api/chats/private/*/send',route=>route.fulfill({status:503,json:{ok:false,error:'Synthetic WhatsApp send failure.'}}));
 await page.getByRole('textbox',{name:'Message',exact:true}).fill('Keep this failed send in outbox');await page.getByRole('button',{name:'Send message',exact:true}).click();await expect(page.getByRole('textbox',{name:'Message',exact:true})).toBeEmpty();
 await page.getByRole('button',{name:'Conversation tools'}).click();await page.getByRole('button',{name:'Outbox and retries'}).click();await expect(page.locator('#sheet')).toContainText('Keep this failed send');
 await page.reload();await page.getByRole('button',{name:'Chats',exact:true}).click();await page.getByRole('button',{name:'Inbox tools'}).click();await page.getByRole('button',{name:'Outbox and retries'}).click();await expect(page.locator('#sheet')).toContainText('Keep this failed send');
 await page.getByRole('button',{name:'Remove',exact:true}).click();await expect(page.locator('#sheet')).toContainText('Everything has been sent');
})
test('offline shell and encrypted conversation cache reopen; recovery restores overrides',async({page,context,request})=>{
 await request.post('/__test__/incoming',{data:{subject:'Design collective'}});await thread(page);await page.waitForFunction(()=>navigator.serviceWorker.controller!==null);await page.waitForTimeout(300);
 await context.setOffline(true);await page.reload();await page.getByRole('button',{name:'Chats',exact:true}).click();await expect(page.locator('#view')).toContainText('Offline');await page.locator('[data-chat-row]').filter({hasText:'Design collective'}).locator('[data-c]').click();await expect(page.locator('#msgs')).toContainText('Design review 129');
 await context.setOffline(false);await page.goto('/aharane/studio/recover.html');await page.getByRole('button',{name:'Clear app edits and restore'}).click();await expect(page).toHaveURL(/\/aharane\/studio\//);await expect(page.getByRole('heading',{name:'Home',exact:true})).toBeVisible()
})
test('pairing controls preserve account boundaries and recover after an interrupted response',async({page})=>{
 await page.goto('/aharane/');await expect(page.locator('#panel')).toBeVisible();await page.getByRole('button',{name:'Public · !',exact:true}).click();await expect(page.locator('#account-name')).toHaveText('Public WhatsApp');
 const calls=[];await page.route('**/aharane/api/accounts/*/pair-code',route=>{calls.push(route.request().url());return route.fulfill({status:503,json:{ok:false,error:'WhatsApp transport unavailable; retry pairing.'}})});
 await page.getByRole('button',{name:'Get pairing code'}).click();await expect(page.locator('#message')).toContainText('The pairing response was interrupted. Checking whether the attempt is still active');expect(calls[0]).toContain('/public/pair-code');
 await page.getByRole('button',{name:'Private · .',exact:true}).click();await page.getByRole('button',{name:'Get pairing code'}).click();expect(calls[1]).toContain('/private/pair-code');
 await page.route('**/aharane/api/accounts/private/qr',route=>route.fulfill({json:{ok:true,qr:'test-fixture-qr',state:'pairing'}}));await page.getByRole('button',{name:'Scan QR code'}).click();await expect(page.locator('#qr svg')).toBeVisible()
})
test('source editor discovery, command builder prefix, backend files export and ZIP validation',async({page,request})=>{
 await home(page);await page.getByRole('button').filter({hasText:'Visual command builder'}).click();await expect(page.locator('.wb-workspace')).toBeVisible();await expect(page.locator('.wb-command-preview')).toContainText('.command');
 await page.locator('#wb-account').selectOption('public');await expect(page.locator('.wb-command-preview')).toContainText('!command');await page.getByRole('button',{name:'Command directory'}).click();await expect(page.locator('#sheet')).toContainText('!ping');await page.keyboard.press('Escape');
 const exportResponse=await request.get(api('files/export'));expect(exportResponse.status()).toBe(200);expect(exportResponse.headers()['content-type']).toContain('application/zip');const bytes=await exportResponse.body();expect(bytes.subarray(0,2).toString()).toBe('PK');
 const asset=await request.get(api('files/download?item=control-centre/fonts/instrument-sans-latin-400-normal.woff2'));expect(asset.status()).toBe(200);
 const invalid=await request.post(api('update/validate'),{data:{}});expect(invalid.ok()).toBe(false);
 await page.evaluate(()=>window.AharaneStudio.openSource('design.css'));await expect(page.locator('#app-source-editor')).toContainText('@font-face')
})
test('light/dark layouts, reduced motion, dialog focus and responsive composer',async({page,request})=>{
 await request.post('/__test__/incoming',{data:{subject:'Design collective'}});await thread(page);await page.emulateMedia({reducedMotion:'reduce',colorScheme:'dark'});
 await page.evaluate(()=>document.documentElement.dataset.theme='dark');expect(await page.locator('.b').first().evaluate(node=>parseFloat(getComputedStyle(node).animationDuration))).toBeLessThan(.02);
 await page.getByRole('button',{name:'Conversation tools'}).click();await expect(page.locator('#sheet')).toBeVisible();await page.keyboard.press('Shift+Tab');expect(await page.evaluate(()=>document.getElementById('sheet').contains(document.activeElement))).toBeTruthy();await page.keyboard.press('Escape');await expect(page.locator('#scrim')).not.toHaveClass(/open/);
 await page.getByRole('textbox',{name:'Message',exact:true}).fill('Composer stays visible');await expect(page.locator('#ci')).toBeInViewport();await page.screenshot({path:'/tmp/aharane-'+test.info().project.name+'-dark.png'});
 await page.evaluate(()=>document.documentElement.dataset.theme='light');await page.screenshot({path:'/tmp/aharane-'+test.info().project.name+'-light.png'});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy()
})
test('WCAG AA automated checks on Home and conversation in both themes',async({page,request})=>{
 const {default:AxeBuilder}=await import('@axe-core/playwright');await home(page);
 for(const theme of ['light','dark']){await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();expect(result.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>({html:n.html,summary:n.failureSummary}))}))).toEqual([])}
 await request.post('/__test__/incoming',{data:{subject:'Design collective'}});await page.getByRole('button',{name:'Chats',exact:true}).click();await page.locator('[data-chat-row]').filter({hasText:'Design collective'}).locator('[data-c]').click();await expect(page.locator('#msgs .b')).toHaveCount(100);
 for(const theme of ['light','dark']){await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();expect(result.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>({html:n.html,summary:n.failureSummary}))}))).toEqual([])}
})
test('on-device edit applies, PWA update waits for action and recovery removes overrides',async({page,request})=>{
 await home(page);await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
 await page.evaluate(()=>window.AharaneStudio.openSource('design.css'));const editor=page.locator('#app-source-editor');await expect(editor).toContainText('@font-face');const source=await editor.inputValue();await editor.fill(source+'\n/* device-override-fixture */\n');await page.getByRole('button',{name:'Save on this phone'}).click();await expect(page.locator('#app-source-status')).toHaveText('Saved on this phone');
 expect(await page.evaluate(()=>fetch('/aharane/studio/design.css').then(r=>r.text()))).toContain('device-override-fixture');
 await page.goto('/aharane/studio/');await request.post('/__test__/sw-version');await page.evaluate(async()=>{const registration=await navigator.serviceWorker.getRegistration();await registration.update()});await expect(page.getByRole('button',{name:'Reload to update'})).toBeVisible({timeout:10000});await page.getByRole('button',{name:'Reload to update'}).click();await expect(page.getByRole('heading',{name:'Home',exact:true})).toBeVisible();
 await page.goto('/aharane/studio/recover.html');await page.getByRole('button',{name:'Clear app edits and restore'}).click();await expect(page.getByRole('heading',{name:'Home',exact:true})).toBeVisible();expect(await page.evaluate(()=>fetch('/aharane/studio/design.css').then(r=>r.text()))).not.toContain('device-override-fixture')
})
test('server file editor persists an actual isolated draft and discards it safely',async({page,request})=>{
 await home(page);await page.getByRole('button',{name:'Files',exact:true}).click();await page.locator('[data-open="README.md"]').click();await expect(page.locator('#wta')).toBeVisible();const before=await page.locator('#wta').inputValue();await page.locator('#wta').fill(before+'\n<!-- isolated-browser-edit -->\n');await page.locator('#wta').blur();
 await expect.poll(async()=>{const response=await request.get(api('files/preview?item=README.md'));return (await response.json()).content||''}).toContain('isolated-browser-edit');
 const discarded=await request.post(api('files/discard'),{data:{confirm:true}});expect(discarded.status()).toBe(200);expect((await (await request.get(api('files/preview?item=README.md'))).json()).content).toBe(before)
})
test('backend authentication, CSRF and media access enforce the real security boundary',async({request})=>{
 const base='http://127.0.0.1:8792';expect((await request.get(base+'/api/status')).status()).toBe(401);expect((await request.get(base+'/api/chats/private/media/fixture-sticker')).status()).toBe(401);
 const invalid=await request.post(base+'/api/auth/login',{headers:{Origin:base},data:{password:'incorrect-password'}});expect(invalid.status()).toBe(401);
 const login=await request.post(base+'/api/auth/login',{headers:{Origin:base},data:{password:'local-test-password'}});expect(login.status()).toBe(200);const cookie=login.headers()['set-cookie'].split(';')[0];expect(login.headers()['set-cookie']).toContain('HttpOnly');expect(login.headers()['set-cookie']).toContain('Secure');
 expect((await request.get(base+'/api/status',{headers:{Cookie:cookie}})).status()).toBe(200);
 const forged=await request.put(base+'/api/owners',{headers:{Cookie:cookie,Origin:'https://foreign.invalid'},data:{ownerNumber:'2348000000999'}});expect(forged.status()).toBe(403);
 const logout=await request.post(base+'/api/auth/logout',{headers:{Cookie:cookie,Origin:base},data:{}});expect(logout.headers()['set-cookie']).toContain('Max-Age=0')
})
test('saved visual command loads, validates and executes through the real safe-test API',async({page,request})=>{
 const {createWorkflowDraft}=await import('../src/visual-command-builder.js');const savedIds=[];
 try{
  for(const name of ['other','selected']){const workflow=createWorkflowDraft('public');workflow.name='Browser workflow '+name;workflow.nodes[0].config.command='browser_'+name+'_'+test.info().project.name;const response=await request.post(api('visual-commands'),{data:{workflow}});expect(response.status()).toBe(201);savedIds.push((await response.json()).workflow.id)}
  const id=savedIds[1],execution=await request.post(api('visual-commands/'+id+'/test'),{data:{}});expect(execution.status()).toBe(200);expect((await execution.json()).ok).toBe(true);
  await home(page);await page.getByRole('button').filter({hasText:'Visual command builder'}).click();await page.locator('#wb-account').selectOption('public');await page.locator('#wb-saved').selectOption(id);await expect(page.locator('.wb-command-preview')).toContainText('!browser_selected_'+test.info().project.name);await page.locator('[data-wb-save]').click();await expect(page.locator('.wb-inline-message')).toContainText(/saved/i);
 }finally{for(const id of savedIds)expect((await request.delete(api('visual-commands/'+id),{data:{confirm:true}})).status()).toBe(200)}
})
test('offline account switching restores the selected cache without exposing the other inbox',async({page,context})=>{
 await chats(page);await page.getByRole('button',{name:'Switch to public account chats'}).click();await expect(page.locator('[data-chat-row]')).toHaveCount(1);await expect(page.locator('#view')).toContainText('!ping');await page.waitForTimeout(200);
 await context.setOffline(true);await page.getByRole('button',{name:'Switch to private account chats'}).click();await expect(page.locator('[data-chat-row]')).toHaveCount(2);await expect(page.locator('#view')).toContainText('Design collective');
 await page.getByRole('button',{name:'Switch to public account chats'}).click();await expect(page.locator('[data-chat-row]')).toHaveCount(1);await expect(page.locator('#view')).not.toContainText('Design collective');await expect(page.locator('#view')).toContainText('!ping');await context.setOffline(false)
})
