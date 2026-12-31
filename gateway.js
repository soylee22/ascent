import {client} from './client.js'
import {expected} from './hash.js'
const $=id=>document.getElementById(id),storage='ascent-27/device-v1',encoder=new TextEncoder()
const hex=a=>[...new Uint8Array(a)].map(n=>n.toString(16).padStart(2,'0')).join('')
const bytes=s=>Uint8Array.from(s.match(/../g),n=>parseInt(n,16))
const random=n=>crypto.getRandomValues(new Uint8Array(n))
async function unlock(pass,token,box){
 const salt=box?bytes(box.salt):random(16),iv=box?bytes(box.iv):random(12)
 const input=await crypto.subtle.importKey('raw',encoder.encode(pass),'PBKDF2',false,['deriveKey'])
 const key=await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:600000},input,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
 if(box)token=new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv},key,bytes(box.cipher)))
 else box={iv:hex(iv),salt:hex(salt),cipher:hex(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,encoder.encode(token)))}
 return {token,box}
}
let box=JSON.parse(localStorage.getItem(storage)||'null')
if(box){
 $('intro').textContent='Welcome back. Unlock this device.'
 $('open').textContent='Open journal'
 $('token').disabled=true;$('credential').hidden=true;$('forget').hidden=false
}
$('forget').onclick=()=>{if(confirm('Remove the saved connection on this device? The shared journal stays on GitHub.')){localStorage.removeItem(storage);location.reload()}}
$('signin').onsubmit=async event=>{
 event.preventDefault()
 if(!box&&!$('token').value.trim().startsWith('github_pat_')){$('msg').textContent='Use a repository-only fine-grained token.';return}
 $('open').disabled=true;$('msg').textContent='Opening…'
 try{
  let unlocked=await unlock($('pass').value,$('token').value.trim(),box)
  const api=client(unlocked.token)
  let html=await api.shell()
  if(hex(await crypto.subtle.digest('SHA-256',encoder.encode(html)))!==expected)throw Error('version')
  await api.sync()
  localStorage.setItem(storage,JSON.stringify(unlocked.box))
  $('signin').reset()
  const frame=document.createElement('iframe')
  frame.title='Ascent'
  frame.setAttribute('sandbox','allow-scripts allow-downloads')
  window.addEventListener('message',async e=>{
    if(e.source!==frame.contentWindow||e.origin!=='null')return
    if(e.data?.logout){location.reload();return}
    const {changes,id}=e.data||{}
    if(!Number.isSafeInteger(id)||!Array.isArray(changes))return
    try{let value=await api.sync(changes);frame.contentWindow.postMessage({id,value},'*')}
    catch{frame.contentWindow.postMessage({id,error:'Sync failed'},'*')}
  })
  frame.srcdoc=html
  document.body.replaceChildren(frame)
 }catch(e){
 $('open').disabled=false
 $('msg').textContent=e.name==='OperationError'?'That passphrase did not unlock this device.':e.message==='version'?'App update in progress. Reload in a minute.':e.status?'GitHub refused access. Check the token and ascent-data permissions.':'Unable to connect. Check your network and browser storage.'
 }
}
