(() => {
  'use strict';
  const H = window.Hub;
  const {h, button, icon} = H;
  let catalogRead;
  let opened;

  function load() {
    catalogRead ??= new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = new URL('survey-question-presets.js', document.baseURI);
      script.onload = () => {
        script.remove();
        resolve(window.surveyQuestionPresetSeed?.presets);
      };
      script.onerror = () => {
        script.remove();
        reject(Error('Could not load the question catalog'));
      };
      document.head.append(script);
    }).then(catalog => {
      if(!Array.isArray(catalog))throw Error('Invalid question catalog');
      return catalog.filter(preset => preset.status === 'active' && preset.question_type === 'single_choice')
        .sort((a,b) => a.sort_order - b.sort_order)
        .map(preset => ({...preset, options:[...preset.options].sort((a,b) => a.sort_order - b.sort_order)}));
    }).catch(error => {
      catalogRead = undefined;
      throw error;
    });
    return catalogRead;
  }

  function markup() {
    const id = 'survey-question-library';
    const title = id+'-title';
    return button('Add question', 'res-add-question', {icon:'plus', variant:'primary', attrs:{
      'aria-haspopup':'dialog', 'aria-expanded':'false', 'aria-controls':id,
    }}) + '<dialog id="'+id+'" class="overlay drawer survey-library" aria-labelledby="'+title+'">'+
      '<header class="overlay-head"><h2 id="'+title+'">Add questions</h2>'+
      '<button type="button" class="icon-btn" data-do="survey-library-cancel" aria-label="Close question picker">'+icon('close')+'</button></header>'+
      '<div class="survey-library-search">'+H.pageSearch('Search questions','survey-library-search',{
        placeholder:'Search questions...',attrs:{'aria-controls':'survey-library-questions',autofocus:true},
      })+'</div><div id="survey-library-questions" class="survey-library-list"></div>'+
      button('Write your own question','survey-library-custom',{icon:'plus',variant:'ghost'})+
      '<p class="survey-library-error" data-library-error role="alert" hidden></p>'+
      '<footer class="survey-library-footer"><output aria-live="polite">0 selected</output><div>'+
      button('Cancel','survey-library-cancel',{variant:'ghost'})+
      button('Add question','survey-library-add',{variant:'primary',attrs:{disabled:true}})+'</div></footer></dialog>';
  }

  function controls(state) {
    const {panel, selected} = state;
    const count = selected.size;
    panel.querySelector('output').textContent = count+' selected';
    const add = panel.querySelector('[data-do="survey-library-add"]');
    add.disabled = !count;
    add.textContent = count > 1 ? 'Add '+count+' questions' : 'Add question';
    panel.querySelector('[data-do="survey-library-custom"]').innerHTML = icon('plus',16)+
      (count ? 'Add '+count+' &amp; write your own question' : 'Write your own question');
  }

  function render(state) {
    const {panel, catalog, failed, previouslyAdded, selected} = state;
    const list = panel.querySelector('.survey-library-list');
    if(!catalog) list.innerHTML = '<p class="survey-library-status" role="status">'+
      (failed ? H.loadError('questions')+' '+button('Retry','survey-library-retry',{size:'sm'}) : 'Loading questions…')+'</p>';
    else {
      const terms = panel.querySelector('input[type=search]').value.toLowerCase().trim().split(/\s+/).filter(Boolean);
      let result = '';
      for(const [i,preset] of catalog.entries()) {
        const text = preset.question_text;
        const added = previouslyAdded(preset.preset_key);
        if(added)selected.delete(preset.preset_key);
        if(!terms.every(term => text.toLowerCase().includes(term))) continue;
        const details = 'survey-library-option-'+i;
        result += '<label class="survey-library-option"><input type="checkbox" aria-label="'+h(text)+'" value="'+i+
          '" aria-describedby="'+details+(added?' '+details+'-added':'')+'" data-change="survey-library-select"'+
          (added?' checked disabled':selected.has(preset.preset_key)?' checked':'')+'>'+
          '<span class="survey-library-option-text"><strong>'+h(text)+'</strong><small id="'+details+'">Single choice · '+preset.options.length+
          ' options</small></span>'+(added?'<span id="'+details+'-added" class="survey-library-added">Added</span>':'')+'</label>';
      }
      list.innerHTML = result || '<p class="survey-library-status" role="status">'+
        (catalog.length?'No matching questions.':'No questions available.')+'</p>';
      list.scrollTop = 0;
    }
    controls(state);
  }

  async function read(state) {
    state.failed = false;
    render(state);
    try { state.catalog = await load(); }
    catch { state.failed = true; }
    if(opened === state && state.panel.isConnected) {
      render(state);
      if(document.activeElement === document.body)state.panel.querySelector('input[type=search]').focus({preventScroll:true});
    }
  }

  function close(restoreFocus = false) {
    if(!opened) return;
    const {panel,trigger} = opened;
    opened = undefined;
    panel.close();
    trigger.setAttribute('aria-expanded','false');
    if(restoreFocus)trigger.focus({preventScroll:true});
  }

  function open(trigger, callbacks) {
    const panel = document.getElementById(trigger.getAttribute('aria-controls'));
    if(panel.open) return;
    const state = opened = {panel, trigger, selected:new Set(), ...callbacks};
    panel.querySelector('input[type=search]').value = '';
    panel.querySelector('[data-library-error]').hidden = true;
    panel.showModal();
    trigger.setAttribute('aria-expanded','true');
    void read(state);
  }

  function add(custom) {
    const state = opened;
    if(!state || state.adding) return;
    const presets = (state.catalog || []).filter(preset =>
      state.selected.has(preset.preset_key) && !state.previouslyAdded(preset.preset_key));
    if(!custom && !presets.length) { render(state); return; }
    state.adding = true;
    const error = state.panel.querySelector('[data-library-error]');
    error.hidden = true;
    let focus;
    try {
      focus = state.append(presets,custom);
    } catch {
      error.textContent = "Couldn't add questions. Try again.";
      error.hidden = false;
      return;
    } finally {
      state.adding = false;
    }
    close();
    focus.focus({preventScroll:true});
    focus.closest('fieldset').scrollIntoView({block:'nearest'});
  }

  H.action('survey-library-search',() => {if(opened)render(opened);});
  H.action('survey-library-select',input => {
    if(!opened?.catalog) return;
    const {preset_key:key} = opened.catalog[Number(input.value)];
    if(input.checked && !opened.previouslyAdded(key))opened.selected.add(key);
    else opened.selected.delete(key);
    controls(opened);
  });
  H.action('survey-library-retry',() => {if(opened)void read(opened);});
  H.action('survey-library-add',() => add(false));
  H.action('survey-library-custom',() => add(true));
  H.action('survey-library-cancel',() => close(true));
  H.afterRender(() => {if(opened && !opened.panel.isConnected)opened = undefined;});
  document.addEventListener('cancel', event => {
    if(event.target !== opened?.panel) return;
    event.preventDefault();
    close(true);
  }, true);
  document.addEventListener('click', event => {
    if(event.target !== opened?.panel) return;
    const bounds = opened.panel.getBoundingClientRect();
    if(event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom)close(true);
  });
  document.addEventListener('keydown', event => {
    if(event.key === 'Enter' && event.target.matches('#survey-question-library input[type=search]'))event.preventDefault();
  });
  H.surveyQuestionLibrary = {markup, open};
})();
