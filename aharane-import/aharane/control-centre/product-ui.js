(function () {
  'use strict';
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let report, loading = false, error = '', sequence = 0;
  const state = { period: 'last30', month: new Date().toISOString().slice(0, 7), account: 'all', view: 'messages' };
  const views = { messages: [['owner', 'Owner', 'chart-owner'], ['bot', 'Bot', 'chart-bot']], commands: [['commands', 'Invocations', 'chart-owner'], ['succeeded', 'Succeeded', 'chart-bot'], ['failed', 'Failed', 'chart-failed']], personal: [['personal', 'Owner personal', 'chart-owner']] };
  function body() {
    if (loading && !report) return '<div class="chart-skeleton" aria-label="Loading activity"></div>';
    if (error) return '<div class="chart-empty"><b>Activity unavailable</b><p>' + escape(error) + '</p><button class="btn sm" id="activity-retry">Retry</button></div>';
    if (!report) return '';
    const fields = views[state.view], days = report.days, total = fields.map(([key, label, cls]) => '<span class="chart-stat ' + cls + '"><b>' + report.totals[key].toLocaleString() + '</b>' + label + '</span>').join('');
    const max = Math.max(1, ...days.flatMap(day => fields.map(([key]) => day[key]))), width = 640, height = 160;
    const lines = fields.map(([key, label, cls]) => '<polyline class="' + cls + '" points="' + days.map((day, i) => (16 + i * (width - 32) / Math.max(1, days.length - 1)).toFixed(1) + ',' + (height - 20 - day[key] / max * (height - 40)).toFixed(1)).join(' ') + '" fill="none" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>').join('');
    return '<div class="chart-stats">' + total + '</div>' + (fields.some(([key]) => days.some(day => day[key] > 0)) ? '<svg class="activity-plot" viewBox="0 0 640 160" role="img" aria-label="Daily activity. Exact counts are in the table below."><path d="M16 20H624M16 80H624M16 140H624" class="chart-grid"/>' + lines + '</svg><div class="chart-axis"><span>' + escape(days[0].date) + '</span><span>Daily · UTC</span><span>' + escape(days.at(-1).date) + '</span></div>' : '<div class="chart-empty"><b>No activity in this view</b><p>Try a different account, period or activity type.</p></div>') + '<p class="chart-note">' + (report.availableSince ? 'Available records from ' + escape(report.availableSince.slice(0, 10)) + '. ' : '') + '' + (report.totals.unknownOutbound ? report.totals.unknownOutbound + ' outbound messages have no verified author. ' : '') + (state.view === 'commands' ? 'Outcomes are tracked from this update onwards.' : 'Owner and bot authorship is recorded for messages sent through Aharane.') + '</p><details class="chart-details"><summary>Daily counts and reporting notes</summary><p class="chart-note">' + escape(report.provenanceNote) + '</p><div class="table-scroll"><table><caption>Activity by day, UTC</caption><thead><tr><th scope="col">Date</th>' + fields.map(([, label]) => '<th scope="col">' + label + '</th>').join('') + '</tr></thead><tbody>' + days.map(day => '<tr><th scope="row">' + day.date + '</th>' + fields.map(([key]) => '<td>' + day[key] + '</td>').join('') + '</tr>').join('') + '</tbody></table></div></details>';
  }
  function markup() {
    return '<section class="activity-card card" aria-labelledby="activity-title"><div class="section-heading"><div><h2 id="activity-title">Message activity</h2></div></div><div class="report-controls"><label>Period<select id="activity-period"><option value="last30" ' + (state.period === 'last30' ? 'selected' : '') + '>Last 30 days</option><option value="month" ' + (state.period === 'month' ? 'selected' : '') + '>Calendar month</option></select></label>' + (state.period === 'month' ? '<label>Month<input id="activity-month" type="month" max="' + new Date().toISOString().slice(0, 7) + '" value="' + state.month + '"></label>' : '') + '<label>Account<select id="activity-account">' + [['all', 'Both accounts'], ['private', 'Private'], ['public', 'Public']].map(([value, label]) => '<option value="' + value + '" ' + (state.account === value ? 'selected' : '') + '>' + label + '</option>').join('') + '</select></label></div><div class="seg activity-tabs" aria-label="Activity type">' + [['messages', 'Messages'], ['commands', 'Commands'], ['personal', 'Personal']].map(([key, label]) => '<button class="' + (state.view === key ? 'on' : '') + '" data-activity-view="' + key + '" aria-pressed="' + (state.view === key) + '">' + label + '</button>').join('') + '</div><div id="activity-body" aria-busy="' + loading + '">' + body() + '</div></section>';
  }
  function bind() {
    for (const key of ['period', 'month', 'account']) {
      const input = document.getElementById('activity-' + key);
      if (input) input.onchange = () => { state[key] = input.value; report = null; refresh(); paint(); };
    }
    document.querySelectorAll('[data-activity-view]').forEach(button => button.onclick = () => { state.view = button.dataset.activityView; paint(); });
    const retry = document.getElementById('activity-retry'); if (retry) retry.onclick = refresh;
  }
  function paint() { const old = document.querySelector('.activity-card'); if (old) { old.outerHTML = markup(); bind(); } }
  async function refresh() {
    const current = ++sequence; loading = true; error = ''; paint();
    try {
      const response = await fetch('/aharane/api/analytics/messages?' + new URLSearchParams({ period: state.period, month: state.month, account: state.account }), { credentials: 'same-origin', cache: 'no-store' });
      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) throw new Error('Can\u2019t reach the server right now (' + response.status + ').');
      const result = await response.json(); if (!response.ok) throw new Error(result.error || 'Please try again.');
      if (current === sequence) report = result;
    } catch (failure) { if (current === sequence) error = failure.message; }
    finally { if (current === sequence) { loading = false; paint(); } }
  }
  window.AharaneActivity = { markup, bind() { bind(); if (!report && !loading && !error) refresh(); }, refresh };
  // Focus containment and restoration cover dynamically populated sheets too.
  let restoreFocus;
  document.addEventListener('keydown', event => {
    const dialog = document.querySelector('#scrim.open #sheet') || document.querySelector('#mv.open') || document.querySelector('.wb-modal-scrim [role="dialog"]');
    if (!dialog) return;
    if (event.key === 'Escape') { event.preventDefault(); if (dialog.id === 'sheet') closeSheet(); else if(dialog.id==='mv')closeMv();else dialog.querySelector('[data-wb-modal-close],[data-wb-cancel-config]')?.click(); return; }
    if (event.key !== 'Tab') return;
    const controls = [...dialog.querySelectorAll('button:not([disabled]),input,textarea,select,a[href],summary,[tabindex="0"]')].filter(node => node.getClientRects().length);
    if (!controls.length) { event.preventDefault(); dialog.focus(); return; }
    const first = controls[0], last = controls.at(-1);
    if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
  });
  new MutationObserver(() => {
    const modal = document.getElementById('scrim'), open = modal.classList.contains('open');
    if (open && !modal.dataset.focusManaged) {
      restoreFocus = document.activeElement; modal.dataset.focusManaged = '1';
      const sheet = document.getElementById('sheet'); sheet.tabIndex = -1;
      const title = sheet.querySelector('h3,h2,h1'); if (title) { title.id ||= 'sheet-title'; sheet.setAttribute('aria-labelledby', title.id); }
      (sheet.querySelector('input,button,select,textarea') || sheet).focus({ preventScroll: true });
    } else if (!open && modal.dataset.focusManaged) { delete modal.dataset.focusManaged; if (restoreFocus?.isConnected) restoreFocus.focus({ preventScroll: true }); }
  }).observe(document.getElementById('scrim'), { attributes: true, attributeFilter: ['class'] });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/aharane/studio/sw.js',{scope:'/aharane/studio/'}).then(registration=>{
    const offer=()=>{if(!registration.waiting||document.getElementById('app-update-ready'))return;const banner=document.createElement('div');banner.id='app-update-ready';banner.className='update-ready';banner.setAttribute('role','status');banner.innerHTML='<span>App update ready</span><button class="btn sm p">Reload to update</button>';banner.querySelector('button').onclick=()=>{if(document.querySelector('#ed,#app-source-editor')&&!confirm('Reload to update? Save any edits first.'))return;navigator.serviceWorker.addEventListener('controllerchange',()=>location.reload(),{once:true});registration.waiting.postMessage({type:'ACTIVATE_UPDATE'})};document.getElementById('view').before(banner)};
    offer();registration.addEventListener('updatefound',()=>registration.installing?.addEventListener('statechange',offer));
  }).catch(()=>{});
  if (window.visualViewport) {
    const resize = () => { document.documentElement.style.setProperty('--viewport-height', visualViewport.height + 'px'); };
    visualViewport.addEventListener('resize', resize); resize();
  }
})();
