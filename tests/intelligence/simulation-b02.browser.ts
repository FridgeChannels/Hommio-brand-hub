// Run with the dedicated browser config, a packaged sim build and a disposable local psql wrapper.
// No network listener or third-party requests. Drive the real shared gateway and account controllers in memory.
import {expect,it,vi} from 'vitest'
import {chromium} from 'playwright'
import {Server} from 'node:http'
import {EventEmitter} from 'node:events'
import {quikrIntentMiddleware} from '../../../HommioUserExperience/server/quikr-intent.mjs'
import {readFileSync} from 'node:fs'
import {Readable} from 'node:stream'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {registeredAccess,registrationReader} from '../../../HommioUserExperience/server/quikr-pilot.mjs'

const sn='VOL-O156-B02-02AE4F2562D1E88D003BC6C75FA9E9DA'
const origin='https://b02.example.test', base=origin+'/sim/app/p/'+sn
const shop={customer_id:9017,shop_domain:'b02.myshopify.com',shopify_customer_account_client_id:'app'}
const offer={id:'dd19eab0-04b0-43af-b4ca-1cbb125620e9',title:'Local reward',threshold:15,available:true,expiresAt:'2026-02-01T05:00:00Z'}
const quote=(s:string)=>"'"+s.replaceAll("'","''")+"'"
let query:(sql:string)=>Promise<any>
vi.mock('../../src/clients/supabase.client.js',()=>({getSupabase:()=>({
  rpc:(name:string,params:any)=>{
    if(name==='hommio_card_program_context')return {maybeSingle:async()=>({data:await query(
      'select to_jsonb(c) from public.hommio_card_context('+quote(params.p_sn)+') c')})}
    if(name!=='hommio_sim_features')throw Error('Unexpected database call: '+name)
    return dbCall(name,params).then(data=>({data}))
  }
})}))
vi.mock('../../src/repositories/customer-shopify-config.repo.js',()=>({getShopifyConfigByCustomerId:()=>shop}))
vi.mock('../../src/api/shopify-customer-oauth.js',()=>({getCustomerOAuthAppConfig:()=>({customerId:9017,clientId:'app'})}))
vi.mock('../../src/shopify/customer-account.api.js',async original=>({
  ...await original<any>(),
  discoverOpenIdConfiguration:()=>({authorization_endpoint:'https://provider.test/authorize',token_endpoint:'https://provider.test/token'}),
  discoverCustomerAccountApi:()=>({graphql_api:'https://provider.test/graphql'}),
  exchangeCustomerAuthorizationCode:({code,codeVerifier}:any)=>{
    expect(code).toBe('qa-only')
    expect(codeVerifier.length).toBeGreaterThan(30)
    return {access_token:'qa-only'}
  },
  fetchShopifyCustomerProfile:()=>({id:'gid://shopify/Customer/9017001'})
}))
function dbCall(name:string,{operation,args}:any){
  return query('select public.'+name+'('+quote(operation)+','+quote(JSON.stringify(args))+'::jsonb)')
}
function database(){
  const proc=spawn(process.env.B02_LOCAL_PSQL!,[],{stdio:'pipe'})
  const lines=createInterface({input:proc.stdout})[Symbol.asyncIterator]()
  let previous=Promise.resolve(),message=''
  proc.stderr.on('data',s=>{message+=s})
  function run(sql:string){
    const work=previous.then(async()=>{
      proc.stdin.write(sql+';\n\\echo __DONE__\n')
      let last=''
      for(;;){
        const line=await lines.next()
        if(line.done)throw Error('Local PostgreSQL exited. '+message.slice(-1300))
        if(line.value==='__DONE__')return last?JSON.parse(last):null
        last=line.value
      }
    })
    previous=work.catch(()=>{})
    return work
  }
  query=run
  return async()=>{try{if(proc.exitCode===null)await run('rollback')}finally{proc.stdin.end()}}
}
async function invoke(handler:any,url:URL,method:string,headers:any,body?:string){
  const req=Object.assign(Readable.from(body?[Buffer.from(body)]:[]),{url:url.pathname+url.search,headers,method})
  const out=new Headers()
  let status=200,payload:any
  const res=Object.assign(new EventEmitter(),{
    setHeader:(k:string,v:any)=>{out.delete(k);for(const x of [v].flat())out.append(k,x)},
    getHeader:(k:string)=>out.get(k)??undefined,
    writeHead:(s:number,h:any={})=>{status=s;for(const [k,v] of Object.entries(h))res.setHeader(k,v)},
    end:(v:any)=>{payload=v}
  })
  await handler(req,res,url)
  return new Response(payload,{status,headers:out})
}
it('B02 local browser: gate, task progress, intent, OAuth return, device isolation, sign-out and claim',async()=>{
  const root=process.env.B02_BUILD!
  if(!root||!process.env.B02_LOCAL_PSQL)throw Error('Supply B02_BUILD and B02_LOCAL_PSQL for local rollback QA')
  const cleanup=database()
  let browser,page
  try{
    const fixture=readFileSync('tests/intelligence/simulation-features.sql','utf8').split(' v:=(public.hommio_sim_enter')[0]
    const ddl=['20261221031647_hommio_shared_simulation_access','20261221031811_hommio_sim_gateway_scope',
      '20261221035652_hommio_simulation_parity','20261221041506_hommio_simulation_quikr_origin','20261221082000_hommio_simulation_features','20261221083000_hommio_journey_events']
    await query('begin;\n'+ddl.map(f=>readFileSync('supabase/migrations/'+f+'.sql','utf8')).join('\n')+
      '\n'+fixture+"end $$; update public.customer_shopify_config set shop_domain='b02.myshopify.com',status='active' where customer_id=9017;"+
      "insert into sim_access.gateway_access(key_digest) values (sha256(convert_to('qa','UTF8')));"+
      "set local request.headers='{\"x-hommio-simulation-key\":\"qa\"}'")
    await query(readFileSync('tests/intelligence/journey-events.sql','utf8'))
    await query(readFileSync('supabase/intelligence/p0a-v1/observations.sql','utf8'))
    const {handleConsumerCards}=await import('../../src/api/consumer-cards.js')
    for(const [key,val] of Object.entries({PUBLIC_ORIGIN:origin,HOMMIO_CONSUMER_ORIGIN:origin,SIM_WEB_ROOT:root+'/web',
      SUPABASE_URL:'https://db.test',SIM_GATEWAY_KEY:'qa'}))vi.stubEnv(key,val)
    const server=vi.spyOn(Server.prototype,'listen').mockImplementation(function(){return this})
    await import('../../deploy/simulation/shared-gateway.mjs')
    const gateway=server.mock.instances[0].listeners('request')[0]
    server.mockRestore()
    const upstream=(url:string,opts:any)=>invoke(handleConsumerCards,new URL(url),opts.method||'GET',Object.fromEntries(new Headers(opts.headers)),opts.body)
    const access=registeredAccess(origin,registrationReader('http://127.0.0.1:4180',upstream))
    const id={sn,channel:'dtc',brand:'Local B02',appearance:{},outboundPolicy:1}
    const product={id:'acbbc901-60dc-46de-bd43-f4701c145eb0',title:'Mango Solstice',price:'$14.99',packSize:6,imageUrl:null,url:'https://b02.myshopify.com/products/mango?utm_source=test'}
    const below=Array.from({length:4},(_,i)=>({...product,title:'Other '+i,id:product.id.slice(0,-1)+(i+1),url:product.url.replace('mango','other-'+i)}))
    const pages:any={'':{products:[product,...below],banners:[],storefront:{domain:'b02.myshopify.com',origin:'https://b02.myshopify.com'}},
      '/product':{product},'/records':{points:0,coupons:[],offers:[offer]},
      '/quikr':{shortcuts:[{id:'products',label:'Find a product'},{id:'coupons',label:'Find coupons'}]},
      '/earn-surveys':{surveys:[]},'/shopping':{recipes:[],items:[]},'/community':{posts:[]}}
    const interpret=quikrIntentMiddleware('local-fixture-only')
    let classified=0
    vi.stubGlobal('fetch',async(input:any,opts:any)=>{
      const url=new URL(input)
      if(url.origin==='https://db.test'&&url.pathname==='/rest/v1/rpc/hommio_sim_gateway')
        return Response.json(await dbCall('hommio_sim_gateway',JSON.parse(opts.body)))
      if(url.href==='https://openrouter.ai/api/v1/chat/completions'){
        expect(opts.headers.Authorization).toBe('Bearer local-fixture-only')
        expect(opts.body).not.toContain(sn)
        classified++
        return Response.json({choices:[{message:{content:JSON.stringify({page:'capabilities',term:'',mode:'summary'})}}]})
      }
      if(url.origin!==origin)throw Error('External request blocked')
      if(url.pathname==='/api/consumer/quikr/intent'){
        const result=await access(Object.fromEntries(opts.headers))
        if(result.status!==200)return Response.json({},{status:result.status})
        expect(result.sn).toBe(sn)
        return invoke(interpret,url,opts.method,Object.fromEntries(opts.headers),opts.body)
      }
      if(url.pathname.startsWith('/api/consumer/cards/'+sn+'/simulation/'))return upstream(input,opts)
      const suffix=url.pathname.slice(('/api/consumer/cards/'+sn).length)
      if(url.pathname!=='/api/consumer/cards/'+sn+suffix||!pages[suffix])throw Error('Unrecognized lookup '+url.pathname)
      return Response.json({...id,...pages[suffix]})
    })
    browser=await chromium.launch({channel:'chrome',args:['--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND']})
    page=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce'})
    // Playwright's injected service worker blocker throws in cross-origin sandbox frames.
    // Bypass workers via Chrome instead. All routes are offline and external DNS is blocked.
    const cdp=await page.context().newCDPSession(page)
    await cdp.send('Network.setBypassServiceWorker',{bypass:true})
    page.setDefaultTimeout(9000)
    let failScript=false
    const errors:string[]=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.context().route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url()),path=url.pathname
      if(url.origin==='https://provider.test'&&path==='/authorize'){
        const location=new URL(url.searchParams.get('redirect_uri')!)
        expect(location.origin).toBe(origin)
        location.searchParams.set('state',url.searchParams.get('state')!)
        location.searchParams.set('code','qa-only')
        // Redirects fulfilled by Playwright escape subsequent route interception. Keep the navigation offline.
        return route.fulfill({contentType:'text/html',body:'<script>location.replace('+JSON.stringify(String(location))+')</script>'})
      }
      if(url.origin!==origin)return route.abort()
      if(path==='/media/quikr-voice-orb.webp')return route.fulfill({path:root+'/web'+path})
      // The sandbox frame is a separate Chrome process. Inline only the offline provider fixture
      // at its script tag, leaving the production frame, observation code and CSP unchanged.
      if(!failScript && /^\/sim\/assets\/main-[\w-]+\.js$/.test(path)){
        const bundle=readFileSync(root+'/web'+path.slice(4),'utf8')
        const fixture=readFileSync('tests/intelligence/journey-product.fixture.js','utf8')
        return route.fulfill({contentType:'text/javascript',body:bundle.replace(/<script src="https:\/\/cdn\.shopify\.com\/storefront\/web-components.js"[^>]*>/,()=>'<script>'+fixture)})
      }
      if(/^\/sim\/(assets|media|rewards)\//.test(path))return route.fulfill({path:root+'/web'+path.slice(4)})
      const callback=path==='/api/consumer/shopify/callback'
      if(!callback&&!path.startsWith('/sim/')){errors.push(path);return route.abort()}
      const response=await invoke(callback?handleConsumerCards:gateway,url,req.method(),await req.allHeaders(),req.postData()||'')
      const headers=Object.fromEntries(response.headers)
      if(headers['set-cookie'])headers['set-cookie']=response.headers.getSetCookie().join('\n')
      if(callback&&response.status===302){
        expect(headers.location).toBe('/sim/app/p/'+sn+'/coupons?connect=success')
        return route.fulfill({headers,contentType:'text/html',body:'<script>location.replace('+JSON.stringify(headers.location)+')</script>'})
      }
      if(!response.ok)errors.push(path+' '+response.status)
      const body=path==='/sim/p/'+sn&&req.method()==='GET'?readFileSync(root+'/gateway/entry.html'):Buffer.from(await response.arrayBuffer())
      await route.fulfill({status:response.status,headers,body})
    })
    const button=(name:string|RegExp)=>page.getByRole('button',{name,exact:true})
    const enter=async(device:string,n:number)=>{
      await page.goto(origin+'/sim/p/'+sn)
      await page.fill('#at','2026-01-0'+n+'T08:30:00-05:00')
      await page.fill('#device',device)
      const receipt=page.waitForResponse(r=>r.url().endsWith('/events')&&r.request().postDataJSON().name==='open_card')
      await button('Open card').click()
      expect((await receipt).status()).toBe(200)
    }
    const events=()=>query("select coalesce(jsonb_agg(jsonb_build_object('name',name,'device',device_id,'p',properties) order by occurred_at),'[]') from sim_access.consumer_event where simulation and sn="+quote(sn))
    await enter('B02-A',1)
    await page.locator('.card-rail-product').first().waitFor()
    await expect.poll(async()=> (await events()).find((r:any)=>r.name==='product_loaded'),{timeout:2500})
      .toMatchObject({device:'B02-A',p:{ref:product.id,price:'$14.99',packSize:6}})
    await expect.poll(async()=> (await events()).filter((r:any)=>r.name==='product_impression' && r.p.ref===product.id)).toHaveLength(1)
    const first=await events()
    expect(first.some((r:any)=>r.name==='product_loaded' && r.p.ref===below[3].id)).toBe(true)
    expect(first.some((r:any)=>r.name==='product_impression' && r.p.ref===below[3].id)).toBe(false)
    expect((await events()).filter((r:any)=>r.name==='product_loaded' && r.p.ref===product.id)).toHaveLength(1)
    await page.locator('.card-rail-product').first().click()
    const frame=page.frameLocator('iframe.shopify-product-frame')
    await frame.locator('summary').click()
    await page.waitForFunction(()=>document.querySelector('iframe')!.clientHeight>1200)
    await page.mouse.move(150,410)
    await page.mouse.wheel(0,360)
    await page.waitForTimeout(1450)
    await frame.locator('summary').click()
    await page.getByRole('button',{name:'Back',exact:true}).click()
    await expect.poll(async()=> (await events()).map((r:any)=>r.name)).toEqual(expect.arrayContaining([
      'surface_exit','product_detail','product_offer','product_details_open','product_details_close','product_details_visible','surface_scroll'
    ]))
    const evidence=await events()
    expect(evidence.find((r:any)=>r.name==='product_visible_time' && r.p.ref===product.id)?.p.durationMs).toBeGreaterThanOrEqual(1000)
    expect(evidence.some((r:any)=>r.name==='product_visible_time' && r.p.ref===below[3].id)).toBe(false)
    expect(evidence.find((r:any)=>r.name==='product_offer').p).toMatchObject({variant:'123',amount:'14.99',available:true,notForSale:true,currency:'USD'})
    expect(evidence.filter((r:any)=>r.name==='product_details_open')).toHaveLength(1)
    expect(evidence.find((r:any)=>r.name==='product_details_visible').p.durationMs).toBeGreaterThan(0)
    expect(evidence.some((r:any)=>r.name==='product_issue')).toBe(false)
    console.log('B02 journey',evidence.map((r:any)=>r.name))
    await page.getByRole('link',{name:'Coupons',exact:true}).click()
    await page.getByRole('group',{name:'Coupon lists'}).getByRole('button',{name:'Earn points'}).click()
    await button('Get coupon · Local reward').click()
    await page.getByText('1 of 4 opens this month',{exact:true}).waitFor()
    for(let i=2;i<=4;i++)await enter('B02-A',i)
    await page.goto(base+'/coupons')
    await button(/My Points 15/).waitFor()
    const tasks=page.waitForResponse(r=>r.url().endsWith('/earn-actions'))
    await page.goto(base+'/coupons?tab=earn&panel=tasks')
    expect((await (await tasks).json()).tasks[0]).toMatchObject({progress:4,target:4,state:'limited'})
    expect(await page.getByText('Monthly magnet goal').count()).toBe(0)
    await page.goto(base+'/coupons')
    await button('My Account').click()
    await page.getByRole('link',{name:'Connect with Shopify'}).click()
    await page.getByText('Connected on this browser.').waitFor()
    expect(page.url()).toContain(base+'/coupons')
    await enter('B02-B',5)
    await page.goto(base+'/coupons')
    await button('My Account').click()
    await page.getByRole('link',{name:'Connect with Shopify'}).waitFor()
    await enter('B02-A',6)
    await page.goto(base+'/coupons')
    await button('My Account').click()
    await button('Disconnect this browser').click()
    await page.getByRole('link',{name:'Connect with Shopify'}).waitFor()
    await button('Continue as guest').click()
    await button(/My Points 15/).click()
    await page.getByRole('dialog',{name:'My points'}).getByRole('button',{name:'Earn points'}).click()
    await button('Get coupon · Local reward').click()
    await button('Claim coupon').click()
    await page.getByText('SIM-dd19eab0').waitFor()
    await page.reload()
    await page.getByText('SIM-dd19eab0').waitFor()
    await page.goto(base+'/quikr')
    await page.getByRole('heading',{name:'How can I help you?'}).waitFor()
    const input=page.getByRole('textbox',{name:/Ask Quikr|Type your request/})
    await input.fill('请帮我找商品')
    await input.press('Enter')
    await page.getByText('Please ask in English.').waitFor()
    expect(classified).toBe(0)
    await input.fill('I’m new here. Could you give me a tour?')
    const result=page.waitForResponse(r=>r.url().endsWith('/quikr/intent'))
    await input.press('Enter')
    const answer=await result
    expect(answer.status()).toBe(200)
    expect(await answer.json()).toMatchObject({intent:{page:'capabilities'},status:'classified'})
    await page.locator('.quikr-capabilities').last().waitFor()
    expect(classified).toBe(1)
    await input.fill("Does Mango Solstice have caffeine? I'm looking for something to drink with dinner.")
    await input.press('Enter')
    await page.locator('.quikr-action-link').filter({hasText:'Mango Solstice'}).last().click()
    await frame.locator('summary').waitFor()
    await expect.poll(async()=> (await events()).find((r:any)=>r.name==='product_detail' && r.p.turn)).toBeTruthy()
    const chain=await events()
    const turn=chain.find((r:any)=>r.name==='product_detail' && r.p.turn).p.turn
    const same=chain.filter((r:any)=>r.p.turn===turn)
    console.log('Quikr',same.map((r:any)=>[r.name,r.p.answerState]))
    expect(same.map((r:any)=>r.name)).toEqual(expect.arrayContaining(['quikr_input','quikr_reply','quikr_result_click','product_detail']))
    expect(same.find((r:any)=>r.name==='quikr_input').p.inputMode).toBe('text')
    expect(same.find((r:any)=>r.name==='quikr_reply').p.answerState).toBe('not_listed')
    expect(JSON.stringify(chain)).not.toContain('drink with dinner')
    failScript=true
    await page.reload()
    await expect.poll(async()=> (await events()).find((r:any)=>r.name==='product_issue')).toMatchObject({p:{reason:'script_error',ref:product.id}})
    failScript=false
    expect(await query("select jsonb_build_array((select count(*) from sim_access.login),(select count(*) from sim_access.reward),(select points from sim_access.household where sn="+quote(sn)+"),(select count(*) from public.hommio_point_ledger where sn="+quote(sn)+"))")).toEqual([0,1,0,0])
    await page.goto(origin+'/sim/p/'+sn)
    await page.fill('#at','2026-02-01 08:00:00')
    await page.fill('#device','B02-A')
    await button('Open card').click()
    await page.getByRole('link',{name:'Coupons',exact:true}).click()
    await page.getByText('Available (0)',{exact:true}).waitFor()
    expect(await page.getByText('SIM-dd19eab0').count()).toBe(0)
    expect(errors).toEqual([])
    await query(readFileSync('tests/intelligence/journey-readback.sql','utf8'))
    console.log('B02 checked', await query("select jsonb_build_object('modes',count(distinct mode),'live',count(*) filter(where not simulation),'sim',count(*) filter(where simulation)) from sim_access.consumer_event where sn="+quote(sn)))
    await query('update sim_access.control set enabled=false')
    const blocked=await page.goto(origin+'/sim/p/'+sn)
    expect(blocked.status()).toBe(403)
    expect(errors).toEqual(['/sim/p/'+sn+' 403'])
  }catch(e){
    if(page)console.log('Last page',new URL(page.url()).pathname,(await page.locator('body').innerText()).slice(0,550))
    throw e
  }finally{
    await browser?.close()
    await cleanup()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  }
},90000)
