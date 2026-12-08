(function identityColors(){
  'use strict';
  const H=window.Hub;
  const fields=new Set(['primary','secondary']);
  const byId=id=>document.getElementById(id);
  function hex(raw) {
    const value=String(raw??'').trim().replace(/^#/,'');
    if(/^[\da-f]{3}$/i.test(value)) return '#'+[...value].map(digit=>digit+digit).join('').toUpperCase();
    if(/^[\da-f]{6}$/i.test(value)) return '#'+value.toUpperCase();
    return null;
  }
  H.colorValue=key=>hex(byId('identity-hex-'+key)?.value);
  function iconButton(key, label, action, content, attrs=''){
    return `<button type="button" class="identity-color-btn" data-do="${action}" data-color-key="${key}" aria-label="${H.h(label)}" title="${H.h(label)}" ${attrs}>${content}</button>`;
  }
  H.colorField=(key,label,value,help)=>{
    if(!fields.has(key))return '';
    const paint=hex(value)||'#000000';
    const pick=iconButton(key,`Pick ${key} color`,'identity-pick',`<i aria-hidden="true" data-hex="${paint}" style="background:${paint}"></i>`,`aria-expanded="false" aria-controls="identity-picker-${key}"`);
    const copy=iconButton(key,`Copy ${key} hex`,'identity-copy',H.icon('copy',16),!hex(value)?'disabled':'');
    return `<section class="identity-color-field" data-brand-color="${key}" aria-labelledby="identity-label-${key}">
      <label id="identity-label-${key}" for="identity-hex-${key}">${H.h(label)}</label>
      <div class="identity-color-line">${pick}<input type="text" id="identity-hex-${key}" class="identity-hex" value="${H.h(hex(value)||value||'')}" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-invalid="${!hex(value)}" aria-describedby="identity-color-help-${key} identity-color-error-${key}" data-input="identity-hex-edit" data-color-key="${key}">${copy}</div>
      <p class="identity-color-help" id="identity-color-help-${key}">${H.h(help||'')}</p>
      <p class="identity-color-error" role="status" id="identity-color-error-${key}" ${hex(value)?'hidden':''}>Enter a 3- or 6-digit hex color.</p>
      <div class="identity-color-recommendation" data-recommend-color="${key}" hidden></div>
      <div class="identity-picker-panel" id="identity-picker-${key}" hidden></div>
    </section>`;
  };
  function update(key,raw,{setText=false}={}){
    const input=byId('identity-hex-'+key);
    if(!input)return;
    const field=input.closest('[data-brand-color]');
    const value=hex(raw);
    if(setText && value) input.value=value;
    input.setAttribute('aria-invalid',String(!value));
    input.setCustomValidity(value?'':'Enter a 3- or 6-digit hex color.');
    byId('identity-color-error-'+key).hidden=Boolean(value);
    const copy=field.querySelector('[data-do="identity-copy"]');
    copy.disabled=!value;
    if(value){
      const swatch=field.querySelector('[data-do="identity-pick"] i');
      swatch.dataset.hex=value;swatch.style.backgroundColor=value;
      const panel=field.querySelector('.identity-picker-panel:not([hidden])');
      if(panel) setPending(panel,value);
    }
    H.onIdentityColorChange?.(key,value);
  }
  H.action('identity-hex-edit',input=>update(input.dataset.colorKey,input.value));
  document.addEventListener('focusout',event=>{
    const input=event.target;
    if(!input.matches?.('.identity-hex'))return;
    const value=hex(input.value);
    if(value) input.value=value;
  });
  document.addEventListener('color-changed',event=>{
    const panel=event.target.closest?.('.identity-picker-panel');
    if(panel && event.target.localName==='hex-color-picker') setPending(panel,hex(event.detail.value));
  });
  H.action('identity-copy',async button=>{
    const key=button.dataset.colorKey, input=byId('identity-hex-'+key), value=H.colorValue(key);
    if(!value){input.focus();return;}
    try{
      if(!navigator.clipboard?.writeText) throw Error('Clipboard unavailable');
      await navigator.clipboard.writeText(value);
    }catch{
      // Older local-file browsers allow copying a selection directly in the user gesture.
      input.value=value;input.focus();input.select();
      if(!document.execCommand('copy')){H.toast('Hex selected. Use your device’s copy command.');return;}
    }
    H.toast(`${value} copied`);
  });
  function closePanel(panel,restoreFocus=false){
    const field=panel.closest('[data-brand-color]'), trigger=field.querySelector('[data-do="identity-pick"]');
    panel.hidden=true;panel.replaceChildren();
    trigger.setAttribute('aria-expanded','false');
    if(restoreFocus)trigger.focus();
  }
  function setPending(panel,value){
    if(!value)return;
    panel.dataset.pendingColor=value;
    panel.querySelector('[data-pending-color]').textContent=value;
    const picker=panel.querySelector('hex-color-picker');
    if(hex(picker.color)!==value)picker.color=value;
  }
  function openPanel(key){
    const panel=byId('identity-picker-'+key);
    const trigger=panel.closest('[data-brand-color]').querySelector('[data-do="identity-pick"]');
    document.querySelectorAll('.identity-picker-panel:not([hidden])').forEach(other=>{if(other!==panel) closePanel(other);});
    const value=H.colorValue(key)||hex(trigger.querySelector('i').dataset.hex)||'#808080';
    panel.innerHTML=`<hex-color-picker color="${value}" aria-label="${key} color picker"></hex-color-picker>
      <div class="identity-palette-head"><span>Logo colors</span>${'EyeDropper' in window && window.isSecureContext ? iconButton(key,'Sample screen color','identity-screen','Sample screen') : ''}</div>
      <div class="identity-logo-swatches" aria-live="polite"></div>
      <div class="identity-picker-footer"><span>Selected <code data-pending-color></code></span><div>
        ${H.button('Cancel','identity-cancel',{variant:'ghost',size:'sm'})}
        ${H.button('Apply color','identity-apply',{variant:'primary',size:'sm'})}
      </div></div>`;
    panel.hidden=false;trigger.setAttribute('aria-expanded','true');
    setPending(panel,value);
    H.refreshIdentitySwatches();
    return panel;
  }
  H.action('identity-pick',(button,event)=>{
    const panel=byId('identity-picker-'+button.dataset.colorKey);
    if(panel.hidden){
      openPanel(button.dataset.colorKey);
      if(event.detail===0)panel.querySelector('hex-color-picker')?.shadowRoot?.querySelector('[role=slider]')?.focus();
    }else closePanel(panel,true);
  });
  document.addEventListener('keydown',event=>{
    if(event.key!=='Escape')return;
    const panel=event.target.closest?.('[data-brand-color]')?.querySelector('.identity-picker-panel:not([hidden])');
    if(panel){event.preventDefault();closePanel(panel,true);}
  });
  H.action('identity-cancel',button=>closePanel(button.closest('.identity-picker-panel'),true));
  H.action('identity-apply',button=>{
    const panel=button.closest('.identity-picker-panel');
    const key=panel.closest('[data-brand-color]').dataset.brandColor;
    update(key,panel.dataset.pendingColor,{setText:true});
    closePanel(panel,true);
  });
  H.action('identity-screen',async button=>{
    if(!window.EyeDropper)return;
    try{
      const result=await new EyeDropper().open();
      if(button.isConnected) setPending(button.closest('.identity-picker-panel'),hex(result.sRGBHex));
    }catch(error){if(error.name!=='AbortError')H.toast('Screen sampling is unavailable. Select a color in the picker.');}
  });
  let cachedLogo, cachedSwatches;
  async function sampleColors(source){
    const result=window.HommioColorTools.Vibrant.from(source).maxDimension(160).maxColorCount(16).build();
    await result.getPalette();
    const picked=[];
    const candidates=result.result.colors.slice().sort((a,b)=>b.population-a.population);
    for(const swatch of candidates){
      if(!swatch.population)continue;
      const rgb=swatch.rgb;
      if(picked.every(previous=>rgb.reduce((total,channel,i)=>total+(channel-previous.rgb[i])**2,0)>1100)) picked.push(swatch);
      if(picked.length===6)break;
    }
    return picked.map(s=>hex(s.hex)).filter(Boolean);
  }
  H.logoSwatches=source=>{
    if(!H.brandLogoSource(source))return Promise.resolve([]);
    if(source===cachedLogo)return cachedSwatches;
    cachedLogo=source;
    const request=sampleColors(source).catch(error=>{
      if(!/^https:\/\//i.test(source) || new URL(document.baseURI).pathname!=='/brand-ui-assets/' ||
        H.identityLogo?.()!==source)throw error;
      return sampleColors(new URL('/api/brand/identity?view=logo-sample',location.origin).href);
    }).catch(error=>{
      if(cachedSwatches===request){cachedLogo=null;cachedSwatches=null;}
      throw error;
    });
    cachedSwatches=request;
    return request;
  };
  function secondaryShade(color){
    const rgb=color.slice(1).match(/../g).map(channel=>parseInt(channel,16));
    const light=rgb.some(channel=>channel<200);
    return '#'+rgb.map(channel=>Math.round(light?channel+(255-channel)*.8:channel*.76).toString(16).padStart(2,'0')).join('').toUpperCase();
  }
  function renderRecommendation(element,colors){
    const key=element.dataset.recommendColor;
    const derived=key==='secondary' && colors.length===1;
    const value=key==='primary'?colors[0]:colors[1]||(derived?secondaryShade(colors[0]):'');
    element.hidden=!value;
    element.innerHTML=value?`<button type="button" class="identity-logo-swatch identity-recommended-color" data-do="identity-logo-swatch"
      data-color-key="${key}" data-hex="${value}" aria-label="Recommended ${key} color ${value}"
      title="${derived?'Derived from the main logo color':'Sampled from the logo'}"><i aria-hidden="true" style="background:${value}"></i>
      Recommended ${key} <code>${value}</code>${derived?' <span class="muted">· Derived shade</span>':''}</button>`:'';
  }
  const displayedLogo=new WeakMap();
  H.refreshIdentitySwatches=async()=>{
    const recommendations=[...document.querySelectorAll('[data-recommend-color]')];
    if(!recommendations.length)return;
    const area=document.querySelector('.identity-picker-panel:not([hidden]) .identity-logo-swatches');
    const source=H.identityLogo?.()||'';
    for(const element of recommendations){
      if(displayedLogo.get(element)===source)continue;
      displayedLogo.delete(element);
      renderRecommendation(element,[]);
    }
    if(area)area.textContent=source?'Sampling logo…':'Upload a brand logo to sample its colors.';
    if(!source)return;
    try{
      const colors=await H.logoSwatches(source);
      if(H.identityLogo?.()!==source)return;
      for(const element of recommendations){
        if(!element.isConnected || displayedLogo.get(element)===source)continue;
        renderRecommendation(element,colors);
        displayedLogo.set(element,source);
      }
      if(!area?.isConnected)return;
      const key=area.closest('[data-brand-color]').dataset.brandColor;
      if(!colors.length){area.textContent='No usable colors found in this logo.';return;}
      area.innerHTML=colors.map(value=>`<button type="button" class="identity-logo-swatch" data-do="identity-logo-swatch" data-color-key="${key}" data-hex="${value}" aria-label="Use logo color ${value}" title="${value}"><i style="background:${value}"></i></button>`).join('');
    }catch{
      if(area?.isConnected && H.identityLogo?.()===source)area.textContent='Could not sample this logo. Choose a color in the picker.';
    }
  };
  H.afterRender(H.refreshIdentitySwatches);
  H.action('identity-logo-swatch',button=>{
    const key=button.dataset.colorKey, panel=byId('identity-picker-'+key);
    if(panel.hidden){
      openPanel(key);
      panel.querySelector('[data-do="identity-apply"]').focus();
    }
    setPending(panel,button.dataset.hex);
  });
})();
