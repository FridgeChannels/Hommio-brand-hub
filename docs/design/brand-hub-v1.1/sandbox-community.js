// Only the local catalog adapter imports this module. No API credentials or live post IDs.
const examples = [
  ['Blueberry protein bar','community-samples/blueberry-bite','Berry flavor on the go','I keep one in my bag for the train. The little blueberry pieces are my favorite part.'],
  ['Brownie energy bar','community-samples/brownie-hero','Chocolate after a long ride','The chewy center tastes like brownie batter. I like mine chilled after a ride.'],
  ['Peanut butter','recipe-ingredients/peanut-butter','Easy to spread','A quick stir and it spreads right across toast. Also great with sliced apples.'],
  ['Rolled oats','recipe-ingredients/rolled-oats','Made for overnight oats','These hold their shape overnight with milk and cinnamon. I add fruit in the morning.'],
  ['Greek yogurt','recipe-ingredients/greek-yogurt','A creamy breakfast','Thick enough to hold a layer of granola. The tang pairs well with a little honey.'],
  ['Dark chocolate','recipe-ingredients/chocolate-bar-pieces','Just enough sweetness','A square with coffee makes a lovely afternoon break. It has a nice clean snap.'],
  ['SAMSUNG','', 'Clear picture in daylight','The picture stays easy to see in our bright living room. Setup took just a few minutes.'],
];
const names=['Avery','Alex','Morgan','Sam','Taylor','Robin','Jordan','Riley','Casey','Cameron','Jamie'];
const uses=['','A good size to share.','I brought this pack on vacation.','We split the box at work.','I keep extras in the pantry.','The larger pack lasted our family a week.','I bought this size for a group trip.','This is the size we reorder.'];
function review(product,index,started){
  const [,image,title,body]=examples.find(([prefix])=>product.title.startsWith(prefix))||examples.at(-1);
  const n=Number(product.asin?.match(/^B0SB0*(\d+)$/)?.[1])||index+1;
  const pack=Math.floor((n-1)/6);
  const asset=path=>new URL(path,document.baseURI).href;
  const photo=image?asset(image+'.webp'):null;
  return {
    id:'sandbox:'+product.asin,source:'amazon_review',rating:n%3?5:4,
    title:title+(pack?' · '+(pack+1)*2+' pack':''),body:[body,uses[pack]].filter(Boolean).join(' '),
    author:names[(n-1)%names.length]+' '+String.fromCharCode(65+(n*7)%26)+'.',
    posted_at:new Date(started-(n-1)*3600000).toISOString(),
    product_id:String(product.id),product_title:product.title,product_url:product.url,asin:product.asin,
    product_image:product.image_url?.startsWith('/brand-ui-assets/')?asset(product.image_url):photo,
    image_url:photo,source_url:'https://www.amazon.com/gp/customer-reviews/SANDBOX'+product.asin,
  };
}

export function communityStore({storage,key,setup,catalog,active}){
  const read=()=>JSON.parse(storage.getItem(key)||'{}');
  const write=data=>{
    if(!active())throw Error('Reopen the Amazon sandbox.');
    storage.setItem(key,JSON.stringify(data));
  };
  const update=patch=>write({...read(),...patch});
  async function load(){
    const {products,accounts,started}=await catalog();
    const data=read();
    const enabled=data.enabled!==false, sync=data.sync!==false;
    const received=new Set(data.received);
    const posts=products.map((p,i)=>review(p,i,started)).filter(p=>enabled&&(sync||received.has(p.id)));
    return {
      sandbox:true,channel:'amazon',mode:'default',tags:[],sources:[],availableTags:[],enabled,brandDisabled:!enabled,sync,accounts,reviewVisibility:true,
      posts:posts.map(p=>({...p,amazon_hidden:!!data.hidden?.[p.id],saved:!!data.saved?.[p.id]}))
    };
  }
  function setting({action,id,hidden,sync,enabled},posts){
    if(action==='set-sync'){
      update({sync,received:sync?[]:posts.map(p=>p.id)});
      return {sync};
    }
    if(action==='set-review-hidden'&&posts.some(p=>p.id===id)){
      update({hidden:{...read().hidden,[id]:hidden}});
      return {id,hidden};
    }
    if(action==='set-enabled'){update({enabled});return {enabled};}
    throw Error('Review unavailable.');
  }
  async function report(from,to){
    const {enabled,posts}=await load();
    const events=read().events||[];
    const totals={impressions:0,contentClicks:0,productClicks:0};
    const visible=new Map(posts.filter(p=>!p.amazon_hidden).map(p=>[p.id,{
      id:p.id,title:p.title,source:p.source,rating:p.rating,imageUrl:p.image_url,productTitle:p.product_title,...totals
    }]));
    const start=Date.parse(from),end=Date.parse(to);
    for(const [time,id,metric] of events){
      const post=visible.get(id);
      if(!(time>=start&&time<=end)||!Object.hasOwn(totals,metric))continue;
      if(post)post[metric]++;
      totals[metric]++;
    }
    const rows=[...visible.values()];
    return {enabled,sandbox:true,total:rows.length,posts:rows,...totals,
      products:rows.filter(p=>p.productClicks).map(p=>({title:p.productTitle,clicks:p.productClicks}))};
  }
  async function preview(){
    const result=await load();
    const posts=result.posts.filter(p=>!p.amazon_hidden);
    const card={sn:'SANDBOX-COMMUNITY',channel:'amazon',outboundPolicy:1,brand:setup().brandName};
    const feed=posts.map(p=>({
      id:p.id,title:p.title,body:p.body,rating:p.rating,author:p.author,source:p.source,saved:p.saved,
      imageUrl:p.image_url,original:p.source_url,time:p.posted_at,tags:[],
      product:{id:p.product_id,title:p.product_title,imageUrl:p.product_image,url:p.product_url,asin:p.asin}
    }));
    return {appearance:{name:card.brand},label:'Community',sandboxFeed:{card,posts:feed}};
  }
  function record(feed,{type,id,productId,saved}){
    const post=feed.posts.find(p=>p.id===id);
    const data=read();
    if(!post||data.enabled===false||data.hidden?.[id])return false;
    if(type==='bookmark'&&typeof saved==='boolean'){
      update({saved:{...data.saved,[id]:saved}});
      return true;
    }
    const metric={community_impression:'impressions',community_content_click:'contentClicks',community_product_click:'productClicks'}[type];
    if(!metric||typeof metric!=='string'||(metric==='productClicks'&&productId!==post.product.id))return false;
    const events=data.events||[];
    events.push([Date.now(),id,metric]);
    update({events});
    return true;
  }
  return {load,setting,preview,report,record};
}
