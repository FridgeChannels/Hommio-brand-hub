// Explicit live QA opt-in. Exercise the deployed product in an isolated mobile browser.
// The ordinary route is read-only. Never submit a checkout or follow a store link here.
const {chromium} = require('playwright')
const assert = require('node:assert/strict')
const {randomUUID} = require('node:crypto')
const {resolve} = require('node:path')
const {SIM_QA_SN:sn, SIM_QA_BANNER:banner} = process.env
assert.match(sn || '', /^[A-Z0-9-]{4,80}$/)
assert.match(banner || '', /^[a-z0-9]+$/)
const origin='https://tapnext.hommio.ai', card='/p/'+sn
const device='qa-store-'+randomUUID().slice(0,8)
async function check(browser,sim) {
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true})
  const page=await context.newPage()
  page.setDefaultTimeout(22000)
  const failures=[]
  page.on('requestfailed',r=>{
    const u=new URL(r.url())
    if(u.hostname.endsWith('shopify.com')) console.log(sim?'sim':'ordinary',u.hostname,r.failure()?.errorText)
  })
  const cartPaths=[]
  const candidate=process.env.SIM_CANDIDATE
  const fallback=sim && process.env.SIM_FAIL_COMPONENT==='1'
  const url=origin+(sim?'/sim/app':'')+card+'/store?banner='+banner
  await context.route('**/*',async r=>{
    const req=r.request(), u=new URL(req.url())
    if(fallback && u.hostname==='cdn.shopify.com' && u.pathname==='/storefront/web-components.js')return r.abort()
    if(fallback && req.isNavigationRequest() && ['https://shop.hommio.ai','https://bmyvk3-td.myshopify.com'].includes(u.origin) && u.pathname.startsWith('/products/')){
      cartPaths.push(u.pathname)
      return r.fulfill({contentType:'text/plain',body:'Product fallback intercepted before leaving the browser.'})
    }
    if(req.isNavigationRequest() && u.origin==='https://shop.hommio.ai' && u.pathname.startsWith('/cart/')){
      cartPaths.push(u.pathname)
      return r.fulfill({contentType:'text/plain',body:'Checkout intercepted before leaving the browser.'})
    }
    if(req.isNavigationRequest() && u.origin!==origin) {failures.push('external navigation');return r.abort()}
    if(req.method()==='POST'&&u.hostname.endsWith('.myshopify.com')&&u.pathname.startsWith('/api/')&&!/mutation/i.test(req.postData()||''))return r.continue()
    if(sim && u.origin===origin && u.pathname.startsWith('/api/')){failures.push('ordinary API');return r.abort()}
    if(!['GET','HEAD'].includes(req.method()) && !(sim&&u.origin===origin&&u.pathname.startsWith('/sim/')))return r.abort()
    if(candidate && u.origin===origin && req.method()==='GET'){
      const folder=resolve(candidate,sim?'sim':'live')
      if(!fallback && (u.href===url || u.pathname==='/sim'+card)){
        const response=await r.fetch({maxRetries:3})
        assert.equal(response.status(),200)
        return r.fulfill({response,path:resolve(folder,u.href===url?'web/index.html':'gateway/entry.html')})
      }
      if(u.pathname==='/sim/shared-browser.js')return r.fulfill({path:resolve(folder,'gateway/shared-browser.js')})
      if(fallback)return r.continue()
      if(/^\/(sim\/)?assets\/[a-zA-Z0-9_.-]+\.(js|css)$/.test(u.pathname))
        return r.fulfill({path:resolve(folder,'web/assets',u.pathname.split('/').pop())})
    }
    return r.continue()
  })
  page.on('response',r=>{if(sim && r.url().startsWith(origin+'/sim/api/') && !r.ok())failures.push([r.status(),new URL(r.url()).pathname.split('/').pop()])})
  try {
    if(sim){
      console.log('QA device',device)
      await page.goto(origin+'/sim'+card,{waitUntil:'domcontentloaded'})
      await page.getByLabel('Simulated time').fill('2026-03-15 08:30:00')
      await page.getByLabel('Device ID').fill(device)
      await page.getByRole('button',{name:'Open card'}).click()
      await page.waitForURL(origin+'/sim/app'+card,{waitUntil:'domcontentloaded'})
      await page.getByRole('navigation',{name:'Main navigation'}).waitFor()
    }
    const start=Date.now()
    const response=await page.goto(url,{waitUntil:'domcontentloaded'})
    if(sim) {
      assert.match(response.headers()['content-security-policy']||'',/script-src/)
      assert.doesNotMatch(response.headers()['content-security-policy'],/unsafe-eval/)
    }
    const frame=page.frameLocator('iframe[title="Shopify product"]')
    if(fallback){
      // Requests in an opaque srcdoc can bypass route handlers. Also exercise
      // the same failure callback in that case, without changing the app.
      const script=frame.locator('script[src*="cdn.shopify.com/storefront/web-components"]')
      await script.evaluate(el=>el.dispatchEvent(new Event('error')))
      const link=page.getByRole('link',{name:/Buy now/i})
      await link.waitFor()
      const expected=new URL(await link.getAttribute('href'))
      const [next]=await Promise.all([context.waitForEvent('page',{timeout:6500}),link.click()])
      await next.waitForLoadState('domcontentloaded')
      assert.deepEqual(cartPaths,[expected.pathname])
      assert.deepEqual(failures,[])
      console.log('fallback target (intercepted)',expected.origin,expected.pathname)
      await next.close()
      return
    }
    await frame.locator('h1').filter({hasText:/\S/}).waitFor()
    const visible=Date.now()-start
    const add=frame.locator('.add-to-cart'), buy=frame.locator('.buy')
    await buy.waitFor()
    await frame.locator('.buy[data-variant-id], [data-shopify-attribute-error], .purchase-actions > :nth-child(3)').first().waitFor({state:'attached',timeout:6000}).catch(()=>{})
    await page.waitForTimeout(350)
    const state=await frame.locator('body').evaluate(body=>{
      const $=s=>body.querySelector(s)
      const btn=$('.buy')
      return {title:$('h1').innerText,price:$('.price').innerText,variant:btn.dataset.variantId,option:btn.dataset.variantTitle,
        available:btn.dataset.available,disabled:[btn.disabled,$('.add-to-cart').disabled],
        children:$('.purchase-actions').childElementCount, binding:btn.getAttribute('data-shopify-attribute-error')?.slice(0,215),
        error:body.innerText.match(/Failed to evaluate expression[^\n]*|EvalError[^\n]*/g)?.map(x=>x.slice(0,135))||[]}
    })
    console.log(sim?'sim':'ordinary',visible+'ms',state)
    assert.equal(state.binding,undefined)
    assert.equal(await frame.locator('[data-shopify-attribute-error]').count(),0)
    assert.deepEqual(state.error,[])
    assert.equal(state.children,2)
    assert.deepEqual(state.disabled,[false,false])
    await frame.locator('.product-photo[src]').evaluate(img=>img.decode())
    console.log(sim?'sim':'ordinary','photo decoded',await frame.locator('.thumbnail[data-image]').count(),'thumbnails')
    const [left,right]=await Promise.all([add.boundingBox(),buy.boundingBox()])
    assert.ok(left.width>80 && right.width>80 && left.x+left.width<=right.x+1)
    if(sim){
      const checkPopup=async button=>{
        const opened=context.waitForEvent('page',{timeout:6500})
        const [next]=await Promise.all([opened,button.click()])
        await next.waitForLoadState('domcontentloaded')
        assert.equal(cartPaths.at(-1),'/cart/'+state.variant.split('/').pop()+':1')
        await next.close()
      }
      await checkPopup(buy)
      await add.click()
      const drawer=page.getByRole('dialog',{name:'Your cart'})
      await drawer.getByText(state.title,{exact:false}).first().waitFor()
      await checkPopup(drawer.getByRole('link',{name:'Checkout'}))
      assert.equal(cartPaths.length,2)
      console.log('checkout targets (intercepted)',cartPaths)
      await drawer.getByRole('button',{name:/Remove/}).first().click()
      await drawer.getByText('Your cart is empty.').waitFor()
      console.log('cart added, removed')
      await page.waitForTimeout(1400)
    }
    assert.deepEqual(failures,[])
    return [state.title,state.price,state.variant,state.option]
  }catch(e){console.log('failures',failures,'page',page.url().split('?')[0].slice(-12),(await page.locator('body').innerText().catch(()=>'' )).slice(0,125));throw e}
  finally{await context.close()}
}
;(async()=>{
  const browser=await chromium.launch({channel:'chrome',args:['--disable-quic']})
  try{
    if(process.env.SIM_FAIL_COMPONENT==='1')return await check(browser,true)
    const results=await Promise.allSettled([check(browser,false),check(browser,true)])
    for(const r of results)if(r.status==='rejected')throw r.reason
    assert.deepEqual(results[1].value,results[0].value)
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
