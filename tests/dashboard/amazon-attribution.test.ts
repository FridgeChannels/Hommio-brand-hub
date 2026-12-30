import {it,expect} from 'vitest';
import {manualReport,reportScope} from '../../src/services/amazon-attribution.js';
import {createAttributionLab} from '../../docs/design/brand-hub-v1.1/attribution-lab.mjs';
const scope=reportScope({market:'US',campaign:'HOMMIO'});
const header='Date,Campaign ID,Ad Group ID,Currency,14-Day Product Sales,14-Day Purchases\n';
it('rejects ambiguous rows and preserves cents',async()=>{
  const line='2026-12-01,HOMMIO,"Banner, 1",USD,12.34,2\n';
  expect(await manualReport(scope,header+line)).toMatchObject([{sales:'12.34',purchases:2}]);
  for(const bad of [line+line,line.replace('USD','GBP'),line.replace('12.34','-1'),line.replace('HOMMIO','Other'),line.replace('12-01','02-30')])
    await expect(manualReport(scope,header+bad)).rejects.toThrow();
});
it('uses isolated SQL for both imports and refreshes Analytics without double counting',async()=>{
  const lab=await createAttributionLab();
  try {
    const date=lab.today;
    const csv=header+date+',HOMMIO,Banner,USD,12.34,2';
    for(let i=0;i<2;i++)await lab.run('a',{action:'import',...scope,csv});
    expect(await lab.reports('a')).toMatchObject([{revenue:12.34,orders:2}]);
    expect(await lab.reports('b')).toEqual([]);
    await lab.run('a',{action:'sync',...scope});
    expect(await lab.reports('a')).toMatchObject([{revenue:89.97,orders:3}]);
    await expect(lab.run('a',{action:'fail',...scope})).rejects.toThrow();
    expect(await lab.reports('a')).toMatchObject([{revenue:89.97,orders:3}]);
  }finally{await lab.close();}
},30000);
it('imports both downloadable samples with identical daily amounts',async()=>{
  const {readFileSync}=await import('node:fs');
  const base='outputs/amazon-attribution-am12/HOMMIO-Attribution-Sample';
  const lab=await createAttributionLab();
  try{
    for(const file of [{xlsx:readFileSync(base+'.xlsx','base64')},{csv:readFileSync(base+'.csv','utf8')}]){
      await lab.run('sample',{action:'import',...scope,...file});
      expect(await lab.reports('sample')).toMatchObject([{revenue:149.95,orders:4},{revenue:89.97,orders:3}]);
    }
  }finally{await lab.close();}
},30000);
it('rejects cross-currency daily totals and rolls back the conflicting import',async()=>{
  const lab=await createAttributionLab();
  try{
    await lab.run('one',{action:'sync',...scope});
    await expect(lab.run('one',{action:'sync',market:'CA',campaign:'CA'})).rejects.toThrow(/currencies/);
    expect(await lab.reports('one')).toMatchObject([{currency:'USD',revenue:89.97,orders:3}]);
  }finally{await lab.close();}
},30000);
it('reuses the Ads profile confirmation, refresh and disconnect flow in the local lab',async()=>{
  const lab=await createAttributionLab();
  try{
    expect(lab.sources('a')).toEqual([]);
    await lab.run('a',{action:'confirm',profile:'123'});
    expect(lab.sources('b')).toEqual([]);
    const [source]=lab.sources('a');
    expect(source.seller_id).toBe('SBTEST01');
    await lab.run('a',{action:'sync',id:source.id});
    expect(await lab.reports('a')).toMatchObject([{orders:3,revenue:89.97}]);
    await lab.run('a',{action:'stop',id:source.id});
    expect(lab.sources('a')[0].next_poll).toBeNull();
    await expect(lab.run('a',{action:'sync',id:source.id})).rejects.toThrow();
    expect(await lab.reports('a')).toMatchObject([{orders:3}]);
  }finally{await lab.close();}
},30000);
it('distinguishes a revoked Ads grant from temporary errors without persisting token details',async()=>{
  const {adsReport}=await import('../../src/services/amazon-attribution.js');
  const auth={clientId:'fixture',clientSecret:'fixture',refreshToken:'fixture',profile:'123'};
  for(const [code,status,expected] of [['invalid_grant',400,/authorization expired/i],['server_error',503,/request failed \(503\)/i]] as const){
    const response=()=>Promise.resolve(Response.json({error:code,error_description:'private'},{status}));
    await expect(adsReport(scope,auth,response)).rejects.toThrow(expected);
  }
});
