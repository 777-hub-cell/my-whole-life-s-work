(function(root){
'use strict';
const VERSION='0.1.0',HEX=/^[a-f0-9]{64}$/,ID=/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,159}$/;
const CONTROLS=new Set(['text','multiline','number','boolean','select','list','json','media','secret-reference']);
const TYPES=new Set(['exec','string','message','number','list','image','media','boolean']);
const BASE=['id','kind','name','description','category','version','schemaVersion','minimumAppVersion','accountScopes','capabilities','deprecated'];
function fail(message){throw new Error('Library validation: '+message)}
function object(value){return value&&typeof value==='object'&&!Array.isArray(value)}
function keys(value,allowed){if(!object(value)||Object.keys(value).some(key=>!allowed.includes(key)))fail('unsupported fields')}
function text(value,max=1000){return typeof value==='string'&&value.length<=max}
function version(value){return typeof value==='string'&&/^\d+\.\d+\.\d+$/.test(value)}
function newer(a,b){const x=a.split('.').map(Number),y=b.split('.').map(Number);for(let i=0;i<3;i++){if(x[i]!==y[i])return x[i]>y[i]}return false}
function ports(items){
 if(!Array.isArray(items)||items.length>100)fail('invalid ports');
 const seen=new Set();
 for(const port of items){keys(port,['id','label','type','required']);if(!ID.test(port.id)||seen.has(port.id)||!text(port.label,200)||!TYPES.has(port.type)||typeof port.required!=='boolean')fail('invalid port');seen.add(port.id)}
}
function asset(value){
 if(!object(value)||!ID.test(value.id)||!text(value.name,200)||!text(value.description,4000)||!text(value.category,100)||!version(value.version)||value.schemaVersion!==1||!version(value.minimumAppVersion))fail('invalid asset');
 if(!Array.isArray(value.accountScopes)||!value.accountScopes.length||value.accountScopes.some(scope=>!['private','public'].includes(scope))||!Array.isArray(value.capabilities)||value.capabilities.some(cap=>!text(cap,160))||typeof value.deprecated!=='boolean')fail('invalid scope or compatibility');
 if(newer(value.minimumAppVersion,VERSION))fail('this Library requires a newer app');
 if(value.kind==='engine'){
  keys(value,[...BASE,'operations']);if(!Array.isArray(value.operations)||!value.operations.length||value.operations.length>500)fail('invalid Engine operations');
  const seen=new Set();for(const op of value.operations){keys(op,['id','handlerId','inputs','outputs']);if(!ID.test(op.id)||!ID.test(op.handlerId)||seen.has(op.id))fail('invalid operation');ports(op.inputs);ports(op.outputs);seen.add(op.id)}
 }else if(value.kind==='node'){
  keys(value,[...BASE,'nodeType','engineId','operationId','ports','configurationFields']);
  if(!ID.test(value.nodeType)||!ID.test(value.engineId)||!ID.test(value.operationId))fail('invalid Node reference');keys(value.ports,['inputs','outputs']);ports(value.ports.inputs);ports(value.ports.outputs);
  if(!Array.isArray(value.configurationFields)||value.configurationFields.length>100)fail('invalid configuration');
  const seen=new Set();for(const field of value.configurationFields){keys(field,['id','label','control','required','options']);if(!ID.test(field.id)||seen.has(field.id)||!text(field.label,200)||!CONTROLS.has(field.control)||typeof field.required!=='boolean'||field.options&&(!Array.isArray(field.options)||field.options.length>100||field.options.some(option=>!text(option,500))))fail('unsupported configuration field');seen.add(field.id)}
 }else{
  // Keep future asset data recoverable, but never turn it into a visual control or executable operation.
  return false;
 }
 return true;
}
async function validate(envelope,cryptoApi=root.crypto){
 keys(envelope,['schemaVersion','catalogueVersion','sha256','payload']);
 if(envelope.schemaVersion!==1||!HEX.test(envelope.sha256)||envelope.catalogueVersion!==envelope.sha256||typeof envelope.payload!=='string'||envelope.payload.length>2000000)fail('invalid snapshot');
 const bytes=new TextEncoder().encode(envelope.payload),digest=await cryptoApi.subtle.digest('SHA-256',bytes);
 const hash=Array.from(new Uint8Array(digest),value=>value.toString(16).padStart(2,'0')).join('');
 if(hash!==envelope.sha256)fail('checksum mismatch');
 let payload;try{payload=JSON.parse(envelope.payload)}catch{fail('invalid JSON')}
 keys(payload,['schemaVersion','minimumAppVersion','assets']);
 if(payload.schemaVersion!==1||!version(payload.minimumAppVersion)||newer(payload.minimumAppVersion,VERSION)||!Array.isArray(payload.assets)||payload.assets.length>2000)fail('incompatible catalogue');
 const ids=new Set(),safe=[];
 for(const item of payload.assets){if(ids.has(item?.id))fail('duplicate asset ID');ids.add(item?.id);if(asset(item))safe.push(item)}
 const engines=new Map(safe.filter(item=>item.kind==='engine').map(item=>[item.id,item]));
 for(const node of safe.filter(item=>item.kind==='node'))if(!engines.get(node.engineId)?.operations.some(op=>op.id===node.operationId))fail('unknown Engine operation');
 return{envelope,payload,assets:safe};
}
function create({storage,scope,fetchCatalogue,crypto:cryptoApi=root.crypto}){
 if(typeof scope!=='string'||!scope||typeof fetchCatalogue!=='function')throw new TypeError('A scoped Library repository is required.');
 const key='aharane-library-v1:'+scope;let inFlight=null,current=null;
 async function read(){
  if(current)return current;
  try{const saved=JSON.parse(storage.getItem(key)||'null');if(!saved)return null;const validated=await validate(saved.envelope,cryptoApi);current={...validated,fetchedAt:saved.fetchedAt,cached:true};return current}catch{return null}
 }
 function refresh(){
  if(inFlight)return inFlight;
  inFlight=(async()=>{
   const response=await fetchCatalogue(),validated=await validate(response.catalogue,cryptoApi);
   const availability={};
   if(response.availability&&typeof response.availability==='object'&&!Array.isArray(response.availability))for(const [id,state] of Object.entries(response.availability)){
    if(ID.test(id)&&object(state)&&typeof state.available==='boolean'&&typeof state.reason==='string'&&state.reason.length<=1000)availability[id]={available:state.available,reason:state.reason};
   }
   const next={...validated,availability,fetchedAt:new Date().toISOString(),cached:false};
   // A single atomic store replacement happens only after every validation has passed.
   storage.setItem(key,JSON.stringify({envelope:validated.envelope,fetchedAt:next.fetchedAt}));
   current=next;return next;
  })().finally(()=>{inFlight=null});
  return inFlight;
 }
 return{read,refresh};
}
function groups(snapshot,account){
 const result=new Map();
 for(const node of snapshot.assets.filter(item=>item.kind==='node'&&item.accountScopes.includes(account))){
  if(!result.has(node.category))result.set(node.category,{category:node.category,nodes:[]});
  result.get(node.category).nodes.push({type:node.nodeType,name:node.name,description:node.description,category:node.category,version:node.version,ports:node.ports,configurationFields:node.configurationFields,deprecated:node.deprecated,assetId:node.id,engineId:node.engineId,operationId:node.operationId});
 }
 return[...result.values()];
}
root.AharaneLibraryCache=Object.freeze({create,validate,groups,clientVersion:VERSION});
})(globalThis);
