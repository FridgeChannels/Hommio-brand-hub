// Read-only live contract. The translate operation is explicitly skipped before model use.
import assert from 'node:assert/strict'
const [site,...cards]=process.argv.slice(2)
assert.equal(new URL(site).origin,site)
assert.equal(new URL(site).protocol,'https:')
assert.ok(new Set(cards).size>=2,'pass at least two different registered cards')
async function request(path,expected,options={}){
  const response=await fetch(site+path,{...options,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)})
  assert.equal(response.status,expected,path.split('?')[0].split('/').at(-1))
  return response.json()
}
function intent(page,expected){
  return request('/api/consumer/quikr/intent',expected,{method:'POST',
    headers:{origin:site,referer:site+page,'x-quikr-intent':'1','content-type':'application/json'},
    body:JSON.stringify({operation:'translate',text:'Show me my coupons'})})
}
for(const sn of cards){
  assert.match(sn,/^[A-Z0-9-]{4,80}$/)
  const path='/api/consumer/cards/'+sn
  assert.equal((await request(path+'/quikr?view=menu',200)).sn,sn)
  assert.equal((await intent('/p/'+sn+'/quikr',200)).status,'skipped')
  const observation=await request(path+'/observation',200)
  assert.equal(typeof observation.enabled,'boolean')
  assert.equal(Boolean(observation.browserScope),observation.enabled)
  const original=await request(path+'/quikr?view=original',200)
  assert.equal(typeof original.enabled,'boolean')
  console.log(sn.slice(-5),'menu/intent/observation/original 200','observation',observation.enabled,'original',original.enabled)
}
await intent('/sim/p/'+cards[0]+'/quikr',403)
await intent('/p/NOT-REGISTERED/quikr',403)
await request('/api/consumer/cards/NOT-REGISTERED/observation',404)
console.log('Simulation and unknown-card safeguards passed')
