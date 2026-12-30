import {it,expect} from 'vitest';
import {DatabaseSync} from 'node:sqlite';
import {createBatch} from '../../docs/design/brand-hub-v1.1/sandbox-batch.mjs';

it('pages a simulated seller through the production catalog SQL and keeps drafts local',async()=>{
  const sqlite=new DatabaseSync(':memory:');
  const batch=createBatch(sqlite);
  const scope='836:qa';
  expect(batch.status(scope).rows).toEqual([]);
  const first=await batch.run(scope,'initial');
  expect(first).toMatchObject({pages:3,batches:3,count:45,archived:0});
  const rows=batch.status(scope).rows;
  expect(rows).toHaveLength(45);
  expect(new Set(rows.map(r=>r.asin)).size).toBe(45);
  expect(rows.every(r=>r.brand==='VOLTERRA' && r.status==='active')).toBe(true);
  expect(rows.some(r=>!r.image_url)).toBe(true);
  expect(rows.some(r=>r.image_url)).toBe(true);
  expect(batch.status('837:qa').rows).toEqual([]);
  expect(batch.status('836:other').rows).toEqual([]);
  const [a,b]=rows;
  batch.pick(scope,'banner',a.id);
  batch.pick(scope,'quikr',b.id);
  expect(()=>batch.pick('837:qa','banner',a.id)).toThrow();
  await batch.run(scope,'initial');
  expect(batch.status(scope).rows.map(r=>r.id)).toEqual(rows.map(r=>r.id));
  expect(await batch.run(scope,'update')).toMatchObject({count:44,archived:1});
  const updated=batch.status(scope);
  expect(updated.rows[0].id).toBe(a.id);
  expect(updated.rows[0].title).not.toBe(a.title);
  expect(updated.rows[1].status).toBe('archived');
  expect(updated.banner).toBe(a.id);
  expect(updated.quikr).toBeNull();
  expect(()=>batch.pick(scope,'quikr',b.id)).toThrow();
  for(const failure of ['denied','timeout','partial']){
    await expect(batch.run(scope,failure)).rejects.toThrow();
    expect(batch.status(scope)).toEqual(updated);
  }
  await batch.run(scope,'initial');
  expect(batch.status(scope).rows[1]).toMatchObject({status:'active',id:b.id});
  batch.reset(scope);
  expect(batch.status(scope).rows).toEqual([]);
},30000);
