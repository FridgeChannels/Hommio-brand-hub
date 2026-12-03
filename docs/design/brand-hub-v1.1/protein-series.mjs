import { readProteinSeries } from '../../../src/api/protein-series.ts';

const sections = new Map([
  ['products', '商品'], ['orders', '磁卡订单'], ['boxes', '箱子与 SN'],
  ['campaigns', '活动'], ['coupons', '优惠券'], ['surveys', '问卷'],
]);
const path = '/brand/protein-bars';
const escape = value => String(value ?? '—').replace(/[&<>"']/g, char => (
  { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]
));
const date = value => value ? escape(value.slice(0, 10)) : '—';
const href = (section, channel) => path + '?section=' + section + '&amp;channel=' + channel;
const status = value => escape(({ draft:'草稿', published:'已发布', active:'有效' })[value] ?? value);
function table(columns, rows) {
  return '<div class="table-scroll" role="region" tabindex="0" aria-label="业务清单"><table class="data-table"><thead><tr>' + columns.map(c => '<th scope="col">' + c + '</th>').join('') +
    '</tr></thead><tbody>' + rows.map(cells => '<tr>' + cells.map(c => '<td>' + c + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>';
}
function content(section, rows) {
  if (!rows.length) return '<p class="empty">当前渠道没有此系列的记录。</p>';
  switch (section) {
    case 'products': return table(['商品名称','商品编号','品牌','单价（美元）'],
      rows.map(r => [escape(r.title),escape(r.external_id),escape(r.brand),escape(r.price)]));
    case 'orders': return table(['订单号','明细','购买数量','总金额'],
      rows.map(r => [escape(r.order_no),r.order_item.map(i => escape(i.item_name)).join('<br>'),escape(r.quantity),escape(r.currency)+' '+escape(r.total_amount)]));
    case 'boxes': {
      const boxes = rows.flatMap(order => order.hommio_box.map(box => ({...box, order:order.order_no}))).sort((a,b) => a.box_code.localeCompare(b.box_code));
      if (!boxes.length) return '<p class="empty">当前订单尚未装箱。</p>';
      return table(['箱号','所属订单','箱规','卡片'],boxes.map(b => [escape(b.box_code),escape(b.order),escape(b.capacity),
        '<details><summary>'+b.hommio_card.length+' 张 · 查看 SN</summary><ul>'+b.hommio_card.map(c => c.sn).sort().map(sn => '<li>'+escape(sn)+'</li>').join('')+'</ul></details>']));
    }
    case 'campaigns': return table(['活动名称','状态','开始日期','结束日期'],
      rows.map(r => [escape(r.name),status(r.status),date(r.starts_at),date(r.ends_at)]));
    case 'coupons': return table(['券名','编号','状态','有效期'],
      rows.map(r => [escape(r.title),escape(r.external_id),status(r.status),date(r.starts_at)+' – '+date(r.ends_at)]));
    case 'surveys': return rows.map(r => '<article><h3>'+escape(r.title)+'</h3><ol>'+r.hommio_survey_question.sort((a,b) => a.position-b.position)
      .map(q => '<li><strong>'+escape(q.prompt)+'</strong><p>'+q.options.map(escape).join(' / ')+'</p></li>').join('')+'</ol></article>').join('');
  }
}

export async function serveProteinSeries(req, res, url) {
  const section = url.searchParams.get('section') || 'products';
  const channel = url.searchParams.get('channel') || 'dtc';
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('Vary','Cookie');
  if (!sections.has(section) || !['dtc','amazon'].includes(channel)) {
    res.writeHead(400,{'Content-Type':'text/plain; charset=utf-8'}).end('未知的数据分类或渠道。');
    return;
  }
  try {
    const view = await readProteinSeries(req, res, section, channel);
    if (!view) {
      res.writeHead(302,{Location:'/login?redirectedFrom='+encodeURIComponent(url.pathname+url.search)}).end();
      return;
    }
    const navLink = (style,s,c,label,active) => '<a class="'+style+'" href="'+href(s,c)+'"'+(active?' aria-current="page"':'')+'>'+label+'</a>';
    const sectionsNav = [...sections].map(([s,label]) => navLink(s===section?'tab active':'tab',s,channel,label,s===section)).join('');
    const channelsNav = ['dtc','amazon'].map(c => navLink('btn secondary',section,c,c==='dtc'?'DTC':'Amazon',c===channel)).join('');
    const heading = sections.get(section);
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${heading} · 蛋白棒系列 · Hommio Brand Hub</title><link rel="stylesheet" href="/tokens.css"><link rel="stylesheet" href="/hub.css"><link rel="stylesheet" href="/protein-series.css"></head>
<body><header class="series-header"><a href="/brand/analytics"><img src="/hommio.png" alt="Hommio Brand Hub"></a><span>${escape(view.account)}</span></header>
<main class="series-main"><div class="heading-row"><h1>蛋白棒系列</h1><nav class="heading-actions" aria-label="销售渠道">${channelsNav}</nav></div>
<nav class="tabs" aria-label="业务分类">${sectionsNav}</nav><section class="panel panel-body" aria-label="${heading}"><h2>${heading}</h2>${content(section,view.records)}</section></main></body></html>`);
  } catch (err) {
    console.error('[protein series]', err?.code ?? err?.name, err?.message);
    res.writeHead(503,{'Content-Type':'text/html; charset=utf-8'}).end('<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/tokens.css"><link rel="stylesheet" href="/hub.css"><main><section class="empty panel"><h1>暂时无法读取数据库</h1><a class="btn secondary" href="'+href(section,channel)+'">重新读取</a></section></main>');
  }
}
