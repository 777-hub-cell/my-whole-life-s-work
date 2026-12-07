import {test,expect} from '@playwright/test'
import {createWorkflowDraft} from '../src/visual-command-builder.js'
test('builder wire endpoints track port centres after zoom, drag and live size changes',async({page,request})=>{
 const workflow=createWorkflowDraft('public')
 workflow.name='Geometry fixture'
 workflow.nodes[0].config.command='geometryfixture'
 const result=await request.post('/aharane/api/visual-commands',{data:{workflow}})
 expect(result.status()).toBe(201)
 const {id}= (await result.json()).workflow
 try{
  await page.goto('/aharane/studio/')
  await page.getByRole('button').filter({hasText:'Visual command builder'}).first().click()
  await page.locator('#wb-account').selectOption('public')
  await page.locator('#wb-saved').selectOption(id)
  const endpoints=()=>page.evaluate(()=>{
   const distance=(circle,socket)=>{
    const point=new DOMPoint(circle.cx.baseVal.value,circle.cy.baseVal.value).matrixTransform(circle.getScreenCTM())
    const rect=socket.getBoundingClientRect()
    return Math.hypot(point.x-rect.left-rect.width/2,point.y-rect.top-rect.height/2)
   }
   const wire=document.querySelector('.wb-wire')
   if(!wire)return 999
   return Math.max(...['out','in'].map((direction,i)=>distance(wire.querySelector(i?'.wb-wire-end':'.wb-wire-start'),document.querySelector('[data-direction="'+direction+'"].connected'))))
  })
  await expect.poll(endpoints).toBeLessThan(1)
  for(const sign of ['+','+','-']){
   await page.locator('[data-wb-zoom="'+sign+'"]').click();await expect.poll(endpoints).toBeLessThan(1)
  }
  const handle=page.locator('[data-wb-drag]').first()
  await handle.scrollIntoViewIfNeeded()
  const box=await handle.boundingBox()
  await page.mouse.move(box.x+22,box.y+12);await page.mouse.down();await page.mouse.move(box.x+60,box.y+48,{steps:6});await page.mouse.up()
  await expect(page.locator('#wb-save-state')).toContainText('Unsaved')
  await expect(page.locator('[data-wb-test]')).toBeDisabled()
  await expect.poll(endpoints).toBeLessThan(1)
  await page.locator('.wb-node-head').first().evaluate(el=>{el.style.paddingTop='38px'})
  await expect.poll(endpoints).toBeLessThan(1)
  await page.locator('[data-wb-save]').click()
  await expect(page.locator('#wb-save-state')).toHaveText('Saved')
  await page.locator('[data-wb-test]').click()
  await expect(page.locator('.wb-test-result')).toContainText('"ok": true')
 }finally{expect((await request.delete('/aharane/api/visual-commands/'+id,{data:{confirm:true}})).status()).toBe(200)}
})
test('denied outbox storage preserves composer text and sends no request',async({page})=>{
 await page.goto('/aharane/studio/')
 await page.getByRole('button',{name:'Chats',exact:true}).click()
 await page.locator('[data-chat-row]').filter({hasText:'Design collective'}).locator('[data-c]').click()
 await page.locator('[data-message-id="fixture-0129"]').waitFor()
 await page.evaluate(()=>{
  const original=IDBObjectStore.prototype.put
  IDBObjectStore.prototype.put=function(record,...rest){
   if(this.name==='records'&&record?.type==='outbox')throw new DOMException('Synthetic quota denial','QuotaExceededError')
   return original.call(this,record,...rest)
  }
 })
 const sends=[];page.on('request',request=>{if(request.method()==='POST'&&request.url().endsWith('/send'))sends.push(request.url())})
 const composer=page.getByRole('textbox',{name:'Message',exact:true})
 await composer.fill('Synthetic unsent draft')
 await page.getByRole('button',{name:'Send message',exact:true}).click()
 await expect(page.locator('#toast')).toContainText(/browser storage is unavailable/i)
 await expect(composer).toHaveValue('Synthetic unsent draft');expect(sends).toHaveLength(0)
})
