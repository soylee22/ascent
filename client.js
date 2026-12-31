const root='https://api.github.com/repos/soylee22/ascent-data/contents/'
function encode(s){let bytes=new TextEncoder().encode(s),r='';for(let i=0;i<bytes.length;i+=8192)r+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(r)}
export function client(token,request=fetch){
 async function api(path,body,raw=false){
  const response=await request(root+path,{method:body?'PUT':'GET',credentials:'omit',redirect:'error',cache:'no-store',headers:{Authorization:'Bearer '+token,Accept:raw?'application/vnd.github.raw+json':'application/vnd.github+json',...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(20000)})
  if(!response.ok)throw Object.assign(new Error('GitHub '+response.status),{status:response.status})
  return raw?response.text():response.json()
 }
 return {shell:()=>api('ascent.html',null,true),async sync(changes=[]){
 if(!Array.isArray(changes)||changes.length>100||changes.some(([k,v])=>!/^x[\w-]{1,60}$/.test(k)||typeof v!=='string'||v.length>1800))throw Error('Invalid update')
 for(let i=0;i<5;i++){
 const file=await api('journal.json')
 const data=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(file.content),c=>c.charCodeAt(0))))
 if(!changes.length)return data
 for(const [k,v] of changes){if(v==='')delete data[k];else data[k]=v}
 const content=encode(JSON.stringify(data)+'\n')
 if(content.length>1320000)throw Error('Journal size limit')
 try{await api('journal.json',{message:'Save journal changes',sha:file.sha,content});return data}
 catch(e){if(e.status!==409&&e.status!==422)throw e;await new Promise(r=>setTimeout(r,200*(i+1)))}
 }
 throw Error('Conflict. Retry.')
 }}
}
