(function(root){
 const api={};
 api.validateUrl=(raw,origin)=>{const u=new URL(raw,origin);if(u.protocol!=='https:'||!/(^|\.)siscomplete\.cloud$/i.test(u.hostname)||u.origin!==origin||u.username||u.password||u.search||u.hash)throw Error('UNAPPROVED_ROUTE');return u.href};
 api.plan=(raw,origin,schemas)=>{const a=JSON.parse(raw);if(!Array.isArray(a)||!a.length||a.length>Object.keys(schemas).length)throw Error('INVALID_PLAN');const seen=new Set();return a.map(x=>{if(!x||!Object.hasOwn(schemas,x.kind)||seen.has(x.kind))throw Error('INVALID_ADAPTER');seen.add(x.kind);return {kind:x.kind,url:api.validateUrl(x.url,origin)}})};
 api.hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
 api.digest=async x=>api.hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(x))));
 api.seal=async (obj,pass)=>{if(typeof pass!=='string'||pass.length<16)throw Error('PASSPHRASE_MIN_16');const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));const material=await crypto.subtle.importKey('raw',new TextEncoder().encode(pass),'PBKDF2',false,['deriveKey']);const key=await crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},material,{name:'AES-GCM',length:256},false,['encrypt']);const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(JSON.stringify(obj)));return {format:'ASCANALYST_ENCRYPTED_V1',kdf:'PBKDF2-SHA256',iterations:600000,salt:api.hex(salt),iv:api.hex(iv),ciphertext:api.hex(ciphertext)};};
 if(typeof module!=='undefined')module.exports=api;else root.SISCore=api;
})(globalThis);
