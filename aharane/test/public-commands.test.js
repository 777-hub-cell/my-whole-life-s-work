import test from 'node:test'
import assert from 'node:assert/strict'
import { loadCommandRegistry, dispatchCommand } from '../src/command-registry.js'
const registry=await loadCommandRegistry(new URL('../commands/',import.meta.url),{scope:'public'})
const fixtures=[
  {
    "name": "uppercase",
    "input": "hello Lagos",
    "expected": "HELLO LAGOS"
  },
  {
    "name": "lowercase",
    "input": "HELLO Lagos",
    "expected": "hello lagos"
  },
  {
    "name": "titlecase",
    "input": "hello LAGOS",
    "expected": "Hello Lagos"
  },
  {
    "name": "reverse",
    "input": "Hello 👋",
    "expected": "👋 olleH"
  },
  {
    "name": "wordcount",
    "input": "Hello Lagos\nToday",
    "expected": "{\"words\":3,\"characters\":17,\"lines\":2}"
  },
  {
    "name": "trimlines",
    "input": " first \n second ",
    "expected": "first\nsecond"
  },
  {
    "name": "slug",
    "input": "Hello Lagos!",
    "expected": "hello-lagos"
  },
  {
    "name": "sortlines",
    "input": "zebra\napple",
    "expected": "apple\nzebra"
  },
  {
    "name": "uniquelines",
    "input": "a\nb\na",
    "expected": "a\nb"
  },
  {
    "name": "rot13",
    "input": "Hello",
    "expected": "Uryyb"
  },
  {
    "name": "replace",
    "input": "hello world | world | Lagos",
    "expected": "hello Lagos"
  },
  {
    "name": "extracturls",
    "input": "visit https://example.com now",
    "expected": "https://example.com"
  },
  {
    "name": "base64encode",
    "input": "Lagos",
    "expected": "TGFnb3M="
  },
  {
    "name": "base64decode",
    "input": "TGFnb3M=",
    "expected": "Lagos"
  },
  {
    "name": "urlencode",
    "input": "hello Lagos",
    "expected": "hello%20Lagos"
  },
  {
    "name": "urldecode",
    "input": "hello%20Lagos",
    "expected": "hello Lagos"
  },
  {
    "name": "hexencode",
    "input": "Hi",
    "expected": "4869"
  },
  {
    "name": "hexdecode",
    "input": "4869",
    "expected": "Hi"
  },
  {
    "name": "sha256",
    "input": "abc",
    "expected": "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
  },
  {
    "name": "sha512",
    "input": "abc",
    "expected": "ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f"
  },
  {
    "name": "jsonformat",
    "input": "{\"a\":1}",
    "expected": "{\n  \"a\": 1\n}"
  },
  {
    "name": "jsonminify",
    "input": "{ \"a\": 1 }",
    "expected": "{\"a\":1}"
  },
  {
    "name": "jsonkeys",
    "input": "{\"a\":1,\"b\":2}",
    "expected": "a\nb"
  },
  {
    "name": "jsonget",
    "input": "{\"a\":{\"b\":3}} | a.b",
    "expected": "3"
  },
  {
    "name": "sum",
    "input": "2 3 5",
    "expected": "10"
  },
  {
    "name": "product",
    "input": "2 3 5",
    "expected": "30"
  },
  {
    "name": "mean",
    "input": "2 4 6",
    "expected": "4"
  },
  {
    "name": "median",
    "input": "8 1 4 2",
    "expected": "3"
  },
  {
    "name": "range",
    "input": "3 8 2",
    "expected": "{\"min\":2,\"max\":8,\"range\":6}"
  },
  {
    "name": "variance",
    "input": "2 4 6",
    "expected": "2.6666666666666665"
  },
  {
    "name": "gcd",
    "input": "24 18",
    "expected": "6"
  },
  {
    "name": "lcm",
    "input": "6 8",
    "expected": "24"
  },
  {
    "name": "factorial",
    "input": "5",
    "expected": "120"
  },
  {
    "name": "prime",
    "input": "97",
    "expected": "97 is prime."
  },
  {
    "name": "fibonacci",
    "input": "10",
    "expected": "55"
  },
  {
    "name": "percentage",
    "input": "15 | 200",
    "expected": "30"
  },
  {
    "name": "percentchange",
    "input": "100 | 125",
    "expected": "25%"
  },
  {
    "name": "round",
    "input": "3.14159 | 2",
    "expected": "3.14"
  },
  {
    "name": "temperature",
    "input": "100 | C",
    "expected": "212 °F"
  },
  {
    "name": "distance",
    "input": "1 | km | m",
    "expected": "1000 m"
  },
  {
    "name": "mass",
    "input": "1 | kg | g",
    "expected": "1000 g"
  },
  {
    "name": "duration",
    "input": "3661",
    "expected": "1h 1m 1s"
  },
  {
    "name": "unix",
    "input": "2026-01-01",
    "expected": "1767225600"
  },
  {
    "name": "fromunix",
    "input": "0",
    "expected": "1970-01-01T00:00:00.000Z"
  },
  {
    "name": "dateadd",
    "input": "2026-01-01 | 2",
    "expected": "2026-01-03"
  },
  {
    "name": "datediff",
    "input": "2026-01-01 | 2026-01-04",
    "expected": "3 days"
  },
  {
    "name": "weekday",
    "input": "2026-01-01",
    "expected": "Thursday"
  },
  {
    "name": "timezone",
    "input": "2026-01-01T12:00:00Z | Africa/Lagos",
    "expected": "01/01/2026, 13:00:00"
  },
  {
    "name": "hexrgb",
    "input": "#ff8000",
    "expected": "rgb(255, 128, 0)"
  },
  {
    "name": "rgbhex",
    "input": "255 128 0",
    "expected": "#ff8000"
  },
  {
    "name": "contrast",
    "input": "#000000 | #ffffff",
    "expected": "21.00:1"
  }
]
for(const {name,input,expected} of fixtures) test('public '+name+' computes a known result',async()=>{
  const replies=[]
  await registry.commands.get(name).run({rawArgs:input,prefix:'!',reply:async value=>replies.push(value)})
  assert.deepEqual(replies,[expected])
})
for(const name of ["uppercase","lowercase","titlecase","reverse","wordcount","trimlines","slug","sortlines","uniquelines","rot13","replace","extracturls","base64encode","base64decode","urlencode","urldecode","hexencode","hexdecode","sha256","sha512","jsonformat","jsonminify","jsonkeys","jsonget","sum","product","mean","median","range","variance","gcd","lcm","factorial","prime","fibonacci","percentage","percentchange","round","temperature","distance","mass","duration","unix","fromunix","dateadd","datediff","weekday","timezone","hexrgb","rgbhex","contrast","choose","dice","randomhex","uuid"]) test('public '+name+' rejects missing input',async()=>{
  const replies=[]
  await registry.commands.get(name).run({rawArgs:'',prefix:'!',reply:async value=>replies.push(value)})
  assert.match(replies[0],/^Cannot run /)
  assert.match(replies[0],/Usage:/)
})
test('random commands validate bounds and produce the advertised values',async()=>{
  const run=async(name,input)=>{let output;await registry.commands.get(name).run({rawArgs:input,prefix:'!',reply:async value=>{output=value}});return output}
  assert.ok(['Tea','Coffee'].includes(await run('choose','Tea | Coffee')))
  const dice=JSON.parse(await run('dice','20 | 6'))
  assert.equal(dice.rolls.length,20)
  assert.ok(dice.rolls.every(n=>Number.isInteger(n)&&n>=1&&n<=6))
  assert.equal(dice.total,dice.rolls.reduce((a,b)=>a+b,0))
  assert.match(await run('randomhex','16'),/^[a-f0-9]{32}$/)
  assert.match(await run('uuid','1'),/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/)
  assert.match(await run('dice','1000000 | 6'),/^Cannot run/)
  assert.match(await run('base64decode','invalid!'),/^Cannot run/)
  assert.match(await run('hexdecode','ff'),/^Cannot run/)
  assert.match(await run('jsonget','{"safe":1} | __proto__'),/^Cannot run/)
  assert.match(await run('sum','1e308 1e308'),/^Cannot run/)
})
test('command inventory has distinct source implementations, usage and examples',()=>{
  assert.equal(registry.canonical.length,84)
  for(const category of ["fun","game","media","info","ai"]) assert.ok(registry.canonical.some(c=>c.category===category),category)
  for(const c of registry.canonical) {
    assert.equal(c.scope,'public')
    assert.ok(c.category && c.description && c.usage && c.example,c.name)
    assert.equal(typeof c.run,'function')
  }
})
test('help resolves nested categorized commands and hides group admin commands in DMs',async()=>{
 const replies=[]
 const jid='2348077777777@s.whatsapp.net'
 const auth={source:'direct',sessionId:'public',remoteJid:jid,senderJid:jid,message:{key:{id:'m',remoteJid:jid,fromMe:false},message:{conversation:'!help'}}}
 await dispatchCommand({registry,rawText:'!help',auth,context:{reply:async v=>replies.push(v)}})
 assert.ok(replies[0].includes('!sha256'))
 assert.ok(!replies[0].includes('!setsubject'))
 await dispatchCommand({registry,rawText:'!help temperature',auth,context:{reply:async v=>replies.push(v)}})
 assert.match(replies[1],/Usage: !temperature/)
 assert.match(replies[1],/100 \| C/)
})
