(() => {
  'use strict';
  const H = window.Hub;
  const { h, icon, href } = H;
  const base = '/brand/help-center';
  const link = (id = '', section = '') => h(href(base + (id ? '/' + id : '') + (section ? '?section=' + section : '')));
  const quick = [
    ['account','flag','Getting started'], ['default-banner','layers','Customize the home page'],
    ['coupons','ticket','Set up rewards'], ['reconciliation','orders','Verify cards']
  ];
  let loading = false;
  function loadGuide() {
    if (loading) return;
    loading = true;
    const script = document.createElement('script');
    script.src = './help-guide.js';
    script.onload = script.onerror = () => {
      loading = false;
      script.remove();
      if (!document.getElementById('hc-loading')) return;
      if (H.helpGuide) H.render();
      else document.getElementById('hc-loading').innerHTML = H.empty('Couldn’t load the guide','Check your connection and try again.',H.button('Try again','hc-retry'));
    };
    document.head.append(script);
  }
  H.action('hc-retry', () => H.render());

  function searchBox(compact=false) {
    return `<label class="hc-search">${icon('search',20)}<input type="search" aria-label="Search Help Center"
      data-input="hc-search" placeholder="${compact ? 'Search Help Center' : 'Search for products, banners, coupons, batches…'}" autocomplete="off"></label>`;
  }
  function articleLinks(topic, current) {
    return H.helpGuide.articles.filter(a => a.topic === topic).map(a =>
      `<a href="${link(a.id)}" ${a === current ? 'aria-current="page"' : ''}>${h(a.title)}</a>`).join('');
  }
  function home() {
    const { title, intro, topics, articles } = H.helpGuide;
    return `<div class="hc-home">
      <header><h1>Help Center</h1><h2>How can we help you?</h2>${searchBox()}</header>
      <div id="hc-browse">
        <h2>Quick access</h2>
        <div class="hc-quick">${quick.map(([id,glyph,label]) =>
          `<a href="${link(id)}">${icon(glyph,20)}<span>${label}</span>${icon('arrow-right',16)}</a>`).join('')}</div>
        <h2>Browse by topic</h2>
        <div class="hc-topics">${topics.map((topic,i) =>
          `<details class="hc-topic"><summary>${icon(topic.icon,21)}
            <span><strong>${h(topic.label)}</strong><small>${h(topic.title === topic.label ? 'Account, delivery, rewards and syncing issues' : topic.title)}</small></span>
            <span class="hc-count">${articles.filter(a=>a.topic===i).length} articles</span>${icon('chevron-down',16)}</summary>
            <div>${articleLinks(i)}</div></details>`).join('')}</div>
        <details class="hc-intro"><summary>${icon('book')} ${h(title)} ${icon('chevron-down',16)}</summary>
          ${intro.map((b,i)=>block(b,i,false)).join('')}</details>
      </div></div>`;
  }

  function block(b,i,faq) {
    const attrs = `id="hc-${i}" tabindex="-1"`;
    if (b.heading) {
      const [name,subtitle] = b.heading.split(' ｜ ');
      return `<h2 ${attrs} class="hc-section">${h(name)}<small>${h(subtitle)}</small></h2>`;
    }
    if (faq && b.label !== 'Locate the problem.') {
      return `<details ${attrs} class="hc-faq"><summary>${h(b.label)}${icon('chevron-down',16)}</summary><p>${h(b.text)}</p></details>`;
    }
    const note = /Eastern time/.test(b.text) ?
      `<aside class="hc-time">The guide assumes Eastern time. Schedule in your own display time zone under <a href="${h(href('/brand/settings/account'))}">Settings → Account → Display time zone</a>. For analytics, check the dates shown in the report.</aside>` : '';
    const tone = /^(Preview limits|Wrong audience|Unexpected count|No individual activation|Discrepancies)/.test(b.label) ? 'warning'
      : /^(Expected result|What to confirm|Verify with|Verify benefits|Check Banners)/.test(b.label) ? 'success'
      : /^(Before |When |Optional setup|Work in parallel|Which cards|Check who manages|From the checklist)/.test(b.label) ? 'info' : '';
    return `<section ${attrs} class="hc-block ${tone?'hc-'+tone:''}">
      ${tone?icon(tone==='success'?'check':tone,17):''}<div><h3>${h(b.label)}</h3>${note}<p>${h(b.text)}</p></div></section>`;
  }

  function destination(a) {
    if (!a.destination) return '';
    if (!H.canOpenMenu(a.destination)) {
      if (!H.allowed('/brand/'+a.destination)) return '<span>Ask a brand administrator for access.</span>';
      if (H.tokiBound() === undefined) return '';
      return a.id === 'membership' ? '<span>Membership requires a connected Toki account.</span>' :
        `<a class="btn" href="${h(href('/brand/resources/membership'))}">Open Membership ${icon('arrow-up-right',15)}</a>`;
    }
    const label = a.id === 'reconciliation' ? 'Orders' : a.id === 'featured-products' ? H.moreProductsTitle() : a.menu.split(' → ').pop();
    return `<a class="btn primary" href="${h(href('/brand/'+a.destination))}">Open ${h(label)} ${icon('arrow-up-right',15)}</a>`;
  }
  window.addEventListener('hub-rewards-navigation', () => {
    const el = document.getElementById('hc-destination');
    if (el) el.innerHTML = destination(H.helpGuide.articles.find(a=>a.id===el.dataset.article));
  });

  function reader(a) {
    const { topics, articles } = H.helpGuide;
    const index = articles.indexOf(a);
    const hasSections = a.blocks.some(b=>b.heading);
    const pager = (other,prev) => other ?
      `<a href="${link(other.id)}"><small>${prev ? icon('arrow-left',14)+' Previous' : 'Next '+icon('arrow-right',14)}</small>${h(other.title)}</a>` : '<span></span>';
    return `<header class="hc-tools">
        <div><a href="${link()}">Help Center</a>${icon('chevron-right',14)}${h(topics[a.topic].label)}</div>
        ${searchBox(true)}</header>
      <div id="hc-browse" class="hc-layout">
        <nav class="hc-tree" aria-label="Browse topics"><h2>Browse topics</h2>
          ${topics.map((t,i)=>`<details ${a.topic===i?'open':''}>
            <summary>${h(t.label)}${icon('chevron-down',14)}</summary>${articleLinks(i,a)}</details>`).join('')}
        </nav>
        <article>
          <div class="hc-path">${h(a.menu)}</div>
          <h1>${h(a.title)}</h1>
          <div class="hc-actions"><span id="hc-destination" data-article="${a.id}">${destination(a)}</span>
            <button class="btn ghost" data-do="hc-copy">${icon('copy',15)}Copy link</button></div>
          ${a.blocks.map((b,i)=>block(b,i,a.topic===8)).join('')}
          <div class="hc-pager">${pager(articles[index-1],true)}${pager(articles[index+1],false)}</div>
        </article>
        <nav class="hc-toc" aria-label="On this page"><h2>On this page</h2>
          ${a.blocks.map((b,i) => hasSections && !b.heading && i>0 ? '' :
            `<a data-index="${i}" href="${link(a.id,i+1)}">${h((b.heading||b.label).split(' ｜ ')[0].replace(/\.$/,''))}</a>`).join('')}
        </nav>
      </div>`;
  }
  H.action('hc-copy', async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      H.toast('Link copied');
    } catch {
      H.toast('Copy the link from your browser’s address bar.');
    }
  });

  // Keep queries in the current history entry, out of share links and network requests.
  function results(query) {
    const { articles, topics, intro, title } = H.helpGuide;
    const hits = [];
    const words = query.toLowerCase().split(/\s+/);
    const matches = value => words.every(w=>value.toLowerCase().includes(w));
    for (const a of [...articles,{id:'',title,menu:'Help Center',blocks:intro}]) {
      const context = a.menu+' '+a.title;
      const topic = topics[a.topic];
      const text = b => b.heading || b.label+' '+b.text;
      const best = a.blocks.findIndex(b=>matches(b.heading||b.label));
      const i = best>=0 ? best : a.blocks.findIndex(b=>matches(text(b)));
      const score = matches(context) ? 3 : best>=0 ? 2 : i>=0 ? 1 : 0;
      if (!score && !matches([context,topic?.title,topic?.label].join(' '))) continue;
      const entry = a.blocks[Math.max(0,i)];
      const body = entry.text || entry.heading;
      const start = Math.max(0,body.toLowerCase().indexOf(words[0])-44);
      const from = start ? body.lastIndexOf(' ',start)+1 : 0;
      const snippet = (entry.label ? entry.label+' ' : '') + (from?'… ':'') + body.slice(from,from+178) + (body.length>from+178?'…':'');
      hits.push({score, html:`<a class="hc-result" href="${link(a.id,i>=0?i+1:a.id?'':1)}">
        <small>${h(a.menu)}</small><strong>${h(a.title)}</strong><span>${h(snippet)}</span></a>`});
    }
    return hits.length ? `<h2>${hits.length} ${hits.length===1?'result':'results'} for “${h(query)}”</h2>`+
      hits.sort((a,b)=>b.score-a.score).map(r=>r.html).join('') :
      '<h2>No results found</h2><p>Try a menu name like Banner, Batches or Points.</p>';
  }
  function filter(value) {
    const query = value.trim();
    document.getElementById('hc-browse').hidden = !!query;
    const list = document.getElementById('hc-results');
    list.hidden = !query;
    list.innerHTML = query ? results(query) : '';
  }
  H.action('hc-search', el => {
    history.replaceState({...history.state,pageState:{helpSearch:el.value}},'');
    filter(el.value);
  });

  H.page(base, path => {
    if (!H.helpGuide) {
      loadGuide();
      return '<div id="hc-loading" role="status">Loading Help Center…</div>';
    }
    const article = H.helpGuide.articles.find(a=>base+'/'+a.id===path);
    const content = article ? reader(article) : path===base ? home() :
      H.empty('Article unavailable','Browse the current guide.',H.link('Help Center',base));
    return `<div class="hc">${content}<div id="hc-results" aria-live="polite" hidden></div></div>`;
  });

  let cleanup;
  H.afterRender(({query}) => {
    cleanup?.();
    const input = document.querySelector('.hc-search input');
    if (!input) return;
    if (history.state?.pageState?.helpSearch) {
      input.value = history.state.pageState.helpSearch;
      filter(input.value);
    }
    const toc = [...document.querySelectorAll('.hc-toc a')];
    const target = document.getElementById('hc-'+(Number(query.get('section'))-1));
    const selected = toc.find(a=>a.dataset.index===target?.id.slice(3));
    const controller = new AbortController();
    const {signal} = controller;
    cleanup = () => controller.abort();
    function update() {
      // Short articles cannot always scroll the requested section to the top.
      const bottom = window.scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
      const active = bottom && selected && target.getBoundingClientRect().top >= 0 ? selected : toc.filter(a=>document.getElementById('hc-'+a.dataset.index).getBoundingClientRect().top<=85).pop() || toc[0];
      for (const a of toc) {
        if (a===active) a.setAttribute('aria-current','location');
        else a.removeAttribute('aria-current');
      }
    }
    if (toc.length) window.addEventListener('scroll',update,{passive:true,signal});
    requestAnimationFrame(()=>{
      if (signal.aborted) return;
      if (target && !input.value) {
        const details = target.closest('details');
        if (details) details.open = true;
        target.classList.add('hc-target');
        target.scrollIntoView({block:'start'});
        target.focus({preventScroll:true});
      }
      update();
    });
  });
})();
