// Read-only checks for the selected release host and card. This sends no question or audio.
import assert from 'node:assert/strict';
const [site,card]=process.argv.slice(2);
const base=new URL(site);
assert.equal(base.protocol,'https:');
assert.equal(base.origin,base.href.replace(/\/$/,''));
assert.match(card ?? '',/^[A-Z0-9-]{4,80}$/);
let failed=0;
for(const [name,path,status,check] of [
  ['Intent endpoint','/api/consumer/quikr/intent',405,x=>x.error==='POST required'],
  ['Generic voice endpoint','/api/consumer/quikr/voice',200,x=>x.enabled===false],
  ['Pilot card original capability','/api/consumer/cards/'+card+'/quikr?view=original',200,x=>x.enabled===true],
]){
  try{
    const r=await fetch(new URL(path,base),{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)});
    const type=r.headers.get('content-type')||'';
    const body=type.includes('application/json')?await r.json():{};
    const ok=r.status===status && check(body);
    console.log(name,ok?'PASS':'FAIL','HTTP',r.status,'fields',Object.keys(body).join(',')||'(none)');
    if(!ok) failed++;
  }catch{failed++;console.log(name,'UNVERIFIED · transport error')}
}
process.exitCode=failed?1:0;
