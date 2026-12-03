import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import vm from 'node:vm'
const context = { Date, console }
vm.runInNewContext(await readFile(new URL('../control-centre/product-core.js', import.meta.url),'utf8'),context)
const {connectionProblem,createLiveConnection} = context.AharaneCore

test('builder refuses occupied inputs, exec fan-out and cycles, allowing data fan-out',()=>{
 const from=(id,type='exec')=>({direction:'out',nodeId:id,socketId:'next',type})
 const to=(id,type='exec')=>({direction:'in',nodeId:id,socketId:'in',type})
 const edge={from:'a',fromSocket:'next',to:'b',toSocket:'in'}
 const check=(a,b)=>connectionProblem(a,b,[edge],()=>true)
 assert.match(check(from('c'),to('b')),/input already/)
 assert.match(check(from('a'),to('c')),/output already/)
 assert.match(check(from('b'),to('a')),/cycle/)
 assert.equal(check(from('a','string'),to('c','string')),'')
 assert.match(check(from('d','string'),to('c','number')),/different types/)
})

test('a late event or duplicate close from an old Studio socket cannot affect the replacement',()=>{
 let timer;let retries=0,syncs=0,events=0
 const sockets=[]
 class Socket {constructor(){sockets.push(this)} close(){this.onclose?.()}}
 const timers={setTimeout(fn){retries++;timer=fn;return 1},clearTimeout(){},setInterval(){return 2},clearInterval(){}}
 const live=createLiveConnection({url:'ws://fixture',WebSocket:Socket,timers,onEvent:()=>events++,onSync:()=>syncs++})
 live.start();sockets[0].onopen();sockets[0].onclose();sockets[0].onclose();assert.equal(retries,1)
 timer();sockets[1].onopen();sockets[0].onopen();sockets[0].onmessage({data:'{"type":"chat.changed"}'});sockets[0].onerror()
 assert.equal(syncs,2);assert.equal(events,0);assert.equal(retries,1)
 live.stop();sockets[1].onmessage({data:'{"type":"chat.changed"}'});assert.equal(events,0)
})
