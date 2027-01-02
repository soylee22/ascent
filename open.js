const info=document.querySelector('#status'),hash=location.hash.slice(1)
let db
function local(){
 return new Promise((resolve,reject)=>{
 const request=indexedDB.open('ascent-2027-links',1)
 request.onupgradeneeded=()=>request.result.createObjectStore('vault')
 request.onerror=()=>reject(request.error)
 request.onsuccess=()=>{db=request.result;resolve()}
 })
}
async function save(k,v){
 return new Promise((ok,no)=>{const tx=db.transaction('vault','readwrite');tx.objectStore('vault').put(v,k);tx.oncomplete=()=>ok();tx.onabort=()=>no(tx.error)})
}
async function read(k){return new Promise((ok,no)=>{const r=db.transaction('vault').objectStore('vault').get(k);r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)})}
const enc=new TextEncoder(),dec=new TextDecoder()
function unpack(str){return Uint8Array.from(atob(str.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))}
function pack(arr){let s='';for(let i=0;i<arr.length;i+=8192)s+=String.fromCharCode(...arr.subarray(i,i+8192));return btoa(s)}
async function open(){
 await local()
 let key=hash?await crypto.subtle.importKey('raw',unpack(hash),'AES-GCM',false,['encrypt','decrypt']):await read('key')
 if(!key){info.textContent='Open your private Ascent link once on this device.';return}
 async function decrypt(a){return dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:a.slice(0,12)},key,a.slice(12)))}
 async function seal(value){const iv=crypto.getRandomValues(new Uint8Array(12)),out=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,enc.encode(JSON.stringify(value)));return pack(new Uint8Array([...iv,...new Uint8Array(out)]))}
 const html=await decrypt(new Uint8Array(await (await fetch('./journey.bin',{cache:'no-store'})).arrayBuffer()))
 if(hash)await save('key',key)
 let profile=await read('profile')||'Lee'
 const frame=document.createElement('iframe')
 frame.title='Ascent';frame.setAttribute('sandbox','allow-scripts allow-downloads')
 const sync=await journal({read,save,seal,decode:async value=>JSON.parse(await decrypt(unpack(value)))})
 window.addEventListener('message',async e=>{
  if(e.source!==frame.contentWindow||e.origin!=='null')return
  if(['Lee','Min'].includes(e.data?.profile)){profile=e.data.profile;await save('profile',profile);return}
  const {id,changes}=e.data||{}
  if(!Number.isSafeInteger(id)||!Array.isArray(changes))return
  try{let result=await sync(changes);frame.contentWindow.postMessage({id,...result,profile},'*')}
  catch{frame.contentWindow.postMessage({id,error:'Save unavailable'},'*')}
 })
 frame.srcdoc=html;document.body.replaceChildren(frame)
}
open().catch(()=>{info.textContent='Unable to open. Check your internet connection and use the complete private link.'})
async function journal({read,save,seal,decode}){
 let url
 async function remote(changes){
  if(!url){
   const r=await fetch('./store.bin',{cache:'no-store',signal:AbortSignal.timeout(8000)})
   if(!r.ok)throw Error()
   const config=await decode(pack(new Uint8Array(await r.arrayBuffer())))
   if(new URL(config.url).origin!=='https://firestore.googleapis.com')throw Error()
   url=config.url
  }
  const request=(endpoint,opts)=>fetch(endpoint,{credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000),...opts})
  for(let retry=0;retry<6;retry++){
   const r=await request(url)
   if(!r.ok)throw Error()
   const doc=await r.json()
   const {values}=await decode(doc.fields.payload.stringValue)
   if(!values||typeof values!=='object'||Array.isArray(values))throw Error()
   let dirty=false
   for(const [k,v] of changes){
    if(!/^x[\w-]{1,60}$/.test(k)||typeof v!=='string'||v.length>1800)throw Error()
    if((values[k]??'')===v)continue
    dirty=true
    if(v==='')delete values[k];else values[k]=v
   }
   if(!dirty)return values
   const payload=await seal({values})
   const write=await request(url+'?currentDocument.updateTime='+encodeURIComponent(doc.updateTime),{
    method:'PATCH',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({fields:{payload:{stringValue:payload}}})
   })
   if(write.ok)return values
   if(![400,409,412].includes(write.status))throw Error()
   await new Promise(ok=>setTimeout(ok,100+Math.random()*300))
  }
  throw Error()
 }
 const local=async()=>{let snapshot=await read('cache-v1');return snapshot?decode(snapshot):{data:{},pending:{}}}
 const commit=async s=>save('cache-v1',await seal(s))
 const lock=cb=>navigator.locks?navigator.locks.request('ascent-27',cb):cb()
 return async changes=>{
  let st=await lock(async()=>{
   const state=await local()
   for(const [k,v] of changes){state.pending[k]=v;if(v==='')delete state.data[k];else state.data[k]=v}
   if(changes.length)await commit(state)
   return state
  })
  let outgoing=Object.entries(st.pending).slice(0,100)
  try{
   const values=await remote(outgoing)
   return await lock(async()=>{
    let state=await local()
    for(const [k,v] of outgoing)if(state.pending[k]===v)delete state.pending[k]
    state.data=values
    for(let [k,v] of Object.entries(state.pending))if(v==='')delete state.data[k];else state.data[k]=v
    await commit(state)
    return {value:state.data,offline:Object.keys(state.pending).length>0}
   })
  }catch{
   return {value:st.data,offline:true}
  }
 }
}
