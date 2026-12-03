// Exercise the actual application through the isolated local development harness.
import { spawn } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { once } from 'node:events'
import { resolve, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright'
import binary from '@sparticuz/chromium'
import { createWorkflowDraft } from '../src/visual-command-builder.js'

const output = resolve(process.env.VISUAL_QA_DIR || 'docs/evidence/screens')
const port = 8805
const base = 'http://127.0.0.1:' + port + '/aharane/'
const origin = new URL(base).origin
const inventory = [], failures = []
const modes = new Set(process.argv.slice(2))
const enabled = mode => !modes.size || modes.has(mode)
const destinations = ['Home', 'Files', 'Chats', 'ENV', 'More']
const sizes = [[320,640], [360,800], [390,844], [430,932], [768,1024], [1280,800], [1440,900]]
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || await binary.executablePath(), args: binary.args.filter(arg => arg !== '--single-process') })
await mkdir(output, { recursive: true })
if (await fetch(base+'healthz').then(()=>true,()=>false)) throw Error('Fixture port already in use')
const server = spawn(process.execPath, ['dev/serve.mjs'], {
  env:{...process.env, TEST_PORT:String(port)}, stdio:['ignore','inherit','inherit']
})
const stopped = once(server, 'exit')
async function capture(page, label, full = false) {
  await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })
  const state = await page.evaluate(() => ({
    width: innerWidth, height:innerHeight, theme: document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'),
    overflow: document.documentElement.scrollWidth-innerWidth,
    fonts: [...document.fonts].filter(face=>face.status==='loaded').map(face=>face.family)
  }))
  const file = state.width+'x'+state.height+'-'+state.theme+'-'+label+(full?'-full':'')+'.jpg'
  await page.screenshot({path:join(output,file),fullPage:full,type:'jpeg',quality:84,animations:'disabled',caret:'hide'})
  inventory.push({...state,file,label,full})
}
async function createPage(width,height,theme='light') {
  const context = await browser.newContext({baseURL:base, viewport:{width,height},isMobile:width<700,hasTouch:width<700,deviceScaleFactor:1,colorScheme:theme,reducedMotion:'reduce',locale:'en-GB',timezoneId:'UTC',serviceWorkers:'block'})
  await context.route('**/*',route=>{
    const url=new URL(route.request().url())
    if (url.origin!==origin && !['blob:','data:'].includes(url.protocol)) return route.abort()
    return route.continue()
  })
  const page=await context.newPage()
  page.setDefaultTimeout(5500)
  await page.goto(base+'studio/')
  await page.locator('.activity-card').waitFor()
  return page
}
async function tab(page,name){
  await page.locator('#nav').getByRole('button',{name,exact:true}).click()
  if(name==='Home') await page.locator('#activity-body .chart-stats, #activity-body .chart-empty').first().waitFor()
  if(name==='Files') await page.locator('[data-open="README.md"]').waitFor()
  if(name==='Chats') await page.locator('[data-chat-row]').first().waitFor()
  await page.evaluate(()=>scrollTo(0,0))
}
async function run(label,fn) {
  try {await fn()} catch(error) {failures.push({label,error:error.message.slice(0,1400)});console.error(label,failures.at(-1).error)}
}
async function matrix() {
  for (const [width,height] of sizes) {
    for (const theme of (width===390||width===1440?['light','dark']:[width===768?'dark':'light'])) {
      await run('navigation '+width+' '+theme,async()=>{
        const page=await createPage(width,height,theme)
        try {
          for(const name of destinations){
            await tab(page,name); await capture(page,name.toLowerCase())
            if(width===390 && theme==='light') await capture(page,name.toLowerCase(),true)
          }
        } finally {await page.context().close()}
      })
    }
  }
}
async function goHome(page){
  await page.goto(base+'studio/');await tab(page,'Home')
}
async function details(width,height,theme){
  const page=await createPage(width,height,theme)
  const click=name=>page.getByRole('button',{name,exact:true}).click()
  const button=text=>page.locator('#view button').filter({hasText:text}).first()
  page.setDefaultTimeout(6500)
  const group=page.locator('[data-chat-row]').filter({hasText:'Design collective'}).locator('[data-c]')
  const step=(label,fn)=>run(width+' '+label,fn)
  try {
    await step('home scroll',async()=>{await page.evaluate(()=>scrollTo(0,document.body.scrollHeight));await capture(page,'home-scrolled')})
    await step('file actions',async()=>{
      await tab(page,'Files');await page.locator('[data-m="commands"]').click();await page.getByRole('menuitem',{name:'Rename'}).waitFor();await capture(page,'file-actions');await page.getByRole('menuitem',{name:'Rename'}).click();await capture(page,'file-rename')
    })
    await step('file editor',async()=>{
      await goHome(page);await tab(page,'Files');await page.locator('[data-open="README.md"]').click();const editor=page.locator('#wta');await editor.waitFor();await capture(page,'file-editor')
      const initial=await editor.inputValue()
      const success=page.waitForResponse(r=>r.url().endsWith('/api/files/content')&&r.request().method()==='PUT'&&r.ok())
      await editor.fill(initial+'\nVisual QA synthetic draft\n');await editor.blur();await success
      await page.waitForFunction(()=>/saved/i.test(document.querySelector('#sv')?.textContent||''))
      await capture(page,'file-saved')
      await page.route('**/api/files/content',r=>r.fulfill({status:507,json:{error:'Fixture storage is full.'}}))
      const failed=page.waitForResponse(r=>r.url().endsWith('/api/files/content')&&r.status()===507)
      await editor.fill(initial+'\nVisual QA save failure\n');await editor.blur();await failed
      await page.waitForFunction(()=>/failed|unsaved|full|retry|device/i.test(document.querySelector('#sv')?.textContent||''))
      await capture(page,'file-write-failure');await page.unroute('**/api/files/content')
      await page.request.post(base+'api/files/discard',{data:{confirm:true}})
    })
    await step('chat conversation',async()=>{
      await goHome(page);await tab(page,'Chats');await group.click();await page.locator('[data-message-id="fixture-0129"]').waitFor();await page.locator('#msgs').evaluate(n=>n.scrollTop=n.scrollHeight);await capture(page,'conversation')
      const msg=page.locator('[data-message-id="fixture-0129"]');await msg.focus();await msg.press('Enter');await page.getByRole('menuitem',{name:'Reply',exact:true}).waitFor();await capture(page,'message-actions');await page.getByRole('menuitem',{name:'Reply',exact:true}).click();await page.locator('#ci').fill('Synthetic reply draft');await capture(page,'composer-reply')
      await click('Search in conversation');await page.locator('#chat-search-input').fill('Design review 12');await page.waitForFunction(()=>document.querySelector('#chat-search-count')?.textContent.includes('of'));await capture(page,'conversation-search');await click('Close search')
      await page.request.post(base.replace('/aharane/','/__test__/materialize-sticker'));await click('Conversation tools');await page.locator('#chat-gallery-action').click();await page.getByRole('heading',{name:'Shared media'}).waitFor();await capture(page,'media-gallery')
    })
    await step('env validation',async()=>{
      await goHome(page);await tab(page,'ENV');const field=page.locator('[data-e]:not(:disabled)').first();await field.fill('Studio test');await capture(page,'env-edit')
      await page.route('**/api/env',r=>r.request().method()==='PUT'?r.fulfill({status:422,json:{error:'This value is invalid for the selected setting.'}}):r.continue())
      await page.locator('#prod-save-env').click();await page.getByText('This value is invalid for the selected setting.',{exact:true}).first().waitFor();await capture(page,'env-validation');await page.unroute('**/api/env')
    })
    for (const [label,title] of [['appearance','Appearance'],['activity-log','Activity and logs'],['owners','Accounts & owners'],['help','Help'],['about','About Aharane'],['storage','Storage information'],['source-editor','Studio source']]) {
      await step(label,async()=>{await goHome(page);await tab(page,'More');await button(title).click();await capture(page,label)})
    }
    await step('engines',async()=>{await goHome(page);await tab(page,'Files');await page.locator('[data-open-engine-library]').click();await page.locator('.wb-engine-screen').waitFor();await capture(page,'engines')})
    await step('builder',async()=>{
      await goHome(page);await page.locator('[data-open-web-builder]').click();await page.locator('.wb-node-card').first().waitFor();await page.locator('[data-wb-fit]').click();await page.locator('.wb-wire-hit').first().waitFor({state:'attached'});await capture(page,'builder-connected')
      const node=page.locator('[data-wb-config]').first();await node.focus();await node.press('Enter');await page.locator('.wb-config-dialog').waitFor();await capture(page,'builder-config');await page.locator('[data-wb-cancel-config]').first().click()
      await page.locator('[data-wb-test]').click();await page.locator('.wb-test-result').waitFor();await page.locator('.wb-test-result').scrollIntoViewIfNeeded();await capture(page,'builder-executed')
      const out=page.locator('[data-wb-socket][data-direction="out"]');await out.first().focus();await out.first().press('Enter');await out.nth(1).focus();await out.nth(1).press('Enter')
      await page.locator('.wb-inline-message.error').waitFor();await page.locator('.wb-inline-message.error').scrollIntoViewIfNeeded();await capture(page,'builder-invalid')
    })
    await step('recovery',async()=>{await page.goto(base+'studio/recover.html');await capture(page,'recovery')})
  } finally {await page.context().close()}
}
async function pairingRecovery() {
  const page=await createPage(390,844)
  let scenario='poll-interruption',challengeReady=false,pollFailures=0
  // These fixtures model a completed server-side pairing request with an interrupted browser response.
  await page.route('**/api/accounts/**',async route=>{
    const request=route.request(),method=request.method()
    const path=new URL(request.url()).pathname
    if(scenario==='poll-interruption'||scenario==='lost-code-response'||scenario==='lost-qr-response'){
      if(method==='POST'&&path.endsWith('/pair-code')){
        challengeReady=true
        if(scenario==='lost-code-response')return route.fulfill({status:502,json:{ok:false,error:'Fixture lost the code response'}})
        return route.fulfill({json:{ok:true,pairingMode:'code',pairingCode:'TESTONLY',pairingExpiresAt:Date.now()+60000}})
      }
      if(method==='POST'&&path.endsWith('/qr')&&scenario==='lost-qr-response'){
        challengeReady=true
        return route.fulfill({status:502,json:{ok:false,error:'Fixture lost the QR response'}})
      }
      if(method==='GET'&&path.endsWith('/qr')){
        if(!challengeReady)return route.fulfill({json:{ok:true,state:'not-paired',pairingInProgress:false,pairingMode:'',pairingCode:'',qr:''}})
        if(scenario==='poll-interruption'&&pollFailures++===0)return route.fulfill({status:503,json:{ok:false,error:'Temporary fixture poll interruption'}})
        if(scenario==='lost-qr-response')return route.fulfill({json:{ok:true,state:'not-paired',pairingInProgress:true,pairingMode:'qr',pairingCode:'',qr:'SYNTHETIC QA ONLY',pairingExpiresAt:Date.now()+60000}})
        return route.fulfill({json:{ok:true,state:'not-paired',pairingInProgress:true,pairingMode:'code',pairingCode:'TESTONLY',qr:'',pairingExpiresAt:Date.now()+60000}})
      }
    }
    return route.fulfill({json:{ok:true,state:'not-paired',pairingInProgress:false,pairingMode:'',pairingCode:'',qr:''}})
  })
  try{
    await run('pairing code survives temporary polling outage',async()=>{
      scenario='poll-interruption';challengeReady=false;pollFailures=0
      await page.goto(base);await page.locator('#panel').waitFor()
      await page.locator('#pair').click()
      await page.waitForFunction(()=>document.getElementById('code').textContent==='TESTONLY')
      await page.getByText(/Connection to Aharane was interrupted/).waitFor()
      if(await page.locator('#code').textContent()!=='TESTONLY')throw Error('The displayed pairing code was erased by a transient status failure')
      await capture(page,'pair-recovery-poll-interruption')
    })
    await run('pairing code is recovered when the POST response is lost',async()=>{
      scenario='lost-code-response';challengeReady=false;pollFailures=0
      await page.goto(base);await page.locator('#panel').waitFor()
      await page.locator('#pair').click()
      await page.waitForFunction(()=>document.getElementById('code').textContent==='TESTONLY')
      await page.getByText('Enter this code in WhatsApp.').waitFor()
      await capture(page,'pair-recovery-lost-post-response')
    })
    await run('QR is recovered when the POST response is lost',async()=>{
      scenario='lost-qr-response';challengeReady=false;pollFailures=0
      await page.goto(base);await page.locator('#panel').waitFor()
      await page.locator('#qr-start').click()
      await page.locator('#qr svg').waitFor()
      await page.getByText('Scan this QR in WhatsApp.').waitFor()
      await capture(page,'pair-recovery-lost-qr-response')
    })
  }finally{await page.context().close()}
}

async function pairing() {
  const page=await createPage(390,844)
  let scenario='ready',selected='private',errorAttempted=false
  // Stub all pairing transport routes before any click. These values cannot link a device.
  await page.route('**/api/status', r=>r.fulfill({json:{accounts:Object.fromEntries(['private','public'].map(id=>[id,{state:id===selected&&scenario==='connected'?'connected':'not-paired',connected:id===selected&&scenario==='connected'}]))}}))
  await page.route('**/api/accounts/**',async route=>{
    const request=route.request(),method=request.method()
    const path=new URL(request.url()).pathname
    if (!path.includes('/'+selected+'/')) return route.fulfill({status:409,json:{error:'Account changed'}})
    if(scenario==='error'&&method==='POST') { errorAttempted=true; return route.fulfill({status:503,json:{error:'Fixture transport unavailable. Try again.'}}) }
    if(scenario==='error'&&method==='GET'&&errorAttempted) return route.fulfill({json:{ok:true,state:'not-paired',pairingInProgress:false,pairingError:'Fixture transport unavailable. Try again.'}})
    if(scenario==='expired')return route.fulfill({json:{state:'not-paired',pairingError:'Pairing expired. Request a new code.',qr:null,pairingCode:null,expiresAt:new Date(Date.now()-60000).toISOString()}})
    return route.fulfill({json:{state:scenario==='connected'?'connected':'pairing',qr:scenario==='qr'?'SYNTHETIC QA ONLY':null,pairingCode:scenario==='code'?'TESTONLY':null,expiresAt:new Date(Date.now()+60000).toISOString()}})
  })
  try{
    for(const id of ['private','public']){
      for(const mode of ['qr','code','expired','error','connected']){
        await run(id+' '+mode,async()=>{
          selected=id;scenario=mode;errorAttempted=false;await page.goto(base);await page.locator('#panel').waitFor();await page.locator('[data-account="'+id+'"]').click();await page.waitForFunction(id=>document.getElementById('account-name').textContent.toLowerCase().includes(id),id)
          if(mode==='connected')await page.getByText('Connected',{exact:true}).first().waitFor()
          else if(mode==='qr'){await page.locator('#qr-start').click();await page.locator('#qr svg').waitFor()}
          else if(mode==='code'){await page.locator('#pair').click();await page.waitForFunction(()=>document.getElementById('code').textContent.includes('TEST'))}
          else if(mode==='error'){await page.locator('#pair').click();await page.getByText(/Fixture transport unavailable/).first().waitFor()}
          else await page.getByText(/Pairing expired/).first().waitFor()
          await capture(page,'pair-'+id+'-'+mode)
        })
      }
    }
  }finally{await page.context().close()}
}
try{
  let ready=false
  for (let n=0;n<100&&!ready;n++){ready=await fetch(base+'healthz').then(r=>r.ok,()=>false);if(!ready)await delay(100)}
  if(!ready)throw Error('Test harness unavailable')
  if(enabled('matrix'))await matrix()
  if(enabled('details')){
    const workflow=createWorkflowDraft('private');workflow.name='Review acknowledgement';workflow.nodes[1].x=440;workflow.nodes[0].config.command='review_ack'
    const saved=await fetch(base+'api/visual-commands',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({workflow})})
    if(!saved.ok)throw Error('Could not seed saved synthetic workflow')
    await details(390,844,'light');await details(1440,900,'dark')
  }
  if(enabled('pairing'))await pairing()
  if(enabled('pairing'))await pairingRecovery()
}finally{
  server.kill('SIGTERM');await stopped;await browser.close()
  await writeFile(join(output,'capture-'+([...modes].join('-')||'all')+'.json'),JSON.stringify({inventory,failures},null,2))
}
console.log(JSON.stringify({captured:inventory.length,failures}))
process.exitCode=failures.length?1:0
