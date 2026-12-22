import {beforeEach,expect,it,vi} from "vitest";
import {inviteMember,mailOrigin,sendBrandMail} from "../../src/lib/auth/brand-email.js";
import {handleBrandEmail} from "../../src/api/auth/brand-email.js";
import {Readable} from "node:stream";
import {ServerResponse,type IncomingMessage} from "node:http";
const mocks=vi.hoisted(()=>({rpc:vi.fn(),signInWithPassword:vi.fn(),setSession:vi.fn(),generateLink:vi.fn(),verifyOtp:vi.fn(),updateUser:vi.fn(),signOut:vi.fn()}));
vi.mock("../../src/lib/supabase/admin.js",()=>({getSupabase:()=>({rpc:mocks.rpc,auth:{admin:mocks}})}));
vi.mock("../../src/lib/supabase/server.js",()=>({createSupabaseServer:()=>({auth:mocks})}));
vi.mock("@supabase/supabase-js",()=>({createClient:()=>({auth:mocks})}));
const tenant='11111111-1111-1111-1111-111111111111';
const client='22222222-2222-2222-2222-222222222222';
const oauth='https://login.microsoftonline.com/'+tenant+'/oauth2/v2.0/token';
const send='https://graph.microsoft.com/v1.0/users/noreply@hommio.ai/sendMail';
const http=vi.fn();
vi.stubGlobal('fetch',http);
vi.stubEnv('HOMMIO_GRAPH_TENANT_ID',tenant);
vi.stubEnv('HOMMIO_GRAPH_CLIENT_ID',client);
vi.stubEnv('HOMMIO_GRAPH_CLIENT_SECRET','test+secret&value');
const accepted=()=>new Response(null,{status:202});
beforeEach(()=>{
  mocks.rpc.mockReset().mockResolvedValue({data:true});
  mocks.updateUser.mockReset().mockResolvedValue({error:null});
  http.mockReset().mockImplementation(async (url:string)=>url===oauth
    ?Response.json({access_token:'mock-access',expires_in:3600}):accepted());
});
vi.stubEnv('HOMMIO_AUTH_ORIGIN','https://brand.test');
vi.stubEnv('SUPABASE_ANON_KEY','test');
vi.stubEnv('SUPABASE_URL','https://db.test');
let lastCookies="";
async function request(action:string,body:object,origin='https://brand.test'){
 const req=Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]),{method:'POST',headers:{host:'brand.test',origin,'content-type':'application/json'}}) as unknown as IncomingMessage;
 const res=new ServerResponse(req);
 let raw='';
 res.end=((s:string)=>{raw=s;return res}) as typeof res.end;
 await handleBrandEmail(req,res,action);
 lastCookies=String(res.getHeader("Set-Cookie"));
 return [res.statusCode,JSON.parse(raw)];
}
it('uses the fixed sender, trusted URLs, encoded workspace and no inviter email',async()=>{
 await sendBrandMail('staff@example.test','invite','a'.repeat(64),{brand:'A & <shop>',inviter:'owner@example.test'});
 const [endpoint,auth]=http.mock.calls[0];
 expect(endpoint).toBe(oauth);
 expect(auth.method).toBe('POST');
 expect(Object.fromEntries(new URLSearchParams(auth.body))).toEqual({
   client_id:client,client_secret:'test+secret&value',grant_type:'client_credentials',scope:'https://graph.microsoft.com/.default'
 });
 const [target,post]=http.mock.calls[1];
 expect(target).toBe(send);
 expect(post.method).toBe('POST');
 expect(new Headers(post.headers).get('authorization')).toBe('Bearer mock-access');
 expect(post.redirect).toBe('error');
 const {message,saveToSentItems}=JSON.parse(post.body);
 expect(saveToSentItems).toBe(false);
 expect(message.from.emailAddress).toEqual({name:'HOMMIO Brand Hub',address:'noreply@hommio.ai'});
 expect(message.toRecipients).toEqual([{emailAddress:{address:'staff@example.test'}}]);
 expect(message.body.contentType).toBe('HTML');
 expect(message.body.content).toContain('A &amp; &lt;shop&gt;');
 expect(post.body).not.toContain('owner@example.test');
 expect(message.body.content).toContain('https://brand.test/login#invite='+'a'.repeat(64));
 await sendBrandMail('staff@example.test','reset','abc123');
 expect(http).toHaveBeenCalledTimes(3);
 expect(JSON.parse(http.mock.calls[2][1].body).message.body.content).toContain('https://brand.test/login#reset=abc123');
});
it('disables mail when app credentials are missing or the tenant is not a directory ID',async()=>{
 for(const key of ['HOMMIO_GRAPH_TENANT_ID','HOMMIO_GRAPH_CLIENT_ID','HOMMIO_GRAPH_CLIENT_SECRET']){
   const previous=process.env[key];
   try {
     vi.stubEnv(key,'');
     expect(mailOrigin()).toBeNull();
     await expect(sendBrandMail('staff@example.test','reset','proof')).rejects.toThrow();
   } finally {vi.stubEnv(key,previous)}
 }
 try {
   vi.stubEnv('HOMMIO_GRAPH_TENANT_ID','common');
   expect(mailOrigin()).toBeNull();
 } finally {vi.stubEnv('HOMMIO_GRAPH_TENANT_ID',tenant)}
 expect(http).not.toHaveBeenCalled();
});
it('refreshes a rejected access token once and honours bounded throttling',async()=>{
 let rejected=false,throttled=false;
 http.mockImplementation(async(url:string)=>{
   if(url===oauth)return Response.json({access_token:'new-access',expires_in:3600});
   if(!rejected){rejected=true;return new Response(null,{status:401})}
   if(!throttled){throttled=true;return new Response(null,{status:429,headers:{'Retry-After':'0'}})}
   return accepted();
 });
 await sendBrandMail('staff@example.test','reset','secret');
 const sends=http.mock.calls.filter(([url])=>url===send);
 expect(sends).toHaveLength(3);
 expect(new Headers(sends[2][1].headers).get('authorization')).toBe('Bearer new-access');
});
it('does not leak provider contents or repeat uncertain submissions and cancels failed grants',async()=>{
 http.mockImplementation(async(url:string)=>url===oauth?Response.json({access_token:'mock-access',expires_in:3600})
   :new Response('private-response',{status:403}));
 mocks.rpc.mockResolvedValueOnce({data:{email:'staff@example.test',brand:'Citrus',id:'item'}}).mockResolvedValueOnce({data:true});
 await expect(inviteMember('actor','invite','staff@example.test',null)).rejects.toThrow('Delivery failed');
 expect(mocks.rpc).toHaveBeenLastCalledWith('hommio_invitation',expect.objectContaining({
   p_action:'failed',p_id:'item',p_hash:mocks.rpc.mock.calls[0][1].p_hash
 }));
 expect(http.mock.calls.filter(([url])=>url===send)).toHaveLength(1);
 http.mockReset().mockImplementation(async(url:string)=>url===oauth?Response.json({access_token:'mock-access',expires_in:3600})
   :new Response('private-response',{status:500}));
 await expect(sendBrandMail('staff@example.test','reset','secret')).rejects.toThrow(/^Microsoft Graph.*500$/);
 expect(http.mock.calls.filter(([url])=>url===send)).toHaveLength(1);
});
it('returns a neutral response, excludes Shopify identities and throttles duplicate requests',async()=>{
 mocks.rpc.mockResolvedValueOnce({data:null}).mockResolvedValue({data:true});
 mocks.generateLink.mockResolvedValue({data:{properties:{hashed_token:'abc123'},user:{email:'staff@example.test'}}});
 const missing=await request('forgot',{email:'unknown@example.test'});
 expect(missing[0]).toBe(200);
 for(const email of ['staff@example.test','staff@example.test','shop@shopify.hommio.invalid'])expect(await request('forgot',{email})).toEqual(missing);
 await new Promise(resolve=>setImmediate(resolve));
 expect(mocks.generateLink).toHaveBeenCalledTimes(1);
 expect(mocks.generateLink).toHaveBeenCalledWith({type:'recovery',email:'staff@example.test'});
});
it('requires a valid recovery proof even in an authenticated browser',async()=>{
 const input={token:'c'.repeat(64),password:'Strong.example1!'};
 expect((await request('reset',input,'https://evil.test'))[0]).toBe(403);
 mocks.verifyOtp.mockResolvedValueOnce({error:{}}).mockResolvedValue({data:{user:{id:'user',email:'staff@example.test'},session:{}}});
 expect((await request('reset',input))[0]).toBe(400);
 expect(mocks.updateUser).not.toHaveBeenCalled();
 mocks.updateUser.mockResolvedValue({error:null});
 expect((await request('reset',input))[0]).toBe(200);
 expect(mocks.verifyOtp).toHaveBeenCalledWith({type:'recovery',token_hash:input.token});
 expect(mocks.updateUser).toHaveBeenCalledWith({password:input.password});
});

it('accepts the existing mailbox invitation without signing in or changing a password',async()=>{
 const token='b'.repeat(64);
 mocks.rpc.mockResolvedValueOnce({data:{existing:true,email:'staff@example.test',brand:'Citrus'}})
   .mockResolvedValueOnce({data:null}).mockResolvedValueOnce({data:{id:'membership'}});
 expect(await request('accept',{token})).toEqual([200,{ok:true,accepted:true}]);
 expect(mocks.rpc).toHaveBeenCalledWith('hommio_accept_email_invitation',{p_hash:expect.stringMatching(/^[a-f0-9]{64}$/)});
});

it.each(['same_password','weak_password'])('lets the same reset form correct %s once verified',async(code)=>{
 const token='r'.repeat(64);
 mocks.verifyOtp.mockReset().mockResolvedValueOnce({data:{user:{id:'recipient',email:'staff@example.test'},session:{}}})
   .mockResolvedValue({error:{code:'otp_expired'}});
 mocks.signOut.mockClear();
 mocks.updateUser.mockReset().mockResolvedValueOnce({error:{code}}).mockResolvedValue({error:null});
 const [status,body]=await request('reset',{token,password:'Previous.Password1'});
 expect(status).toBe(400);
 expect(body.retry).toEqual(expect.any(String));
 expect(mocks.signOut).not.toHaveBeenCalled();
 const correction={token,retry:body.retry,password:'Changed.Password2'};
 expect((await request('reset',{...correction,token:'x'.repeat(64)}))[0]).toBe(410);
 expect(await request('reset',correction)).toEqual([200,{ok:true}]);
 expect(mocks.verifyOtp).toHaveBeenCalledTimes(1);
 expect(mocks.signOut).toHaveBeenCalledTimes(1);
 expect((await request('reset',correction))[0]).toBe(410);
 expect(mocks.updateUser).toHaveBeenCalledTimes(2);
});

it('signs in the invited passwordless member and selects only the granted workspace',async()=>{
 const email='staff@example.test', password='Some-Local-Pass123!';
 const membership='b905445e-3266-475e-a80e-0dab7a66f6ab';
 mocks.rpc.mockResolvedValueOnce({data:{existing:true,email,brand:'Citrus'}})
   .mockResolvedValueOnce({data:{firstPassword:true}}).mockResolvedValueOnce({data:{id:membership,userId:'recipient'}});
 mocks.signInWithPassword.mockResolvedValueOnce({data:{user:{id:'recipient',email},session:{}}});
 mocks.setSession.mockResolvedValueOnce({error:null});
 expect(await request('accept',{token:'d'.repeat(64),password})).toEqual([200,{ok:true}]);
 expect(mocks.signInWithPassword).toHaveBeenCalledWith({email,password});
 expect(lastCookies).toContain('hommio_team='+membership);
 expect(http).not.toHaveBeenCalled();
});

it('expires the reset retry even after a second password rejection',async()=>{
 vi.useFakeTimers();
 try {
  const input={token:'t'.repeat(64),password:'Previous.Password1'};
  mocks.verifyOtp.mockResolvedValueOnce({data:{user:{id:'recipient',email:'staff@example.test'},session:{}}});
  mocks.updateUser.mockReset().mockResolvedValue({error:{code:'same_password'}});
  mocks.signOut.mockReset().mockResolvedValue({});
  const [,first]=await request('reset',input);
  vi.advanceTimersByTime(4*60_000);
  const [,second]=await request('reset',{...input,retry:first.retry});
  expect(second.retry).toEqual(expect.any(String));
  expect(second.retry).not.toBe(first.retry);
  vi.advanceTimersByTime(60_000);
  expect((await request('reset',{...input,retry:second.retry}))[0]).toBe(410);
  expect(mocks.signOut).toHaveBeenCalledTimes(1);
  expect(mocks.updateUser).toHaveBeenCalledTimes(2);
 } finally {vi.useRealTimers()}
});

it('sets the first password only with a verified mailbox proof and an eligible membership',async()=>{
 const input={token:'e'.repeat(64),password:'A.Sample.Pass123!'};
 const email='first@example.test';
 mocks.verifyOtp.mockResolvedValue({data:{user:{id:'recipient',email},session:{}}});
 mocks.updateUser.mockClear();
 mocks.rpc.mockResolvedValueOnce({data:false});
 expect((await request('setup',input))[0]).toBe(400);
 expect(mocks.updateUser).not.toHaveBeenCalled();
 mocks.rpc.mockResolvedValueOnce({data:true}).mockResolvedValueOnce({data:true});
 expect(await request('setup',input)).toEqual([200,{ok:true,email}]);
 expect(mocks.updateUser).toHaveBeenCalledWith({password:input.password});
});
