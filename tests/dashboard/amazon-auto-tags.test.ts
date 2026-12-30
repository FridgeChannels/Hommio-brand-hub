import {it,expect,vi} from 'vitest';
import {automaticAttribution} from '../../src/services/amazon-attribution.js';
import {outboundResolver} from '../../src/api/card-outbound.js';
import {forYouData} from '../../src/api/for-you-data.js';
import {createAttributionLab} from '../../docs/design/brand-hub-v1.1/attribution-lab.mjs';
const auth={profile:'123',clientId:'client',clientSecret:'test',refreshToken:'test'};
const template='?maas=maas_adg_api_123_static_9_99&ref_=aa_maas&tag=maas&aa_campaignid={campaignId}&aa_adgroupid={adGroupId}&aa_creativeid={creativeId}';
function transport(tag=template,name='HOMMIO',macroEnabled=false){
  return vi.fn(async(input,init)=>{
    const url=new URL(input);
    if(url.hostname==='api.amazon.com')return Response.json({access_token:'demo'});
    if(url.pathname==='/v2/profiles')return Response.json([{profileId:123,countryCode:'US',currencyCode:'USD',accountInfo:{id:'SELLER824',type:'seller'}}]);
    expect(init.headers['Amazon-Advertising-API-Scope']).toBe('123');
    if(url.pathname==='/attribution/publishers')return Response.json({publisher:[{id:'9',name,macroEnabled}]});
    expect(url.pathname).toBe('/attribution/tags/nonMacroTemplateTag');
    expect(url.searchParams.get('publisherIds')).toBe('9');
    return Response.json({advertiserAttributionTagMap:{A:{9:tag}}});
  });
}
it('retrieves a profile-specific template and refuses unknown publishers, macros and malformed parameters',async()=>{
  const a=await automaticAttribution(42,'US',auth,transport());
  expect(a.campaign).toBe((await automaticAttribution(42,'US',auth,transport())).campaign);
  expect(a.campaign).not.toBe((await automaticAttribution(43,'US',auth,transport())).campaign);
  for(const bad of [transport(template,'Other'),transport(template,'HOMMIO',true),transport(template+'&next=evil'),transport(template.replace('{creativeId}','fixed'))])
    await expect(automaticAttribution(42,'US',auth,bad)).rejects.toThrow();
});
it('tags only verified seller destinations and separates channels and creative IDs',async()=>{
  const tag=await automaticAttribution(42,'US',auth,transport());
  const first='https://www.amazon.com/dp/B012345678?smid=SELLER824';
  const second=first.replace('678','679'), other=first.replace('824','825');
  const offers={[first]:true,[second]:true,[other]:true};
  const view=forYouData({channel:'amazon',brand:'Demo',products:[{url:first},{url:second}],banners:[{url:first}]},
    {amazonOffers:offers,amazonAutoTags:[tag]});
  const params=(url:string)=>new URL(url).searchParams;
  const one=params(view.products[0].url!);
  expect(one.get('aa_campaignid')).toBe(tag.campaign);
  expect(one.get('aa_adgroupid')).toBe('for_you');
  expect(one.get('smid')).toBe('SELLER824');
  expect(params(view.banners[0].url!).get('aa_adgroupid')).toBe('banner');
  expect(one.get('aa_creativeid')).not.toBe(params(view.products[1].url!).get('aa_creativeid'));
  const resolve=outboundResolver({amazonOffers:new Map(Object.entries(offers)),amazonAutoTags:[tag]});
  expect(resolve(other)).toBe(other);
  expect(resolve(first.replace('.com','.ca'))).toBeNull();
  expect(resolve(first+'#bad')).toBeNull();
  expect(resolve('https://www.amazon.com/gp/your-account/order-history','amazon_quikr')).not.toContain('maas');
  expect(outboundResolver({amazonOffers:new Map([[first,false]]),amazonAutoTags:[tag]})(first)).toBeNull();
  for(const group of ['quikr','community','shopping_list'])expect(params(resolve(first,group)!).get('aa_adgroupid')).toBe(group);
});
it('follows the simulated tagged links into a paginated report, SQL and Analytics without doubling on replay',async()=>{
  const lab=await createAttributionLab();
  try{
    for(let i=0;i<2;i++){
      const result=await lab.run('brand',{action:'journey'});
      expect(result.clicks).toBe(5);
      expect(await lab.reports('brand')).toMatchObject([{revenue:89.97,orders:3}]);
    }
    expect(await lab.reports('other')).toEqual([]);
  }finally{await lab.close();}
},30000);
