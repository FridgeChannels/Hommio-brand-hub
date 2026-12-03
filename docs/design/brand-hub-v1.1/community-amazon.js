/* Amazon review presentation and standalone sample workflow. */
(function amazonCommunityWorkspace() {
  'use strict';
  const hosted = new URL(document.baseURI).pathname === '/brand-ui-assets/';
  const H = window.Hub, {h} = H;
  const base = '/brand/resources/community';
  const workspaceKey = 'community-amazon-workspace', sourceKey = 'community-amazon-source';
  const pageSize = 6;
  let job = null, generation = 0, notice = '', productSearch = '';
  const attempts = new Set();
  const isAmazon = () => H.channel() === 'amazon';
  const saved = () => H.get(workspaceKey, {});
  const button = (label, action, attrs = {}) => H.button(label, action, {attrs});
  const logo = '<img src="./platform-icons/amazon.svg" width="24" height="24" alt="">';
  function persist(patch) {
    try { H.set(workspaceKey, {...saved(), ...patch}, {requirePersistence: true}); notice = ''; return true; }
    catch { notice = 'Could not save changes. Your saved reviews are intact. Please try again.'; return false; }
  }
  function accounts() { return H.amazonAccounts?.() || []; }
  function source() {
    const account = accounts()[0];
    const fallback = {accountId: account?.id || '', url: account?.storefrontUrl || account?.storefront_url || 'https://' + (account?.domain || 'www.amazon.com') + '/stores/page/DEMO-MOSH-STORE'};
    const stored = H.get(sourceKey, fallback);
    const current = accounts().find(item => item.id === stored.accountId);
    return {...stored, account: current};
  }
  function safeAmazonUrl(value, account = source().account) {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password && !url.port && account &&
        url.hostname.replace(/^www\./, '') === account.domain.replace(/^www\./, '') ? url.href : '';
    } catch { return ''; }
  }
  const scenario = () => saved().scenario || 'success';
  const syncEnabled = () => saved().syncEnabled ?? H.get('community-collection', {}).sync !== false;
  function fingerprint() {
    const config = source();
    return config.accountId + '|' + config.url;
  }
  function scopeId() {
    let hash = 0;
    for (const char of fingerprint()) hash = ((hash << 5) - hash + char.charCodeAt(0)) | 0;
    return Math.abs(hash).toString(36);
  }
  function readiness() {
    if (scenario() === 'missing' || !source().url || !source().account) return 'missing';
    if (!safeAmazonUrl(source().url)) return 'invalid';
    if (scenario() === 'unconnected') return 'unconnected';
    return 'ready';
  }
  function catalog() {
    const config = source(), domain = config.account?.domain || 'www.amazon.com';
    return [
      ['PEANUT','Peanut Butter Cup','B0MOCK0001','peanut-cup-bar'],
      ['BROWNIE','Chocolate Brownie Crunch','B0MOCK0002','brownie-bar'],
      ['BLUEBERRY','Blueberry Almond Crunch','B0MOCK0003','blueberry-bar']
    ].map(([key,name,asin,image]) => ({id:'AMAZON-MOCK-'+key,name,asin,accountId:config.accountId,
      marketplace:config.account?.marketplace || '',imageUrl:'./community-samples/'+image+'.webp',
      url:'https://'+domain+'/dp/'+asin}));
  }
  function eligible(posts) {
    const config = source(), products = catalog();
    return [...new Map(posts.filter(row => row.scope === fingerprint() && row.accountId === config.accountId &&
      row.marketplace === config.account?.marketplace && row.source === 'amazon_review' && row.kind === 'review' &&
      [4,5].includes(row.rating) && row.content?.trim() && products.some(item => item.id === row.product && item.asin === row.asin))
      .map(row => [row.reviewId, row])).values()];
  }
  function rows() {
    if (saved().scope !== fingerprint()) return [];
    const states = saved().states || {};
    return eligible(saved().posts || []).map(row => ({...row,platform:'Amazon',productIds:[row.product],state:states[row.id] === 'hidden' ? 'hidden' : 'visible'}))
      .sort((a,b) => b.postedAt.localeCompare(a.postedAt) || a.id.localeCompare(b.id));
  }
  function fixtures() {
    const config = source(), products = catalog(), large = scenario() === 'large';
    const titles = ['A great afternoon snack','Easy to take on a busy day','A flavor I keep coming back to','A handy snack for my bag','A welcome chocolate break','Great texture and flavor','A good addition to my snack drawer','Just right with a morning coffee'];
    const content = [
      'The peanut butter flavor is my favorite. I keep a bar in my bag for a quick afternoon snack.',
      'A convenient size to take to work. The texture is pleasant and the flavor is easy to enjoy.',
      'I enjoyed the flavor and would buy this again. It has become part of my usual snack rotation.',
      'These travel well in my bag. A simple option when I want a quick snack between errands.'
    ];
    const count = large ? 126 : 8;
    const posts = Array.from({length:count},(_,i) => {
      const item = products[i % products.length], reviewId = 'MOCK-' + scopeId() + '-' + String(i+1).padStart(3,'0');
      return {id:'AMAZON-'+reviewId,reviewId,scope:fingerprint(),accountId:config.accountId,marketplace:config.account?.marketplace,
        product:item.id,asin:item.asin,source:'amazon_review',kind:'review',platform:'Amazon',rating:i%3===1?4:5,
        name:titles[i%titles.length],author:['Alex M.','Jamie R.','Taylor S.','Morgan K.'][i%4],content:content[i%content.length],
        postedAt:new Date(Date.UTC(2026,11,3,12)-i*3600000).toISOString(),
        url:'https://'+(config.account?.domain || 'www.amazon.com')+'/gp/customer-reviews/'+reviewId,
        imageUrl:!large && i===2?'./community-samples/blueberry-bite.webp':!large && i===4?'./community-samples/brownie-hero.webp':'',
        verifiedPurchase:i%2===0,impressions:0,clicks:0,productClicks:0};
    });
    const first = posts[0];
    return [...posts,{...first},{...first,reviewId:'LOW',rating:3},{...first,reviewId:'WRONG-SOURCE',source:'instagram'},
      {...first,reviewId:'WRONG-PRODUCT',product:'UNRELATED-PRODUCT'},{...first,reviewId:'EMPTY',content:' '},
      {...first,reviewId:'WRONG-MARKET',marketplace:'OTHER'}];
  }
  function refreshRender() { if (isAmazon()) H.render(); }
  async function syncReviews(force = false) {
    if (!isAmazon() || H.get('community-authorized',true) === false || job || !syncEnabled() || readiness() !== 'ready') return;
    const scope = fingerprint(), mode = scenario(), attempt = scope + '|' + mode;
    if (!force && (attempts.has(attempt) || saved().run?.attempt === attempt)) return;
    attempts.add(attempt);
    const token = ++generation;
    job = {phase:0};refreshRender();
    for (let phase=0;phase<3;phase++) {
      if (generation !== token || !isAmazon() || scope !== fingerprint()) return;
      job.phase=phase;refreshRender();await new Promise(resolve=>setTimeout(resolve,200));
    }
    if (generation !== token || !isAmazon() || scope !== fingerprint() || !syncEnabled() || H.get('community-authorized',true) === false) {job=null;return;}
    const finishedAt = new Date().toISOString();
    if (mode === 'failed') {
      persist({run:{attempt,status:'failed',finishedAt}});
    } else {
      const failed = mode === 'partial' ? ['AMAZON-MOCK-BLUEBERRY'] : [];
      const incoming = mode === 'empty' ? [] : eligible(fixtures()).filter(row=>!failed.includes(row.product));
      const retained = rows().filter(row=>failed.includes(row.product));
      const posts = eligible([...incoming,...retained]);
      persist({scope,posts,lastSuccess:finishedAt,run:{attempt,status:failed.length?'partial':posts.length?'success':'empty',finishedAt,failed,refreshed:3-failed.length}});
    }
    job = null;refreshRender();
  }
  function starRating(row) {
    return '<span class="amazon-review-stars" data-review-rating="'+row.rating+'" aria-label="'+row.rating+' out of 5 stars"><span aria-hidden="true">'+'★'.repeat(row.rating)+'<span class="amazon-empty-stars">'+'★'.repeat(5-row.rating)+'</span></span></span>';
  }
  function liveLink(value) {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
    } catch { return ''; }
  }
  function productBlock(row) {
    const item = hosted ? {name:row.productTitle, imageUrl:liveLink(row.productImage), url:liveLink(row.productUrl)} :
      catalog().find(item=>item.id===row.product);
    if (hosted && item.url) item.asin = /\/dp\/([A-Z0-9]{10})(?:\/|$)/i.exec(new URL(item.url).pathname)?.[1];
    if (!item) return '';
    return '<div class="amazon-review-product">'+(item.imageUrl?'<img src="'+h(item.imageUrl)+'" alt="">':'')+
      '<div><span>Reviewed product</span><strong>'+h(item.name || '—')+'</strong>'+(item.asin?'<small>'+h(item.asin)+'</small>':'')+
      (item.url?'<a href="'+h(item.url)+'" target="_blank" rel="noopener noreferrer">View product ↗</a>':'')+'</div></div>';
  }
  function reviewMedia(row, lazy = true) {
    const image = hosted ? liveLink(row.imageUrl) : row.imageUrl;
    return image ? '<img class="amazon-review-media" data-review-media src="'+h(image)+'" alt="'+
      (hosted?'Customer review photo':'Mock customer review photo')+'"'+(lazy?' loading="lazy"':'')+'>' : '';
  }
  function reviewCard(row, preview = false) {
    const action = hosted ? '' : preview ? button((saved().bookmarks||[]).includes(row.id)?'Saved review':'Save review','amazon-community-bookmark',{'data-id':row.id,'aria-pressed':String((saved().bookmarks||[]).includes(row.id))}) :
      row.state === 'hidden' ? button('恢复显示','community-show',{'data-id':row.id}) : button('不展示','community-hide',{'data-id':row.id});
    return '<article class="community-card amazon-review" '+(preview?'data-preview-post':'data-community-card')+'="'+h(row.id)+'" data-product="'+h(hosted?liveProductKey(row):row.product)+'">'+
      '<div class="amazon-review-top"><span class="amazon-review-source" role="img" aria-label="Amazon">'+logo+'</span>'+action+'</div>'+starRating(row)+
      '<h2>'+h(row.name)+'</h2><div class="amazon-review-byline"><strong>'+h(row.author || '—')+'</strong><time>'+h(row.postedAt?.slice(0,10) || '')+'</time></div>'+
      (!hosted&&row.verifiedPurchase?'<span class="amazon-verified">Verified Purchase · mockdata</span>':'')+'<p class="amazon-review-text">'+h(row.content)+'</p>'+reviewMedia(row)+
      button('Read review','community-detail',{'data-id':row.id})+productBlock(row)+'</article>';
  }
  const platformPanel = '<h2>Select Platforms</h2><div class="community-platforms amazon-platforms"><button type="button" data-platform="Amazon" aria-pressed="true" disabled>'+logo+'<strong>Amazon</strong><span class="community-check" aria-hidden="true">✓</span></button></div>';
  function syncResult() {
    const state = readiness(), run = saved().run?.attempt?.startsWith(fingerprint()+'|') ? saved().run : null;
    if (state !== 'ready') {
      const messages={missing:['Add your Amazon storefront','Save a storefront and selling account in Amazon settings to continue.'],invalid:['Check your Amazon storefront','Use an HTTPS Amazon storefront for the selected marketplace.'],unconnected:['Review source is not connected','This demo source is unavailable. Existing saved reviews have been kept.']};
      return '<section class="community-result amazon-sync-result" aria-live="polite"><h2>'+messages[state][0]+'</h2><p>'+messages[state][1]+'</p></section>';
    }
    if (job) return '<section class="community-result amazon-sync-result" aria-live="polite"><h2>Refreshing sample reviews…</h2><ol>'+['Identifying storefront products','Checking 4–5 star reviews','Organizing the review library'].map((step,i)=>'<li>'+(i<job.phase?'✓ ':i===job.phase?'◌ ':'· ')+step+'</li>').join('')+'</ol></section>';
    const labels={success:'Sample reviews are ready.',partial:'Some products need a retry.',failed:'Sample refresh failed.',empty:'No eligible reviews found.'};
    const title = !syncEnabled() ? 'Review sync is paused' : labels[run?.status] || 'Ready to collect sample reviews';
    const extra=run?.status==='partial'?'<p>2 of 3 products refreshed</p><p>Blueberry Almond Crunch needs a retry. Previous reviews for this product are kept.</p>':run?.status==='failed'?'<p>Previous successful results are kept. Refresh reviews to try again.</p>':run?.status==='empty'?'<p>No 4–5 star reviews with matching products were found in this sample.</p>':'';
    return '<section class="community-result amazon-sync-result" aria-live="polite"><h2>'+title+'</h2>'+extra+H.link('View Content Library',base+'/library')+'</section>';
  }
  function discovery() {
    const config=source(), total=rows().length, state=readiness();
    const lastSuccess=saved().scope===fingerprint()?saved().lastSuccess:null;
    const scenarios=[['success','Successful sync'],['partial','Partial sync'],['failed','Sync failed'],['empty','No eligible reviews'],['missing','Missing storefront'],['unconnected','Source not connected'],['large','Large sample · 126 reviews']];
    return '<div class="community-discovery"><section class="community-surface">'+platformPanel+
      '<div class="amazon-storefront-heading"><h2>Amazon Storefront</h2>'+H.link('Storefront settings','/brand/settings/integrations/amazon?returnTo='+encodeURIComponent(base))+'</div>'+
      '<p class="amazon-source-label">Sample storefront · '+h(config.account?.name || 'No selling account')+' · '+h(config.account?.marketplace || '—')+'</p>'+
      '<div class="amazon-storefront-value" data-amazon-storefront>'+(scenario()==='missing'?'No storefront configured':h(config.url || 'No storefront configured'))+'</div>'+
      (safeAmazonUrl(config.url)?'<a href="'+h(safeAmazonUrl(config.url))+'" target="_blank" rel="noopener">Open storefront ↗</a>':'')+
      '<dl class="amazon-collection-rules"><div><dt>Product scope</dt><dd>All products</dd></div><div><dt>Review eligibility</dt><dd>4–5 star reviews</dd></div><div><dt>Review source</dt><dd>Mockdata source · No Amazon requests</dd></div></dl>'+
      '<div class="amazon-sync-summary"><div><strong>3</strong><span>Storefront products · mockdata</span></div><div><strong data-amazon-total>'+total+'</strong><span>Eligible sample reviews</span></div><div><strong>'+h(lastSuccess?new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(lastSuccess)):'Not synced yet')+'</strong><span>Last successful sample sync</span></div></div>'+
      '<div class="amazon-sync-actions"><label><input type="checkbox" aria-label="Sync new reviews" data-change="amazon-community-sync-enabled" '+(syncEnabled()?'checked':'')+'> Sync new reviews</label>'+button(job?'Refreshing…':'Refresh reviews','amazon-community-refresh',{disabled:Boolean(job)||state!=='ready'||!syncEnabled()})+'</div></section>'+syncResult()+
      '<section class="amazon-demo-controls"><label>Mockdata scenario<select aria-label="Mockdata scenario" data-change="amazon-community-scenario">'+scenarios.map(([key,label])=>'<option value="'+key+'" '+(scenario()===key?'selected':'')+'>'+label+'</option>').join('')+'</select></label><p>Demo controls only. Reviews and collection results are simulated.</p></section></div>';
  }
  function viewUrl(view, patch) {
    const query=new URLSearchParams(H.ctx.query);
    for(const [key,value] of Object.entries(patch)) {if(value)query.set(key,String(value));else query.delete(key);}
    return base+'/'+view+'?'+query;
  }
  function productOptions(selected) {
    const items=catalog().filter(item=>!productSearch || (item.name+' '+item.asin).toLowerCase().includes(productSearch.toLowerCase()) || item.id===selected);
    return '<option value="">All products</option>'+items.map(item=>'<option value="'+h(item.id)+'" '+(item.id===selected?'selected':'')+'>'+h(item.name)+' · '+h(item.asin)+'</option>').join('');
  }
  function library(query, undoHtml) {
    const tab=query.get('tab')==='hidden'?'hidden':'all', selected=catalog().some(item=>item.id===query.get('product'))?query.get('product'):'';
    const all=rows().filter(row=>tab==='hidden'?row.state==='hidden':row.state!=='hidden');
    const filtered=all.filter(row=>!selected||row.product===selected), count=Math.max(1,Number(query.get('page'))||1)*pageSize;
    return '<div class="amazon-library-toolbar"><label>Search products<input type="search" aria-label="Search products" placeholder="Product name or ASIN" data-input="amazon-community-search" value="'+h(productSearch)+'"></label><label>Product<select aria-label="Product" data-change="amazon-community-product">'+productOptions(selected)+'</select></label><span>'+filtered.length+' sample reviews</span></div>'+
      (tab==='hidden'?H.link('All reviews',viewUrl('library',{tab:'all',page:''})): '')+undoHtml+
      (filtered.length?'<div class="community-grid amazon-review-grid">'+filtered.slice(0,count).map(row=>reviewCard(row)).join('')+'</div><p class="amazon-page-count">Showing '+Math.min(count,filtered.length)+' of '+filtered.length+' reviews</p>'+(count<filtered.length?button('Load more reviews','amazon-community-more',{'data-view':'library'}):''):
        '<section class="community-empty"><h2>No reviews to display.</h2><p>'+(selected?'Choose another product or All products.':'Eligible 4–5 star reviews will appear here after a successful sample sync.')+'</p>'+H.link('Go to Discovery',base)+'</section>');
  }
  function preview(query) {
    const posts=rows().filter(row=>row.state!=='hidden'), count=Math.max(1,Number(query.get('page'))||1)*pageSize;
    if(!posts.length)return '<section class="community-empty"><h2>No visible reviews yet.</h2>'+H.link('Go to Content Library',base+'/library')+'</section>';
    return '<div class="community-phone amazon-review-phone"><div class="community-phone-header"><strong>'+h(H.get('identity',{}).name || 'Hommio')+'</strong><span>Community</span><small>Sample consumer card · Amazon</small></div><div class="amazon-preview-feed">'+posts.slice(0,count).map(row=>reviewCard(row,true)).join('')+'</div>'+(count<posts.length?button('Load more reviews','amazon-community-more',{'data-view':'preview'}):'')+'</div>';
  }
  function page(path,query,{undoHtml='' }={}) {
    const view=['library','preview'].includes(path.split('/').pop())?path.split('/').pop():'discovery';
    const headings={discovery:['Amazon Community','Collect 4–5 star reviews from every product in your Amazon storefront.'],library:['Amazon Review Library','All eligible storefront reviews are visible by default. Hide anything you do not want to display.'],preview:['Amazon Consumer Preview','Preview the Amazon reviews shown to your customers.']};
    return '<div class="community-workspace amazon-community"><nav class="community-navigation" aria-label="Community workspaces">'+[['discovery','Discovery'],['library','Content Library'],['preview','Consumer Preview']].map(([key,title])=>'<a href="'+h(H.href(base+'/'+key))+'" aria-current="'+(key===view?'page':'false')+'">'+title+'</a>').join('')+'</nav><header class="community-heading"><h1>'+headings[view][0]+'</h1><p>'+headings[view][1]+'</p></header><p class="community-sample">'+H.mockTag('Amazon storefront, products, reviews, sync and analytics are mockdata. No Amazon reviews are fetched.')+' Mockdata workspace · No Amazon reviews are fetched.</p>'+
      (notice?'<p role="alert">'+h(notice)+'</p>':'')+(view==='library'?library(query,undoHtml):view==='preview'?preview(query):discovery())+'</div>';
  }
  function detail(row) {
    const original=hosted?liveLink(row.url):safeAmazonUrl(row.url);
    H.drawer(row.name,'<div class="community-detail amazon-review-detail"><section><h3>Original Review</h3>'+starRating(row)+'<h3>'+h(row.name)+'</h3><p>'+h(row.author || '—')+' · '+h(row.postedAt?.slice(0,10) || '')+'</p><p>'+h(row.content)+'</p>'+reviewMedia(row,false)+(original?'<a href="'+h(original)+'" target="_blank" rel="noopener noreferrer">Original review ↗</a>':'')+'</section>'+productBlock(row)+(hosted?'':'<p>Mockdata review · This is a demo, not a collected Amazon review.</p>')+'</div>',
      hosted&&H.ctx.query.has('detail') ? button('Back to Community','res-clear-detail') : '');
  }
  const liveProductKey = row => String(row.productId || row.productUrl || row.productTitle || '');
  const liveReviews = data => data.posts.filter(row => row.platform === 'Amazon' && [4,5].includes(row.rating));
  function liveDiscovery(data, storefronts) {
    const settings = '/brand/settings/integrations/amazon?returnTo='+encodeURIComponent(base);
    const stores = storefronts?.accounts;
    const status = !storefronts ? 'Loading storefront…' : storefronts.error ? 'Could not read Amazon storefront settings.' : 'No storefront configured';
    const savedStores = stores?.filter(store => {
      if (store.status !== 'active' || !store.marketplace_domain || !liveLink(store.storefront_url)) return false;
      return new URL(store.storefront_url).hostname.replace(/^www\./,'') === store.marketplace_domain.toLowerCase().replace(/^www\./,'');
    });
    const display = savedStores?.length ? savedStores.map(store =>
      '<p class="amazon-source-label">'+h([store.label,store.marketplace_code].filter(Boolean).join(' · '))+'</p>'+
      '<div class="amazon-storefront-value" data-amazon-storefront><a href="'+h(liveLink(store.storefront_url))+'" target="_blank" rel="noopener noreferrer">'+h(store.storefront_url)+'</a></div>'
    ).join('') : '<div class="amazon-storefront-value" data-amazon-storefront>'+status+'</div>';
    return '<div class="community-discovery"><section class="community-surface">'+platformPanel+
      '<div class="amazon-storefront-heading"><h2>Amazon Storefront</h2>'+H.link('Storefront settings',settings)+'</div>'+display+
      '<dl class="amazon-collection-rules"><div><dt>Product scope</dt><dd>All products</dd></div><div><dt>Review eligibility</dt><dd>4–5 star reviews</dd></div>'+
      '<div><dt>Review source</dt><dd>Published Community reviews</dd></div></dl></section>'+
      '<section class="community-result"><h2>Review collection</h2><p>On-demand Amazon review collection is unavailable.</p>'+
      H.link('View Content Library',base+'/library')+'</section>'+H.resourceOps.communityConfig(data)+'</div>';
  }
  function liveFeed(query, reviews, preview) {
    const products = new Map(reviews.filter(liveProductKey).map(row=>[liveProductKey(row),row]));
    const selected = !preview && products.has(query.get('product')) ? query.get('product') : '';
    const filtered = reviews.filter(row=>!selected || liveProductKey(row)===selected);
    const count = Math.max(1,Number(query.get('page'))||1)*pageSize;
    const more = count<filtered.length ? button('Load more reviews','amazon-community-more',{'data-view':preview?'preview':'library'}) : '';
    const list = filtered.slice(0,count).map(row=>reviewCard(row,preview)).join('');
    if (preview) return list ? '<div class="community-phone amazon-review-phone"><div class="community-phone-header"><span>Community</span></div><div class="amazon-preview-feed">'+list+'</div>'+more+'</div>' :
      '<section class="community-empty"><h2>No visible reviews yet.</h2>'+H.link('Go to Content Library',base+'/library')+'</section>';
    return '<div class="amazon-library-toolbar"><label>Search products<input type="search" aria-label="Search products" placeholder="Product name or ASIN" data-input="amazon-community-search" value="'+h(productSearch)+'"></label>'+
      '<label>Product<select aria-label="Product" data-change="amazon-community-product"><option value="">All products</option>'+
      [...products].map(([key,row])=>{
        const searchable = ((row.productTitle || '')+' '+(row.productUrl || '')).toLowerCase();
        return '<option value="'+h(key)+'"'+(key===selected?' selected':searchable.includes(productSearch.trim().toLowerCase())?'':' hidden')+
          ' data-product-search="'+h(searchable)+'">'+h(row.productTitle || 'Reviewed product')+'</option>';
      }).join('')+'</select></label>'+
      '<span>'+filtered.length+' reviews</span></div>'+
      (list?'<div class="community-grid amazon-review-grid">'+list+'</div><p class="amazon-page-count">Showing '+Math.min(count,filtered.length)+' of '+filtered.length+' reviews</p>'+more:
        '<section class="community-empty"><h2>No reviews to display.</h2>'+H.link('Go to Discovery',base+'/discovery')+'</section>');
  }
  function analytics() {
    const posts=rows(), visible=posts.filter(row=>row.state!=='hidden');
    return '<div class="community-workspace community-analytics amazon-community"><p class="community-note">Mockdata Amazon reviews. Counts reflect the sample library. Interaction metrics are zero; no Amazon traffic is collected.</p><div class="community-metrics">'+[['Content Collected',posts.length],['Visible Content',visible.length],['Published Content',visible.length],['Impressions',0],['Content Clicks',0],['Product Clicks',0]].map(([label,value])=>'<article data-community-metric><span>'+label+'</span><strong>'+value+'</strong></article>').join('')+'</div><section class="community-surface"><h2>Content Performance</h2><div class="table-scroll community-table-scroll" role="region" tabindex="0" aria-label="Review performance"><table class="data-table"><thead><tr><th>Review</th><th>Product</th><th>Rating</th><th>Impressions</th><th>Product Clicks</th></tr></thead><tbody>'+posts.map(row=>'<tr><th>'+h(row.name)+'</th><td>'+h(catalog().find(item=>item.id===row.product)?.name)+'</td><td>'+row.rating+'</td><td>0</td><td>0</td></tr>').join('')+'</tbody></table></div></section><section class="community-surface"><h2>Product Performance</h2><p>No sample interaction events yet.</p></section></div>';
  }
  function settings() {
    const config=source();
    return '<section class="panel amazon-storefront-settings"><div class="panel-head"><h2>Community storefront · mockdata</h2></div><div class="panel-body"><p>Configure the storefront used by the standalone Amazon review demo. Production Amazon settings are unchanged.</p><label>Selling account<select id="amazon-community-account" aria-label="Community selling account">'+accounts().map(account=>'<option value="'+h(account.id)+'" '+(config.accountId===account.id?'selected':'')+'>'+h(account.name)+' · '+h(account.marketplace)+'</option>').join('')+'</select></label><label>Community storefront URL<input id="amazon-community-url" type="url" aria-label="Community storefront URL" value="'+h(config.url)+'"></label><p role="alert" id="amazon-community-settings-error" hidden></p>'+button('Save storefront','amazon-community-storefront-save')+H.link('Back to Community',base)+'</div></section>';
  }
  if (hosted) {
    H.renderAmazonCommunity = (index, query, data, gate, storefronts, workspace) => workspace(index, gate ||
      (index === 0 ? liveDiscovery(data,storefronts) : liveFeed(query,liveReviews(data),index === 2)),
      ['Amazon Community','Amazon Review Library','Amazon Consumer Preview'],
      ['View storefront rules and manage your existing collection preferences.','Browse published 4–5 star reviews by product.','Preview the Amazon reviews shown to your customers.'],
      ' amazon-community');
    H.openAmazonReview = detail;
    H.action?.('amazon-community-search',el=>{
      productSearch = el.value;
      for (const option of document.querySelectorAll('[data-product-search]')) {
        option.hidden = !option.selected && !option.dataset.productSearch.includes(productSearch.trim().toLowerCase());
      }
    });
    H.action?.('amazon-community-product',el=>{productSearch='';H.go(viewUrl('library',{product:el.value,page:''}));});
    H.action?.('amazon-community-more',el=>H.go(viewUrl(el.dataset.view,{page:Math.max(1,Number(H.ctx.query.get('page'))||1)+1})));
    return;
  }
  H.amazonCommunity={saved,persist,rows,products:catalog,page,detail,analytics,settings};
  H.action('amazon-community-refresh',()=>{if(isAmazon())return syncReviews(true);});
  H.action('amazon-community-sync-enabled',el=>{
    if(!isAmazon() || !persist({syncEnabled:el.checked}))return refreshRender();
    generation++;job=null;refreshRender();if(el.checked)syncReviews(true);
  });
  H.action('amazon-community-scenario',el=>{
    if(!isAmazon() || !persist({scenario:el.value}))return refreshRender();
    generation++;job=null;refreshRender();syncReviews(true);
  });
  H.action('amazon-community-search',el=>{
    if(!isAmazon())return;
    productSearch=el.value;
    const select=document.querySelector('[data-change="amazon-community-product"]');
    if(select)select.innerHTML=productOptions(select.value);
  });
  H.action('amazon-community-product',el=>{if(isAmazon())H.go(viewUrl('library',{product:el.value,page:''}));});
  H.action('amazon-community-more',el=>{if(isAmazon())H.go(viewUrl(el.dataset.view,{page:Math.max(1,Number(H.ctx.query.get('page'))||1)+1}));});
  H.action('amazon-community-bookmark',el=>{
    if(!isAmazon() || !rows().some(row=>row.id===el.dataset.id&&row.state!=='hidden'))return;
    const bookmarks=new Set(saved().bookmarks||[]);
    if(bookmarks.has(el.dataset.id))bookmarks.delete(el.dataset.id);else bookmarks.add(el.dataset.id);
    persist({bookmarks:[...bookmarks]});refreshRender();
  });
  H.action('amazon-community-storefront-save',()=>{
    if(!isAmazon())return;
    const accountId=document.getElementById('amazon-community-account').value, account=accounts().find(item=>item.id===accountId);
    const value=document.getElementById('amazon-community-url').value.trim(), target=document.getElementById('amazon-community-settings-error');
    if(!safeAmazonUrl(value,account) || !/\/(stores|s|sp)(\/|\?|$)/.test(new URL(value).pathname+new URL(value).search)) {
      target.hidden=false;target.textContent='Enter an HTTPS Amazon storefront for the selected selling account.';return;
    }
    try {
      H.set(sourceKey,{accountId,url:value},{requirePersistence:true});
      generation++;job=null;attempts.clear();notice='';H.render();H.toast('Sample storefront saved.');
    } catch {target.hidden=false;target.textContent='Could not save the sample storefront. Please try again.';}
  });
  H.afterRender(({path})=>{
    if(!isAmazon() || !path.startsWith(base) || path===base+'/analytics')return;
    queueMicrotask(()=>{if(isAmazon() && H.ctx.path.startsWith(base))syncReviews(false);});
  });
})();
