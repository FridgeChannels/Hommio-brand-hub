const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {chromium}=require('playwright');

const origin='http://127.0.0.1:4180';
const amazon='/brand/settings/integrations/amazon?channel=amazon';
const account={customer:{id:826,nickname:'Account nickname'},authUser:{id:'fixture',email:'qa@example.test'},
  access:{role:'Admin',canWriteConfig:true,canWriteBrandInfo:true},channels:['dtc','amazon']};

test('Amazon setup uses the saved Brand identity name and links to the common editor',async t=>{
  const browser=await chromium.launch({channel:'chrome'});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:809,height:900}});
  const shell=readFileSync(join(__dirname,'index.html'),'utf8').replace('<head>', '<head><base href="/brand-ui-assets/">'+
    '<script id="brand-account" type="application/json">'+JSON.stringify(account)+'</script>');
  let brand={brandName:'Configured brand',primaryColor:'#123456',secondaryColor:'#F4E7DF'};
  const writes=[];
  await page.route(origin+'/brand/**',route=>route.request().resourceType()==='document'?route.fulfill({contentType:'text/html',body:shell}):route.continue());
  await page.route(origin+'/api/**',route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==='/api/auth/me')return route.fulfill({json:account});
    if(path==='/api/brand/identity'){
      if(route.request().method()==='POST'){
        brand={...brand,...route.request().postDataJSON()};
        return route.fulfill({json:{saved:true}});
      }
      return route.fulfill({json:{brand}});
    }
    if(path==='/api/brand/members')return route.fulfill({json:{members:[],workspaces:[{id:'other',name:'Other configured brand'}],invitations:[]}});
    if(path==='/api/reorder/amazon-setup'){
      if(route.request().method()==='PUT')writes.push(route.request().postDataJSON());
      return route.fulfill({json:{brandName:brand.brandName,settings:{brand_display_name:'Old Amazon label',brand_logo_url:'https://example.test/logo.png'},
        sellingAccounts:[{id:'seller-qa',label:'US seller',marketplace_code:'US',marketplace_domain:'amazon.com',seller_id:'A17MC6HOH9AVE6',
          storefront_url:'https://www.amazon.com/s?me=A17MC6HOH9AVE6',status:'inactive'}]}});
    }
    return route.fulfill({json:{accounts:[]}});
  });
  const input=page.getByRole('textbox',{name:'Brand display name',exact:true});
  const waitName=async (field,value)=>field.evaluate((el,v)=>el.value===v,value);
  const start=performance.now();
  await page.goto(origin+amazon,{waitUntil:'commit'});
  await input.waitFor();
  assert.ok(await waitName(input,'Configured brand'));
  const direct=Math.round(performance.now()-start);
  assert.equal(await input.evaluate(el=>el.readOnly),true);
  await page.getByRole('button',{name:'Save Amazon setup',exact:true}).click();
  await page.getByText('Amazon setup saved.',{exact:true}).waitFor();
  assert.equal(writes.length,1);
  assert.equal(Object.hasOwn(writes[0],'brandDisplayName'),false);
  const navStart=performance.now();
  await page.getByRole('link',{name:'Edit brand name in Brand identity',exact:true}).click();
  const identity=page.getByRole('textbox',{name:'Brand name',exact:true});
  await identity.waitFor();
  assert.ok(await waitName(identity,'Configured brand'));
  const switchMs=Math.round(performance.now()-navStart);
  await identity.fill('Renamed brand');
  await page.getByRole('button',{name:'Save brand identity',exact:true}).click();
  await page.getByText('Brand identity saved.',{exact:true}).waitFor();
  await page.goto(origin+amazon,{waitUntil:'commit'});
  await input.waitFor();
  assert.ok(await waitName(input,'Renamed brand'));
  for(const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]){
    await page.setViewportSize({width,height:900});
    await page.evaluate(z=>document.documentElement.style.zoom=z,zoom);
    assert.ok(await input.isVisible());
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  }
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Account',exact:true}).click();
  await page.getByText('Account nickname',{exact:true}).waitFor();
  await page.getByText('Other configured brand',{exact:true}).waitFor();
  t.diagnostic(`Amazon configured name direct ${direct} ms, linked editor ${switchMs} ms`);
});
