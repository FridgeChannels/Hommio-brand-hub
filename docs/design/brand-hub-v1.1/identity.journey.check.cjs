const assert = require('node:assert/strict')
const {test} = require('node:test')
const {pathToFileURL} = require('node:url')
const {join} = require('node:path')
const {chromium} = require('playwright')

const file = pathToFileURL(join(__dirname,'index.html')).href
const identityUrl = process.env.HUB_IDENTITY_TEST_URL || file+'#/brand/settings/identity'
const storageKey = 'hommio.brand.v11.identity'
const logo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAE0lEQVR4nGN013RngAEmOAsvBwAkwgC/flFtBwAAAABJRU5ErkJggg=='
const legacy = {name:'Roastery North',color:'#472947',font:'Arial',website:'https://north.example',logo}
const rgb = hex => 'rgb('+hex.slice(1).match(/../g).map(d=>parseInt(d,16)).join(', ')+')'
const saved = page => page.evaluate(key=>JSON.parse(localStorage.getItem(key)),storageKey)
const paint = page => page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
function sourcePage(page) {
  const preview=page.frameLocator('iframe[data-consumer-home]')
  return {
    size: preview.locator('.rec-buy .rec-box-size'),
    nav: preview.locator('.bottom-nav-item[aria-current="page"]'),
    coupon: preview.locator('.win-coupons'),
    image: preview.locator('.rec-photo img')
  }
}
async function eventuallyColor(locator,prop,value) {
  await locator.evaluate(async (el,{prop,value})=>{
    const started=performance.now()
    while(!getComputedStyle(el)[prop].includes(value)) {
      if(performance.now()-started>1800) throw new Error('Expected '+value+' in '+prop+' of '+el.className+'; observed '+getComputedStyle(el)[prop])
      await new Promise(resolve=>requestAnimationFrame(resolve))
    }
  },{prop,value})
}

test('legacy brand data survives editing two colors in the real consumer homepage', async () => {
  const browser = await chromium.launch({headless:true})
  try {
    const context=await browser.newContext({viewport:{width:1440,height:1000}})
    await context.addInitScript(({key,brand})=>{
      if(window===window.top && !localStorage.getItem(key)) localStorage.setItem(key,JSON.stringify(brand))
    },{key:storageKey,brand:legacy})
    const page=await context.newPage()
    page.setDefaultTimeout(3500)
    await page.goto(identityUrl,{waitUntil:'commit'})
    const primary=page.locator('#identity-hex-primary'), secondary=page.locator('#identity-hex-secondary')
    const save=page.getByRole('button',{name:'Save brand identity',exact:true})
    await primary.waitFor()
    assert.equal((await primary.inputValue()).toLowerCase(),legacy.color)
    await paint(page)
    const opened=await page.evaluate(()=>Math.round(performance.now()))
    const nav=page.getByRole('navigation',{name:'Main navigation'})
    await nav.getByRole('link',{name:'Analytics',exact:true}).click()
    const identityLink=nav.getByRole('link',{name:'Brand identity',exact:true})
    await identityLink.evaluate(el=>el.addEventListener('click',()=>performance.mark('identity-link-click'),{once:true,capture:true}))
    await identityLink.click()
    await primary.waitFor()
    assert.equal((await primary.inputValue()).toLowerCase(),legacy.color)
    await paint(page)
    const switched=await page.evaluate(()=>Math.round(performance.now()-performance.getEntriesByName('identity-link-click')[0].startTime))
    console.log('Legacy primary #472947 visible:',opened+' ms direct,',switched+' ms sidebar')
    assert.ok(opened<1000 && switched<1000,'Saved color should be visible in under 1 second')

    const secondaryBefore=(await secondary.inputValue()).toLowerCase()
    assert.match(secondaryBefore,/^#[0-9a-f]{6}$/)
    assert.equal(await page.getByLabel('Brand name',{exact:true}).inputValue(),legacy.name)
    assert.equal(await page.getByLabel('Official Website',{exact:true}).count(),0)
    assert.ok(await page.locator('main img').evaluateAll((images,logo)=>images.some(img=>img.src===logo && img.complete && img.naturalWidth>0),logo))
    assert.equal(await page.getByLabel('Brand font').count(),0)
    const frameSrc=new URL(await page.locator('iframe[data-consumer-home]').getAttribute('src'),page.url())
    assert.equal(frameSrc.origin,'http://192.168.8.192:5173','The preview must render the live consumer project')
    assert.equal(frameSrc.pathname,'/','Use the consumer home route')
    const consumer=sourcePage(page)
    await consumer.image.waitFor()
    await consumer.image.evaluate(async el=>{await el.decode();if(!el.naturalWidth)throw new Error('The consumer poster did not load')})
    await eventuallyColor(consumer.size,'backgroundColor',rgb(legacy.color))
    await eventuallyColor(consumer.nav,'backgroundColor',rgb(legacy.color))
    await eventuallyColor(consumer.coupon,'backgroundImage',rgb(secondaryBefore))
    const newPrimary='#124A7D', newSecondary='#E9C67A'
    await primary.fill(newPrimary)
    await eventuallyColor(consumer.size,'backgroundColor',rgb(newPrimary))
    await eventuallyColor(consumer.coupon,'backgroundImage',rgb(secondaryBefore))
    assert.equal((await secondary.inputValue()).toLowerCase(),secondaryBefore)
    await secondary.fill(newSecondary)
    await eventuallyColor(consumer.coupon,'backgroundImage',rgb(newSecondary))
    await eventuallyColor(consumer.nav,'backgroundColor',rgb(newPrimary))
    assert.equal((await primary.inputValue()).toUpperCase(),newPrimary)
    assert.deepEqual(await saved(page),legacy,'Unsaved edits must only affect the preview')
    for(const [field,valid] of [[primary,newPrimary],[secondary,newSecondary]]) {
      await field.fill('#XX22')
      if(await save.isEnabled()) await save.click()
      assert.equal(await field.getAttribute('aria-invalid'),'true')
      assert.deepEqual(await saved(page),legacy,'Invalid color must not write any field')
      await field.fill(valid)
    }
    await save.click()
    await page.reload()
    await primary.waitFor()
    const record=await saved(page)
    assert.equal(record.primaryColor.toUpperCase(),newPrimary)
    assert.equal(record.secondaryColor.toUpperCase(),newSecondary)
    for(const key of ['name','logo'])assert.equal(record[key],legacy[key],key)
    assert.equal(Object.hasOwn(record,'website'),false)
    assert.equal((await primary.inputValue()).toUpperCase(),newPrimary)
    assert.equal((await secondary.inputValue()).toUpperCase(),newSecondary)
    await eventuallyColor(consumer.size,'backgroundColor',rgb(newPrimary))
    await eventuallyColor(consumer.coupon,'backgroundImage',rgb(newSecondary))
    const preview=page.frameLocator('iframe[data-consumer-home]')
    const parentUrl=page.url()
    await preview.getByRole('link',{name:'Community',exact:true}).click()
    await preview.locator('.bottom-nav-item[aria-current="page"][aria-label="Community"]').waitFor()
    assert.ok(page.frames().some(frame=>frame.url().startsWith(frameSrc.origin+'/community')))
    await preview.getByRole('link',{name:'For You',exact:true}).click()
    await consumer.image.waitFor()
    assert.equal(page.url(),parentUrl)
    await eventuallyColor(consumer.size,'backgroundColor',rgb(newPrimary))
    await page.setViewportSize({width:390,height:844})
    await paint(page)
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'The editor must fit mobile width')
    await primary.fill('#337755')
    await eventuallyColor(consumer.size,'backgroundColor',rgb('#337755'))
    await page.reload()
    assert.equal((await primary.inputValue()).toUpperCase(),newPrimary,'Reload discards unsaved mobile edits')
  } finally {await browser.close()}
})
