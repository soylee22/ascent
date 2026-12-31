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
 let url, offline=false
 async function route(){
  const r=await fetch('https://api.github.com/repos/soylee22/ascent/contents/endpoint.txt?ref=relay',{cache:'no-store',signal:AbortSignal.timeout(7000)})
  if(!r.ok)throw Error()
  const t=await decode(atob((await r.json()).content))
  if(!/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(t.url))throw Error()
  url=t.url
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
   if(!url)await route()
   const nonce=Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('')
   const r=await fetch(url+'/journal',{method:'POST',body:await seal({time:Date.now(),nonce,changes:outgoing}),credentials:'omit',redirect:'error',signal:AbortSignal.timeout(13000)})
   if(!r.ok)throw Error()
   const obj=await decode(await r.text())
   if(obj.nonce!==nonce)throw Error()
   return await lock(async()=>{
    let state=await local()
    for(const [k,v] of outgoing)if(state.pending[k]===v)delete state.pending[k]
    state.data=obj.values
    for(let [k,v] of Object.entries(state.pending))if(v==='')delete state.data[k];else state.data[k]=v
    await commit(state)
    return {value:state.data,offline:Object.keys(state.pending).length>0}
   })
  }catch{
   url=null
   return {value:st.data,offline:true}
  }
 }
}
