import https from 'node:https';
import {lookup} from 'node:dns/promises';
import {BlockList, isIP} from 'node:net';
import {parse} from 'parse5';

const reserved = new BlockList();
for (const [address, prefix] of [
  ['0.0.0.0',8], ['10.0.0.0',8], ['100.64.0.0',10], ['127.0.0.0',8],
  ['169.254.0.0',16], ['172.16.0.0',12], ['192.0.0.0',24], ['192.0.2.0',24],
  ['192.88.99.0',24], ['192.168.0.0',16], ['198.18.0.0',15], ['198.51.100.0',24],
  ['203.0.113.0',24], ['224.0.0.0',4], ['240.0.0.0',4]
]) reserved.addSubnet(address,prefix,'ipv4');

const brandHost = url => url.hostname.toLowerCase().replace(/^www\./,'');
function brandPage(value, home) {
  let url;
  try { url = new URL(value,home); } catch { return null; }
  if (url.protocol !== 'https:' || url.port || url.username || url.password ||
      isIP(url.hostname) || !/^(?:[a-z\d-]+\.)+[a-z]{2,}$/i.test(url.hostname) ||
      (home && brandHost(url) !== brandHost(home))) return null;
  url.hash = '';
  return url;
}

async function websiteAddresses(host) {
  let addresses = await lookup(host,{all:true,family:4});
  // The desktop VPN maps public names to its 198.18/15 virtual network.
  // Only the two fixed, reviewed MOSH hosts can use that transport directly.
  if (addresses.length && addresses.every(({address})=>/^198\.(18|19)\./.test(address))) {
    if (host === 'moshlife.com' || host === 'www.moshlife.com') return addresses;
    const query = new URL('https://cloudflare-dns.com/dns-query');
    query.search = new URLSearchParams({name:host,type:'A'}).toString();
    const response = await fetch(query,{headers:{Accept:'application/dns-json'},redirect:'error',signal:AbortSignal.timeout(3500)});
    if (!response.ok) throw Error('Public DNS unavailable');
    const answer = await response.json();
    addresses = (answer.Answer || []).filter(row=>row.type===1 && isIP(row.data)===4).map(row=>({address:row.data}));
  }
  if (!addresses.length || addresses.some(row=>reserved.check(row.address,'ipv4'))) throw Error('Unavailable address');
  return addresses;
}
async function publicHtml(url, home, redirects = 0) {
  const addresses = await websiteAddresses(url.hostname);
  // Connect to the checked address while retaining the site's hostname for TLS.
  const response = await new Promise((resolve,reject)=>{
    https.get(url,{
      agent:false, family:4, autoSelectFamily:false, signal:AbortSignal.timeout(5000),
      lookup:(_host,_options,done)=>done(null,addresses[0].address,4),
      headers:{Accept:'text/html','User-Agent':'Hommio-Quikr/1.0'}
    },resolve).on('error',reject);
  });
  if ([301,302,303,307,308].includes(response.statusCode)) {
    response.destroy();
    const next = response.headers.location && brandPage(new URL(response.headers.location,url),home);
    if (!next || redirects >= 2) throw Error('Unsupported redirect');
    return publicHtml(next,home,redirects+1);
  }
  if (response.statusCode !== 200 || !/^text\/html\b/i.test(response.headers['content-type'] || '')) {
    response.destroy(); throw Error('No public HTML page');
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of response) {
    length += chunk.length;
    if (length > 3*1024*1024) { response.destroy(); throw Error('Page too large'); }
    chunks.push(chunk);
  }
  return {url,html:Buffer.concat(chunks).toString('utf8')};
}

const emailPattern = /[a-z\d._%+-]+@[a-z\d.-]+\.[a-z]{2,}/gi;
function readLinks(page) {
  const links = [], text = [], headings = [], pending = [{node:parse(page.html),anchor:null,heading:false}];
  while (pending.length) {
    const {node,anchor,heading} = pending.pop();
    if (['script','style','template','noscript','svg'].includes(node.tagName)) continue;
    if (node.nodeName === '#text') {
      text.push(node.value);
      if (anchor) anchor.label += ' '+node.value;
      if (heading) headings.push(node.value);
      continue;
    }
    let current = anchor;
    if (node.tagName === 'a') {
      const attrs = Object.fromEntries(node.attrs.map(({name,value})=>[name,value]));
      try {
        current = {url:new URL(attrs.href || '#',page.url),label:attrs['aria-label'] || ''};
        if (attrs.href && !attrs.href.startsWith('#')) links.push(current);
      } catch { current = null; }
    }
    const isHeading = heading || node.tagName==='title' || node.tagName==='h1';
    for (let i=(node.childNodes?.length || 0)-1;i>=0;i--) pending.push({node:node.childNodes[i],anchor:current,heading:isHeading});
  }
  return {links,text:text.join(' '),heading:headings.join(' ')};
}

const subscription = /\b(?:manag(?:e|ing) (?:my |your )?subscriptions?|subscription (?:management|portal|login)|subscriptions? (?:dashboard|account))\b/i;
const tracking = /\b(?:track(?:ing)? (?:my |your |an? )?(?:order|parcel|package|delivery)|order tracking)\b/i;
const contact = /\b(?:contact(?: us)?|returns?|refunds?|customer (?:support|service))\b/i;
const only = values => values.size === 1 ? [...values][0] : '';
function destinations(links, home, pattern) {
  const result = new Set();
  for (const {url,label} of links) {
    const target = brandPage(url,home);
    if (!target) continue;
    const description = (label+' '+target.pathname).replace(/[-_/]+/g,' ').replace(/\s+/g,' ');
    if (pattern.test(description)) result.add(target.href);
  }
  return result;
}
function mailboxes(page,includeText) {
  const values = new Set();
  for (const {url} of page.links) {
    if (url.protocol === 'mailto:' && /^[^@?\s,;]+@[^@?\s,;]+\.[a-z]+$/i.test(url.pathname))
      values.add(url.pathname.toLowerCase());
  }
  if (includeText) for (const email of page.text.match(emailPattern) || []) values.add(email.toLowerCase());
  return values;
}
function supportEmail(values) {
  const service = new Set([...values].filter(value=>/^(support|help|hello|hi|care|customerservice|returns|contact|info)@/i.test(value)));
  const email = only(service);
  return email ? 'mailto:'+email : '';
}
export async function discoverDestinations(site, read = publicHtml) {
  const home = brandPage(site);
  if (!home) throw Error('Invalid website');
  home.pathname = '/'; home.search = '';
  const page = readLinks(await read(home,home));
  const subscriptions = destinations(page.links,home,subscription);
  const trackingPages = destinations(page.links,home,tracking);
  const contactPages = [...destinations(page.links,home,contact)].slice(0,3);
  const parts = await Promise.allSettled(contactPages.map(async href => readLinks(await read(new URL(href),home))));
  const emails = new Set();
  for (const part of parts) {
    if (part.status !== 'fulfilled') continue;
    for (const email of mailboxes(part.value,true)) emails.add(email);
    for (const target of destinations(part.value.links,home,tracking)) trackingPages.add(target);
  }
  // The brand's documented tracking page is not linked from its homepage.
  // Check the page itself before using this known source.
  if (!trackingPages.size && brandHost(home)==='moshlife.com') {
    try {
      const page = await read(new URL('/pages/order-tracking',home),home);
      if(tracking.test(readLinks(page).heading)) trackingPages.add(page.url.href);
    } catch { /* A missing or unavailable source is left for brand configuration. */ }
  }
  return {subscription:only(subscriptions),tracking:only(trackingPages),
    support:supportEmail(emails.size ? emails : mailboxes(page,false))};
}

const cache = new Map();
let active = 0;
export async function serveQuikrDiscovery(request,response,url) {
  response.setHeader('Content-Type','application/json; charset=utf-8');
  response.setHeader('Cache-Control','no-store');
  const home = brandPage(url.searchParams.get('site') || '');
  if (!home || !/^(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(request.headers.host || '') ||
      request.headers['sec-fetch-site'] === 'cross-site') {
    response.writeHead(400).end('{}'); return;
  }
  const key = home.origin;
  let record = cache.get(key);
  if (!record || record.expires <= Date.now()) {
    if (active >= 6) { response.writeHead(503).end('{}'); return; }
    active++;
    record = {expires:Date.now()+3600000,result:discoverDestinations(key)
      .catch(error=>{record.expires=Date.now()+60000;throw error;})
      .finally(()=>{active--;})};
    if (cache.size >= 100) cache.delete(cache.keys().next().value);
    cache.set(key,record);
  }
  try { response.end(JSON.stringify(await record.result)); }
  catch { response.writeHead(503).end('{}'); }
}
