(() => {
  'use strict';
  const H = window.Hub;
  const {h} = H;
  const calendar = new Intl.DateTimeFormat('en-US', {
    month:'short', day:'numeric', year:'numeric', timeZone:window.WorkspaceTime.zone
  });
  const clock = new Intl.DateTimeFormat('en-US', {
    month:'short', day:'numeric', year:'numeric', hour:'numeric', minute:'2-digit',
    timeZone:window.WorkspaceTime.zone, timeZoneName:'short'
  });

  // Historical sample amounts are captured in cents, independent of current catalog prices.
  const records = {
    'ORD-1048': {
      updated:'2026-12-01', guidanceShownIn:'delivery', guidance:'Delivered to the roastery receiving desk.',
      completed:['2026-11-24', '2026-11-24', '2026-11-28', '2026-11-29', '2026-12-01'],
      charges:{
        packageName:'Roastery launch run', currency:'USD',
        lines:[
          {kind:'magnet', name:'Daily ritual magnet', count:2400, unit:240, amount:576000},
          {kind:'accessory', name:'Counter display stand', count:1, unit:0, amount:0},
          {kind:'adjustment', name:'Delivery credit', amount:-4800}
        ],
        subtotal:576000, discount:-4800, shipping:4800, tax:0, total:576000,
        payment:{status:'Paid', method:'Apple Pay · Visa •••• 4242', at:'2026-11-24T19:12:00Z',
          paid:576000, invoice:'INV-1048'}
      },
      shipment:{carrier:'UPS', number:'DEMO-1048', url:'https://www.ups.com/track',
        status:'Delivered', contact:'Roastery receiving desk', shippedAt:'2026-11-29',
        estimatedStart:'2026-11-30', estimatedEnd:'2026-12-01', deliveredAt:'2026-12-01T17:40:00Z'}
    },
    'ORD-1047': {
      updated:'2026-12-01', guidanceShownIn:'delivery', guidance:'The carrier has collected this order.',
      completed:['2026-11-19', null, '2026-11-29'], current:3,
      shipment:{status:'In transit', shippedAt:'2026-11-29', estimatedEnd:'2026-12-04'}
    },
    'ORD-1046': {
      updated:'2026-12-02', guidanceShownIn:'action', guidance:'Production is waiting for the artwork review.',
      completed:['2026-11-15', null], current:2,
      action:{title:'Review the magnet artwork', description:'Confirm the front and back artwork with your Hommio contact.',
        due:'2026-12-04'}
    }
  };

  function time(value) {
    if (!value) return '';
    const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value)?value+'T12:00:00Z':value);
    if (!Number.isFinite(date.getTime())) return '';
    const formatter = String(value).includes('T') ? clock : calendar;
    return '<time datetime="' + h(value) + '">' + h(formatter.format(date)) + '</time>';
  }
  function facts(rows) {
    const visible = rows.filter(([,value]) => value);
    return visible.length ? '<dl class="order-record-facts">' + visible.map(([label,value]) =>
      '<div><dt>' + h(label) + '</dt><dd>' + value + '</dd></div>').join('') + '</dl>' : '';
  }
  const note = value => '<p class="order-record-muted">' + h(value) + '</p>';

  function isAdjustment(line) {
    return line.kind === 'adjustment' ||
      (!line.kind && line.count == null && line.unit == null && line.amount < 0);
  }

  function invoicePdfHref(invoice, orderId, charges, payment, money) {
    const rows = [
      ['Invoice', invoice], ['Order', orderId], ['Currency', charges.currency],
      ...(charges.lines || []).map(line => [line.name, money(line.amount)]),
      ['Shipping', money(charges.shipping)], ['Tax', money(charges.tax)],
      ['Total', money(charges.total)], ['Payment status', payment.status],
      ['Amount paid', Number.isFinite(payment.paid) ? money(payment.paid) : ''],
      ['Paid on', payment.at || '']
    ].filter(([, value]) => value);
    const escape = value => String(value).normalize('NFKD').replace(/[^\x20-\x7e]/g, '?').replace(/[\\()]/g, '\\$&').slice(0, 92);
    const commands = rows.map(([label, value], index) =>
      'BT /F1 '+(index===0?'18':'11')+' Tf 48 '+(742-index*28)+' Td ('+escape(label+': '+value)+') Tj ET'
    ).join('\n');
    const objects = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      '<< /Length '+commands.length+' >>\nstream\n'+commands+'\nendstream'
    ];
    let pdf='%PDF-1.4\n';
    const offsets=[0];
    objects.forEach((object,index)=>{ offsets.push(pdf.length); pdf+=(index+1)+' 0 obj\n'+object+'\nendobj\n'; });
    const xref=pdf.length;
    pdf+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n';
    for(const offset of offsets.slice(1)) pdf+=String(offset).padStart(10,'0')+' 00000 n \n';
    pdf+='trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF';
    return 'data:application/pdf;base64,'+btoa(pdf);
  }

  function finance(record, orderId) {
    const charges = record.charges;
    if (!charges) return note('Final charges unavailable.') + note('Payment details unavailable.');
    const currency = /^[A-Z]{3}$/i.test(charges.currency || '')
      ? new Intl.NumberFormat('en-US', {style:'currency', currency:charges.currency}) : null;
    const money = cents => currency && Number.isFinite(cents) ? currency.format(cents / 100).replace('-', '−') : 'Not recorded';
    const lines = charges.lines || [];
    const adjustments = lines.filter(isAdjustment);
    const credits = adjustments.map(line => [line.name, money(line.amount)]);
    const totalDiscount = Number.isFinite(charges.discount) ? -Math.abs(charges.discount) : null;
    const summedCredits = adjustments.reduce((sum, line) => sum + line.amount, 0);
    if (totalDiscount != null && totalDiscount !== summedCredits) {
      credits.push([credits.length ? 'Total discount' : 'Discount', money(totalDiscount)]);
    }

    const items = lines.filter(line => !isAdjustment(line));
    const redundantSubtotal = currency && Number.isFinite(charges.subtotal) && charges.subtotal === charges.total &&
      items.length > 0 && items.every(line => Number.isFinite(line.amount)) &&
      items.filter(line => line.amount !== 0).length <= 1 &&
      items.reduce((sum, line) => sum + line.amount, 0) === charges.subtotal;

    const payment = charges.payment || {};
    const status = String(payment.status || '').toLowerCase().replaceAll('_', ' ');
    const hasPayment = payment.status || payment.method || payment.at || payment.invoice;
    const hasPaidAmount = ['paid', 'partially paid', 'partial'].includes(status) && Number.isFinite(payment.paid);
    const hasTotal = Number.isFinite(charges.total);
    const paidInFull = status === 'paid' && hasPaidAmount && hasTotal && currency && payment.paid === charges.total;
    const balanceDue = hasPaidAmount && hasTotal && payment.paid < charges.total;
    const totals = facts([['Subtotal', !redundantSubtotal && money(charges.subtotal)], ...credits,
      ['Shipping', money(charges.shipping)], ['Tax', money(charges.tax)],
      [paidInFull ? 'Total · Paid in full' : 'Total', money(charges.total)],
      ['Amount paid', hasPaidAmount && !paidInFull && money(payment.paid)],
      ['Balance due', balanceDue && money(charges.total - payment.paid)]]);
    const invoice = payment.invoice && currency
      ? '<a href="'+invoicePdfHref(payment.invoice, orderId, charges, payment, money)+'" target="_blank" rel="noopener noreferrer" aria-label="Open invoice PDF">'+h(payment.invoice)+'</a> <a href="'+invoicePdfHref(payment.invoice, orderId, charges, payment, money)+'" download="'+h(payment.invoice)+'.pdf">Download PDF</a>'
      : h(payment.invoice);
    const receipt = hasPayment ? facts([
      ['Payment status', !paidInFull && H.badge(payment.status || 'Unknown')], ['Method', h(payment.method || 'Payment method unavailable')],
      ['Paid on', time(payment.at)], ['Invoice', invoice]
    ]) : note('Payment details unavailable.');
    return (currency ? '' : note('Currency not recorded.')) + totals + receipt;
  }

  const deliveredStates = new Set(['delivered', 'completed', 'distribution planning', 'distributing']);
  function timeline(order, record, stage, stageLabels) {
    const status = String(order.status || '').toLowerCase().replaceAll('_', ' ');
    const cancelled = status === 'cancelled';
    const onHold = status === 'on hold';
    const closed = deliveredStates.has(status);
    const events = [];
    function add(label, value, current = false) {
      const at = typeof value === 'string' ? time(value) : '';
      if (at || value === true || current) events.push({label, at, current});
    }
    const completed = record.completed || [];
    const payment = record.charges?.payment;
    const paidAt = Date.parse(payment?.at || '');
    const confirmation = completed[1];
    const sameConfirmation = typeof confirmation === 'string' && Number.isFinite(paidAt) &&
      (Date.parse(confirmation) === paidAt || confirmation === window.WorkspaceTime.day(paidAt));
    if (!sameConfirmation) add('Payment confirmed', confirmation, !cancelled && !closed && record.current === 1);
    const productionStage = stage && !['Shipped', 'Delivered', 'Completed'].includes(stage);
    const steps = (record.productionEvents || []).filter(event => stageLabels.includes(event.stage));
    for (const event of steps) {
      add(event.stage, event.at, !cancelled && !closed && event.stage === stage);
    }
    const headlineStage = status === 'processing' || status === String(stage || '').toLowerCase();
    if (productionStage && !headlineStage && !cancelled && !closed && !events.some(event => event.label === stage)) {
      add(stage, null, true);
    } else if (!steps.length && completed[2]) {
      add('Design & production', completed[2]);
    }
    add('Shipped', record.shipment?.shippedAt || completed[3], !cancelled && !closed && stage === 'Shipped');
    // The header owns a recorded delivery timestamp. A milestone-only date stays here.
    if (!record.shipment?.deliveredAt) add('Delivered', completed[4]);
    if (closed && stage === 'Completed' && status !== 'completed') add(stage, true);

    const reason = cancelled ? order.cancelReason : onHold ? order.holdReason : '';
    const history = events.length ? '<ol class="order-record-progress" data-fulfillment-steps>' + events.map(event =>
      '<li' + (event.current ? ' aria-current="step"' : '') + '><span' +
      (event.current ? ' data-fulfillment-stage' : '') + '>' + h(event.label) + '</span><span>' +
      (event.at || (event.current ? 'Current' : 'Complete')) + '</span></li>').join('') + '</ol>' : note('No timeline events recorded.');
    const shipment = record.shipment || {};
    const estimates = [shipment.estimatedStart, shipment.estimatedEnd || order.delivery].filter(Boolean);
    const originalWindow = closed ? [...new Set(estimates)].map(time).join(' – ') : '';
    const shipmentState = String(shipment.status || '').toLowerCase().replaceAll('_', ' ');
    const sameStatus = shipmentState === status || shipmentState === String(stage || '').toLowerCase() ||
      (closed && shipmentState === 'delivered');
    const metadata = facts([['Shipment status', !sameStatus && shipment.status && H.badge(shipment.status)],
      ['Original delivery estimate', originalWindow], ['Last updated', time(record.updated)]]);
    const guidance = !record.guidanceShownIn && !(closed && record.action) && record.guidance !== reason ? record.guidance : '';
    return (reason ? note(reason) : '') + (guidance ? note(guidance) : '') + history + metadata;
  }

  // Mirror the historical tracking service's exact host and credential checks.
  const trackingHosts = new Set(['ups.com', 'www.ups.com', 'fedex.com', 'www.fedex.com', 'usps.com', 'www.usps.com',
    'dhl.com', 'www.dhl.com', 'mydhl.express.dhl', 'canadapost-postescanada.ca', 'www.canadapost-postescanada.ca']);
  function trackingUrl(value) {
    if (!value) return '';
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password && trackingHosts.has(url.hostname) ? url.href : '';
    } catch { return ''; }
  }
  function disclosure(title, body, {extraClass = '', open = false} = {}) {
    return '<details class="order-record' + (extraClass ? ' ' + extraClass : '') + '"' + (open ? ' open' : '') + '><summary>' + h(title) +
      '</summary><div class="order-record-body">' + body + '</div></details>';
  }

  H.orderIsAdjustment = isAdjustment;
  H.orderSnapshot = id => Object.hasOwn(records, id) ? records[id] : {};
  H.orderTime = time;
  H.orderTrackingUrl = trackingUrl;
  H.orderRecordSections = (order, record = H.orderSnapshot(order.id), currentStage = '', stageLabels = []) => ({
    payment: disclosure('Charges and payment', finance(record, order.id), {extraClass:'order-record-payment'}),
    timeline: disclosure('Order timeline', timeline(order, record, currentStage, stageLabels), {open:true}),
  });
})();
