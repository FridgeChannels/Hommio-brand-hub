/* Loaded only in the local brand administrator workspace. */
(() => {
  const H = window.Hub;
  const route = '/brand/analytics/card-evidence';
  const commerceLabels = {product_impression:'Product impressions', recommendation_click:'Product clicks', cart_add:'Adds to cart',
    cart_quantity_change:'Cart quantity changes', cart_remove:'Removals from cart', purchase_cta_click:'Purchase link clicks'};
  let request, timer;
  H.page(route, (_path, query) => {
    if (H.channel() !== 'dtc') return H.empty('Card evidence unavailable', 'Select the DTC channel.');
    const sn = query.get('sn') || '';
    return H.head({title:'Card evidence', back:H.backLink('Analytics','/brand/analytics')})+
      '<section class="panel"><form id="card-evidence-form" class="toolbar">'+
      '<label>Card number <input name="sn" maxlength="160" value="'+H.h(sn)+'"></label> '+
      '<label>Evidence <select name="view" aria-label="Evidence"><option value="list">Shopping list</option><option value="commerce"'+
      (query.get('view')==='commerce'?' selected':'')+'>Product activity</option><option value="opens"'+(query.get('view')==='opens'?' selected':'')+'>Card opens</option><option value="survey"'+(query.get('view')==='survey'?' selected':'')+'>Survey answers</option><option value="bookmarks"'+(query.get('view')==='bookmarks'?' selected':'')+'>Community bookmarks</option><option value="recipes"'+(query.get('view')==='recipes'?' selected':'')+'>Recipe reading</option><option value="ingredients"'+(query.get('view')==='ingredients'?' selected':'')+'>Recipe ingredients on list</option><option value="quikr"'+(query.get('view')==='quikr'?' selected':'')+'>Quikr conversations</option></select></label> '+
      '<button class="btn primary" type="submit">View card</button></form>'+
      '<div id="card-evidence-result" aria-live="polite"></div></section>';
  });
  H.afterRender(({path,query}) => {
    clearTimeout(timer);request?.abort();
    if (H.channel() !== 'dtc') return;
    if (path === '/brand/analytics') {
      const heading = document.querySelector('#content h1');
      if (heading) heading.insertAdjacentHTML('afterend',H.link('Card evidence',route));
      return;
    }
    if (path !== route) return;
    const form=document.getElementById('card-evidence-form'), output=document.getElementById('card-evidence-result');
    form.addEventListener('submit',event=>{
      event.preventDefault();
      const value=form.elements.sn.value.trim();
      const view=form.elements.view.value;
      if(value || view==='opens') H.go(route+'?'+new URLSearchParams(value?{sn:value,view}:{view}));
      else {form.elements.sn.setCustomValidity('Enter a card number.');form.elements.sn.reportValidity();form.elements.sn.setCustomValidity('');}
    });
    const sn=query.get('sn'), quikr=query.get('view')==='quikr',commerce=query.get('view')==='commerce',opens=query.get('view')==='opens',survey=query.get('view')==='survey',bookmarks=query.get('view')==='bookmarks',recipes=query.get('view')==='recipes',ingredients=query.get('view')==='ingredients';
    if(!sn && !opens) return;
    const controller = new AbortController();
    request = controller;
    let previous;
    async function read() {
      try {
        const url='/api/admin/intelligence/evidence?'+new URLSearchParams({channel:'dtc',...(sn?{cardSn:sn}:{}),...((recipes || survey || bookmarks) && query.has('asOf')?{asOf:query.get('asOf')}:{}),view:quikr?'quikr':ingredients?'ingredients':recipes?'recipes':bookmarks?'bookmarks':survey?'survey':opens?'opens':commerce?'commerce':'list'});
        const early=quikr && window.takeInitialBrandRead?.(url);
        const response=(early && await early) || await fetch(url,{signal:controller.signal,cache:'no-store'});
        if(!output.isConnected || controller.signal.aborted) return;
        if(!response.ok) {
          output.textContent=response.status===404?'No card evidence available.':'Could not read card evidence.';
          previous=undefined;
          return;
        }
        const data=await response.json();
        if(!output.isConnected || controller.signal.aborted) return;
        if(quikr) {
          if(!data.sessions.length){output.textContent='No verified Quikr turns available for this card.';return;}
          const date=t=>H.h(window.WorkspaceTime.formatDisplay(t));
          const needs={ready_to_reorder:'Wants to buy again',needs_guidance:'Needs usage guidance',view_wallet:'Wants to view coupons',check_flavor_availability:'Checking flavor availability'};
          const needLabel=s=>s.state==='ended'?'Conversation ended':s.needState==='retracted'?'Request closed':needs[s.need]||'Current need unknown';
          output.innerHTML='<h2>Quikr conversations</h2><p>Shared card · '+(data.more?'Latest 50 conversations':'Observed text turns')+'</p><ul>'+
            data.sessions.map(s=>'<li data-quikr-session><strong data-quikr-count>'+H.h(String(s.turnCount))+'</strong> '+
              (s.turnCount===1?'turn':'turns')+' · '+(s.state==='open'?'Open':'Ended')+' · Last question '+date(s.lastTurn)+' · <span data-quikr-need>'+H.h(needLabel(s))+'</span>'+
              (s.lastConfirmedInput==='audio'?' · '+(s.transcriptionState==='ready'?'Recording transcribed':'Recording saved'):'')+'</li>').join('')+'</ul>';
        } else if(opens) {
          const display=n=>n==null?'Unknown':H.h(String(n));
          output.innerHTML='<h2>'+ (sn?'Card opens':'All registered card opens')+'</h2><p>Last 30 calendar days · Shared cards</p><dl>'+
            '<dt>Verified demo opens</dt><dd data-event="open_card">'+display(data.verifiedDemoOpens)+'</dd>'+
            '<dt>Demo cards opened / eligible</dt><dd>'+display(data.openedDemoCards)+' / '+display(data.eligibleDemoCards)+'</dd>'+
            '<dt>Opens with unknown source</dt><dd>'+display(data.unknownSourceOpens)+'</dd>'+
            '<dt>Verified live opens</dt><dd>'+display(data.liveOpens)+'</dd></dl>'+
            (data.periodCards?'<h3>Verified demo cards by open time</h3><dl>'+
              ['Morning','Afternoon','Evening','Night'].map(period=>
                '<dt>'+H.h(period)+'</dt><dd>'+display(data.periodCards[period])+'</dd>').join('')+'</dl>':'');
        } else if(ingredients) {
          if(data.coverage!=='observed') { output.textContent='No verified recipe additions available for this card.'; return; }
          output.innerHTML='<h2>Ingredients added from recipes</h2><p>Shared card · '+(data.more?'Latest 50 additions':'Verified list additions')+'</p>'+
            data.items.map(i=>'<section data-ingredient><h3>'+H.h(i.ingredientName || 'Unverified ingredient')+'</h3><p>'+H.h(i.recipeTitle)+'</p><dl>'+
              '<dt>Servings selected</dt><dd>'+H.h(String(i.selectedServings ?? 'Unknown'))+'</dd>'+
              '<dt>List quantity when added</dt><dd>'+(i.amountKnown===true?H.h([i.value,i.unit].filter(Boolean).join(' ')):i.amountKnown===false?'Unspecified':'Unknown')+'</dd>'+
              '<dt>Currently needed from this recipe</dt><dd data-ingredient-state>'+(i.currentPending===true?'Yes':i.currentPending===false?'No':'Unknown')+
              '</dd><dt>Added</dt><dd>'+H.h(window.WorkspaceTime.formatDisplay(i.addedAt))+'</dd></dl></section>').join('');
        } else if(recipes) {
          if(data.coverage!=='observed') { output.textContent='No verified recipe reading available for this card.'; return; }
          output.innerHTML='<h2>Recipe reading</h2><p>Shared card · '+(data.more?'Latest 50 recipes':'Observed visible intervals')+'</p>'+
            data.recipes.map(r=>'<section><h3>'+H.h(r.title || r.recipeId)+'</h3><dl><dt>Started</dt><dd>'+H.h(String(r.starts))+
              '</dd><dt>Visible for 5 seconds</dt><dd data-recipe-qualified>'+H.h(String(r.qualified))+'</dd></dl></section>').join('');
        } else if(bookmarks) {
          if (data.coverage!=='observed') { output.textContent='No verified bookmark changes available for this card.'; return; }
          const state=value=>value===true?'Saved':value===false?'Not saved':'Unknown';
          const historic=query.has('asOf');
          output.innerHTML='<h2>Community bookmarks</h2><p>Shared card · '+(data.more?'Latest 50 posts':'Verified changes')+'</p>'+
            data.posts.map(p=>'<section><h3>'+H.h(p.title || p.postId)+'</h3><dl>'+
              '<dt>Previously saved</dt><dd>'+ (p.everSaved===true?'Yes':'Unknown')+'</dd>'+
              '<dt>'+(historic?'Last observed state':'Current state')+'</dt><dd data-bookmark-state>'+state(historic?p.lastObservedSaved:p.currentSaved)+'</dd>'+
              '<dt>Save actions</dt><dd>'+H.h(String(p.saves))+'</dd><dt>Remove actions</dt><dd>'+H.h(String(p.unsaves))+'</dd></dl></section>').join('');
        } else if(survey) {
          const key=JSON.stringify(data);
          if(key===previous) return;
          previous=key;
          if(data.coverage!=='observed') {
            output.textContent='No verified survey answers available for this card.';
            return;
          }
          const time=t=>H.h(window.WorkspaceTime.formatDisplay(t));
          const stockLabels={still_have_stock:'Still have stock',ready_to_restock:'Ready to restock',unsure:'Stock unknown'};
          const stock=(data.stock || []).map(item=>'<dt>'+H.h(item.title)+'</dt><dd><strong data-stock-state>'+H.h(stockLabels[item.state])+
            '</strong> · Shared card · Reported '+time(item.observedAt)+' · Valid until '+time(item.validUntil)+'</dd>').join('');
          output.innerHTML=(stock?'<h2>Household stock reported on this card</h2><dl>'+stock+'</dl>':'')+'<h2>Reviewed survey answers</h2><p>Shared card · '+(data.more?'Latest 50 answers':'Survey submissions')+'</p><dl>'+
            data.statements.map(s=>'<dt>'+H.h(s.label)+'</dt><dd><strong data-survey-choice>'+H.h(Array.isArray(s.value)?s.value.join(', '):String(s.value))+'</strong>'+
              (s.answerKind==='rating'?' / '+H.h(String(s.ratingScale)):'')+(s.complete===false?' · Partially reviewed':'')+' · Answered '+
              time(s.observedAt)+' · Available '+time(s.availableAt)+'</dd>').join('')+'</dl>';
        } else if(commerce) {
          const key=JSON.stringify(data);
          if(key===previous) return;
          previous=key;
          if(data.coverage!=='observed') {
            output.textContent='No verified product activity available for this card.';
            return;
          }
          output.innerHTML='<h2>Verified product activity</h2><p>Shared card · Last 30 days · Latest observed '+
            H.h(window.WorkspaceTime.formatDisplay(data.observedAt))+'</p><dl>'+Object.entries(commerceLabels)
            .filter(([name])=>data.counts[name]>0)
            .map(([name,label])=>'<dt>'+label+'</dt><dd data-event="'+name+'">'+H.h(String(data.counts[name]))+'</dd>').join('')+'</dl>';
        } else if(data.coverage==='known') {
          const key=JSON.stringify([data.watermark,data.availableAt,data.result]);
          if(key!==previous){
            const time=value=>'<time datetime="'+H.h(value)+'">'+H.h(window.WorkspaceTime.formatDisplay(value))+'</time>';
            output.innerHTML='<h2>Open shopping list items</h2><strong id="card-evidence-count">'+H.h(String(data.result))+
              '</strong><p id="card-evidence-source">Shopping list · Shared card · Observed '+time(data.observedAt)+' · Available '+time(data.availableAt)+'</p>';
          }
          previous=key;
        } else {
          previous=undefined;
          output.textContent=data.reason==='updates_pending'?'Updating the shopping list count.':
            data.reason==='source_changed'?'The shopping list changed. A verified count is pending.':'No verified count available.';
        }
      } catch {
        if(!controller.signal.aborted && output.isConnected){previous=undefined;output.textContent='Could not read card evidence.';}
      } finally {
        if(!controller.signal.aborted && output.isConnected) timer=setTimeout(read,5000);
      }
    }
    output.textContent='Loading card evidence…';
    read();
  });
})();
