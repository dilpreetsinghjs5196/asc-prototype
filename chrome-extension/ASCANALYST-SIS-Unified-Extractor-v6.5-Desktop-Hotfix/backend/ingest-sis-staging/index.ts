// Supabase Edge Function. Requires staging.sql, configured SUPABASE_URL and SUPABASE_ANON_KEY.
// Keep JWT verification enabled. This endpoint only stages, never certifies.
const headers={"Content-Type":"application/json","Cache-Control":"no-store"};
const reply=(x:unknown,status=200)=>new Response(JSON.stringify(x),{status,headers});
async function digest(o:Record<string,unknown>){const {sha256,...rest}=o;const a=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(rest)));return Array.from(new Uint8Array(a),n=>n.toString(16).padStart(2,'0')).join('')===sha256;}
Deno.serve(async req=>{try{
 if(req.method!=='POST')return reply({error:'METHOD'},405);
 const token=req.headers.get('Authorization');if(!token?.startsWith('Bearer '))return reply({error:'AUTH'},401);
 const reader=req.body?.getReader();if(!reader)return reply({error:'EMPTY'},400);let size=0;const chunks:Uint8Array[]=[];while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>4500000){await reader.cancel();return reply({error:'SIZE'},413);}chunks.push(value);}
 const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}
 const b=JSON.parse(new TextDecoder().decode(bytes));if(!b||b.schema_version!=='6.0-batch'||b.status!=='PARTIAL_UNCERTIFIED'||!Array.isArray(b.records)||b.records.length>11||!await digest(b))return reply({error:'BATCH'},400);
 for(const r of b.records){if(r.schema_version!=='6.0-staging'||r.status!=='PARTIAL_UNCERTIFIED'||!Array.isArray(r.rows)||r.row_count!==r.rows.length||!await digest(r))return reply({error:'RECORD'},400);}
 const url=Deno.env.get('SUPABASE_URL'),key=Deno.env.get('SUPABASE_ANON_KEY'),service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');if(!url||!key||!service)return reply({error:'CONFIG'},503);
 const auth=await fetch(url+'/auth/v1/user',{headers:{Authorization:token,apikey:key}});if(!auth.ok)return reply({error:'AUTH'},401);const user=await auth.json();if(!user.id)return reply({error:'AUTH'},401);const r=await fetch(url+'/rest/v1/rpc/ingest_sis_staging',{method:'POST',headers:{Authorization:'Bearer '+service,apikey:service,'Content-Type':'application/json'},body:JSON.stringify({p_payload:b,p_user_id:user.id})});if(!r.ok)return reply({error:'STAGING_REJECTED'},r.status===401?401:403);return reply(await r.json());
 }catch{return reply({error:'INVALID_REQUEST'},400);}});
