import {it,expect,vi} from 'vitest';
import {DatabaseSync} from 'node:sqlite';
import {createBatch} from '../../docs/design/brand-hub-v1.1/sandbox-batch.mjs';
import {startAmazonCatalogSync} from '../../src/services/amazon-catalog.service.js';

it('persists separate SKU offers, FBA available units, zero and unknown through the catalog RPC',async()=>{
  const batch=createBatch(new DatabaseSync(':memory:'));
  await batch.run('qa','initial');
  const [first,second,third]=batch.status('qa').rows;
  expect(first.amazon_offers).toEqual([
    {sku:'TEST-0',price:'12.99',currency:'USD',channel:'DEFAULT',quantity:0},
    {sku:'TEST-47',price:'15.99',currency:'USD',channel:'AMAZON_NA',quantity:8},
  ]);
  expect(second.amazon_offers[0].quantity).toBe(12);
  expect(third.amazon_offers[0]).toMatchObject({price:null,quantity:null});
  await batch.run('qa','update');
  expect(batch.status('qa').rows[0].amazon_offers[0]).toMatchObject({price:'11.99',quantity:7});
  expect(batch.status('qa').rows[1].amazon_offers).toEqual([]);
},30000);

it('runs immediately, skips overlapping ticks and stops on shutdown',async()=>{
  vi.useFakeTimers();
  try {
    let finish!:()=>void;
    const run=vi.fn(()=>new Promise<void>(resolve=>{finish=resolve;}));
    const stop=startAmazonCatalogSync(run);
    await vi.advanceTimersByTimeAsync(900000);
    expect(run).toHaveBeenCalledTimes(1);
    finish();
    await vi.advanceTimersByTimeAsync(900000);
    expect(run).toHaveBeenCalledTimes(2);
    finish(); stop();
    await vi.advanceTimersByTimeAsync(900000);
    expect(run).toHaveBeenCalledTimes(2);
  } finally {vi.useRealTimers();}
});

it('grants only one database lease across workers and permits the following interval',async()=>{
  const {createScratchDatabase}=await import('../../docs/design/brand-hub-v1.1/sandbox-batch.mjs');
  const pg=await createScratchDatabase();
  try {
    const claim=async()=> (await pg.query('select hommio_claim_amazon_poll(customer_id,id) as claimed from reorder_selling_account')).rows[0].claimed;
    expect(await claim()).toBe(true);
    expect(await claim()).toBe(false);
    await pg.exec("update hommio_amazon_poll set claimed_at=now()-interval '15 minutes'");
    expect(await claim()).toBe(true);
  } finally {await pg.close();}
},30000);

it('ignores other marketplaces and B2B, retains the retail price without FBA access',async()=>{
  const {listingOffers,completeFbaStock}=await import('../../src/services/amazon-offers.js');
  const offers=listingOffers({sku:'FB1',offers:[
    {marketplaceId:'UK',offerType:'B2C',price:{amount:5,currencyCode:'GBP'}},
    {marketplaceId:'US',offerType:'B2B',price:{amount:6,currencyCode:'USD'}},
    {marketplaceId:'US',offerType:'B2C',price:{amount:7,currencyCode:'USD'}},
  ],fulfillmentAvailability:[{fulfillmentChannelCode:'AMAZON_NA'}]},'US');
  const denied=vi.fn(async()=>{throw new Error('Amazon denied access.');});
  await completeFbaStock(denied,'US',[{asin:'B012345678',amazon_offers:offers}],AbortSignal.timeout(500));
  expect(denied).toHaveBeenCalledOnce();
  expect(offers[0]).toMatchObject({price:'7',currency:'USD',quantity:null});
});
