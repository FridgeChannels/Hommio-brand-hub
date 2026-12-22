const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {webcrypto} = require('node:crypto');

test('registered audience starts with optional filters and edits its own batch range', () => {
  const actions = {};
  const H={h:String,channel:()=>'dtc',badge:()=>'',emptySelectOption:()=>'',render:()=>{},button:()=>'',action:(id,act)=>actions[id]=act};
  const hooks=[];
  H.afterRender=fn=>hooks.push(fn);
  H.choiceMenu=(label,...commands)=>'<div aria-label="'+label+'">'+commands.join('')+'</div>';
  const context={window:{Hub:H},crypto:webcrypto,AbortController,setTimeout,clearTimeout,
    document:{querySelector:()=>null,querySelectorAll:()=>[]},CSS:{escape:String}};
  vm.runInNewContext(readFileSync(join(__dirname,'../../docs/design/brand-hub-v1.1/audience-builder.js'),'utf8'),context);
  const draft={id:'new',audienceGroups:[]};
  const rows=['shopping_list_interest','price_preference','household_size','recipe_interest'].map(key=>({key,label:key,multiple:true,options:[]}));
  let batchesLoading=false;
  const editor=context.window.createCampaignAudience({sample:{catalog:{filters:[]}},draft:()=>draft,setDraft:()=>{},
    active:()=>true,panel:(name,html)=>html,btn:()=>'',field:(name,html)=>html,select:()=>'',live:{enabled:()=>true,
      batchesLoading:()=>batchesLoading,batchStatus:()=>batchesLoading?'Loading batches…':'',catalog:()=>rows,batches:()=>batchesLoading?[]:[{id:'b1',label:'Batch 1'},{id:'b2',label:'Batch 2'}],products:()=>[],coupons:()=>[]}});
  editor.render(draft);
  const first=draft.audienceGroups[0];
  assert.equal(first.cardScope,'all');
  assert.equal(first.filters.length,0);
  actions['ab-add-audience']();
  const second=draft.audienceGroups[1];
  const control=(value,checked)=>({dataset:{id:second.id},value,checked});
  actions['ab-scope'](control('batches'));
  actions['ab-preview'](control());
  assert.match(editor.render(draft),/Select at least one batch/i);
  actions['ab-batch'](control('b1',true));
  actions['ab-batch'](control('b2',true));
  assert.deepEqual([...second.batchIds],['b1','b2']);
  assert.equal(first.cardScope,'all');
  assert.deepEqual([...first.batchIds],[]);
  actions['ab-add-rule'](control());
  const html=editor.render(draft);
  for(const label of ['Shopping Behavior','Price &amp; Promotion','Household Profile','Content Interests'])
    assert.ok(html.includes(label.replace('&amp;','&')) || html.includes(label),label);
  actions['ab-add-clause'](control());
  actions['ab-add-rule']({dataset:{id:second.id,clause:'0'}});
  assert.deepEqual([...second.filters].map(clause=>clause.length),[2,1]);
  actions['ab-scope'](control('all'));
  assert.deepEqual([...second.batchIds],[]);
  const missingId='c4427ab3-ba34-4778-8bb5-0d69f8f47a17';
  Object.assign(second,{audienceId:'saved',cardScope:'batches',batchIds:['b1',missingId]});
  batchesLoading=true;
  let card=editor.render(draft);
  assert.ok(!card.includes(missingId));
  assert.match(card,/Loading batches…/);
  batchesLoading=false;
  card=editor.render(draft);
  assert.ok(!card.includes(missingId));
  assert.match(card,/Batch 1, Unavailable batch/);
  assert.ok(hooks.length>0);
  for(const hook of hooks)hook();
});
