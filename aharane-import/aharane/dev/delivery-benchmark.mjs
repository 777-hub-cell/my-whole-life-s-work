import {chromium as pw} from '@playwright/test'
import chromium from '@sparticuz/chromium'
const browser=await pw.launch({executablePath:await chromium.executablePath(),args:chromium.args.filter(arg=>arg!=='--single-process')})
try{
 const page=await browser.newPage({viewport:{width:390,height:844}})
 await page.route(/https:\/\/(fonts\.|cdnjs\.)/,route=>route.abort())
 await page.goto('http://127.0.0.1:8791/aharane/studio/')
 await page.getByRole('button',{name:'Chats',exact:true}).click()
 await page.locator('[data-chat-row]').filter({hasText:'Design collective'}).locator('[data-c]').click()
 await page.locator('[data-message-id="fixture-0129"]').waitFor()
 await page.waitForTimeout(1000)
 const id='delivery-'+Date.now(),text='Synthetic delivery '+id,at=performance.now()
 await page.request.post('http://127.0.0.1:8791/__test__/incoming',{data:{id,text}})
 await page.locator('[data-message-id="'+id+'"]').waitFor({timeout:20000})
 console.log(JSON.stringify({scenario:'Browser injection to visible message, open conversation',durationMs:+(performance.now()-at).toFixed(3),diagnostics:await page.evaluate(()=>window.AharaneStudio?.diagnostics?.()||[])},null,2))
}finally{await browser.close()}
