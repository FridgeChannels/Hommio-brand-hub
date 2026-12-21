const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')
const pages = new Map()
const actions = new Map()
const saved = new Map()
const mock = {
 providerText: String, brandLogoSource: String, href: String,
 columnHeader: (title,description) => title + description,
 colorField: (key,label,value,help) => '<label>'+label+'<input id="identity-hex-'+key+'" value="'+value+'">'+help+'</label>',
 consumerPreview: () => '<iframe data-consumer-home title="Consumer preview"></iframe>',
 defaultPreviewColors: {primaryColor:'#9C432D',secondaryColor:'#F4E7DF'},
 afterRender: () => {},
 page: (route, fn) => pages.set(route, fn),
 action: (id, fn) => actions.set(id, fn),
 get: (key, fallback) => saved.has(key) ? saved.get(key) : fallback,
 set: (key, value) => saved.set(key, value),
 h: String, icon: () => '', head: x => [x.title, x.actions, x.desc].join(' '),
 badge: String, button: (label) => label, link: (label, dest) => label + dest,
 actionMenu: (label, ...items) => label + items.join(' '),
 resources: type => Array.from({length:3},(_,i)=>({id:type+i,name:type+' '+i})),
 magnetSummary: () => ({batches:[{id:'B1',name:'B1'},{id:'B2',name:'B2'}],campaigns:[{id:'C1',name:'C1'},{id:'C2',name:'C2'}]}),
 empty: (title, desc, action) => [title, desc, action].join(' '),
}
const sandbox = {window:{Hub:mock,WorkspaceTime:require('./workspace-time.js')},Intl,URL,URLSearchParams,console}
for(const file of ['metric-library.js','insights.js']) vm.runInNewContext(fs.readFileSync(path.join(__dirname,file),'utf8'),sandbox)
function page(route,query='') {
 const match = Array.from(pages.keys()).filter(prefix => route===prefix || route.startsWith(prefix+'/')).sort((a,b)=>b.length-a.length)[0]
 assert.ok(match,route)
 mock.ctx={path:route,query:new URLSearchParams(query)}
 return pages.get(match)(route,mock.ctx.query)
}
const analytics=page('/brand/analytics')
for(const board of ['overview','conversion','quikr','utility','belonging','rewards','business']){
 assert.equal(page('/brand/analytics/'+board),analytics,board+' opens the shared dashboard')
}
assert.match(analytics,/Active Household/)
assert.match(analytics,/Attributed revenue/)
for(const label of ['Shopify','Toki','Klaviyo','Products sync','Coupons / discounts sync']) assert.ok(page('/brand/settings/integrations').includes(label),label)
for(const label of ['Instagram','X','TikTok','Other supported integrations']) assert.ok(!page('/brand/settings/integrations').includes('<h2>'+label+'</h2>'),'Integrations omits '+label)
assert.deepEqual([...page('/brand/settings/integrations').matchAll(/data-provider-card="([^"]+)"/g)].map(match=>match[1]),['shopify','toki','klaviyo'])
assert.equal(mock.connected('shopify'),true)
mock.setConnection('shopify',false)
assert.equal(mock.connected('shopify'),false)

const identityPage=page('/brand/settings/identity')
for(const label of ['Brand logo','Primary color','Secondary color']) assert.ok(identityPage.includes(label),'Brand identity missing '+label)
assert.doesNotMatch(identityPage,/Official Website|id="in-site"/)
assert.doesNotMatch(identityPage, /id="in-font"|id="in-preview-cta"/, 'Use the consumer app’s typography and actual experience')
assert.ok(identityPage.includes('<iframe'), 'Brand identity embeds the consumer experience')

const totals=mock.insightTotals()
assert.ok(totals.households >= totals.active && totals.active >= totals.revenueHouseholds && totals.revenue > 0)
console.log('Shared analytics dashboard, brand identity and shared integration state verified.')

if (process.argv.includes('--browser')) runBrowser().catch(error=>{console.error(error);process.exitCode=1})
async function runBrowser() {
 const {chromium}=require('playwright')
 const {pathToFileURL}=require('node:url')
 const entry=pathToFileURL(path.join(__dirname,'index.html')).href
 const browser=await chromium.launch({headless:true})
 const context=await browser.newContext({viewport:{width:1440,height:1000}})
 const page=await context.newPage()
 const errors=[]
 page.on('pageerror',error=>errors.push(error.message))
 const paint=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
 const visit=async suffix=>page.goto(entry+'#/brand/'+suffix)
 const setup=async (suffix,selector)=>{
   await visit(suffix)
   await page.locator(selector).first().waitFor({timeout:3500})
   await paint()
 }
 try {
   await setup('settings/identity','#identity-hex-primary')
   await page.getByLabel('Brand name',{exact:true}).fill('Fieldwork Studio')
   await page.locator('iframe').waitFor()
   await page.getByRole('button',{name:'Save brand identity'}).click()
   await page.reload()
   assert.equal(await page.getByLabel('Brand name',{exact:true}).inputValue(),'Fieldwork Studio')
   assert.equal(await page.getByRole('navigation',{name:'Breadcrumb'}).count(),0)
   await setup('settings/integrations?provider=toki&return=%2Fbrand%2Fresources%2Fmembership','.in-provider')
   const toki=page.locator('.in-provider').filter({has:page.getByRole('heading',{name:'Toki / Loyalty'})})
   await toki.getByRole('button',{name:'Connect',exact:true}).click()
   await page.getByRole('dialog').getByRole('button',{name:'Connect',exact:true}).click()
   await page.waitForURL(/resources\/membership/)
   await setup('settings/integrations','.in-provider')
   await toki.getByRole('button',{name:'Disconnect',exact:true}).click()
   await page.getByRole('dialog').getByRole('button',{name:'Disconnect',exact:true}).click()
   await toki.getByRole('button',{name:'Connect',exact:true}).waitFor()
   const cases=['analytics','settings/identity','settings/integrations']
   for(const route of cases){
     const selector=route==='analytics'?'[data-analyse-metric] strong':route.endsWith('identity')?'#identity-hex-primary':'.in-provider-top .badge'
     const fresh=await browser.newContext({viewport:{width:1280,height:900}})
     const direct=await fresh.newPage()
     try {
       await direct.goto(entry+'#/brand/'+route)
       await direct.locator(selector).first().waitFor({timeout:3000})
       await direct.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
       const directTime=await direct.evaluate(()=>Math.round(performance.now()))
       await direct.goto(entry+'#/brand/dashboard')
       const nav=direct.locator('nav a[href$="/brand/'+route+'"]')
       if(!await nav.isVisible()) await direct.getByRole('button',{name:'Settings',exact:true}).click()
       const started=await direct.evaluate(()=>performance.now())
       await nav.first().click()
       await direct.locator(selector).first().waitFor()
       await direct.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
       const switchTime=await direct.evaluate(start=>Math.round(performance.now()-start),started)
       console.log(route,directTime+' ms direct / '+switchTime+' ms navigation')
     }finally{await fresh.close()}
   }
   await setup('settings/identity?setup=1','#identity-hex-primary')
   await page.getByLabel('Brand name',{exact:true}).fill('Fieldwork Coffee')
   await page.getByRole('button',{name:'Save brand identity'}).focus()
   await page.keyboard.press('Enter')
   await page.waitForURL(/brand\/dashboard/)
   assert.equal(await page.evaluate(()=>window.Hub.get('setup-identity',false)),true)
   await page.setViewportSize({width:390,height:844})
   for(const route of ['analytics','settings/integrations','settings/identity']){
     await setup(route,route==='analytics'?'[data-analyse-metric] strong':route.endsWith('integrations')?'.in-provider':'#identity-hex-primary')
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),route+' overflows')
   }
   await page.getByRole('button',{name:'Open navigation'}).click()
   await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Analytics',exact:true}).click()
   await page.getByRole('img',{name:/Active Household trend/}).waitFor()
   assert.deepEqual(errors,[])
   console.log('Browser verified the shared analytics dashboard, identity save/refresh and connected provider return path.')
 }finally{await browser.close()}
}
