(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  let token = '', account = 'private', owners = {}, timer, busy = false, version = 0;
  const message = (text, error = false) => { $('message').textContent = text; $('message').className = 'pair-message' + (error ? ' error' : ''); };
  async function api(path, options = {}) {
    const response = await fetch('/aharane/api/' + path, { credentials: 'same-origin', cache: 'no-store', ...options, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...options.headers } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.ok === false) throw new Error(data.error || 'Request failed (' + response.status + ').');
    return data;
  }
  async function refresh() {
    const selected = account, current = version;
    const status = await api('status'); if (selected !== account || current !== version) return;
    const state = status.accounts?.[account] || {};
    $('account-name').textContent = account === 'private' ? 'Private WhatsApp' : 'Public WhatsApp';
    $('account-state').textContent = state.connected ? 'Connected' : state.state || 'Not paired';
    $('configured-number').textContent = (account === 'private' ? owners.privateOwnerNumber || owners.ownerNumber : owners.publicBotNumber) ? 'Uses the number saved in account configuration.' : 'Save this account’s phone number in Control Centre → Configuration before requesting a code. QR pairing is also available.';
    $('panel').hidden = false; $('login').hidden = true;
    if (state.connected) { $('code').textContent = ''; $('qr').replaceChildren(); $('cancel').hidden = true; message('This account is connected. You can open the Control Centre.'); }
  }
  async function enter() {
    owners = (await api('owners')).owners || {}; await refresh();
    clearInterval(timer); timer = setInterval(() => { if (!document.hidden) void poll(); }, 2000);
  }
  async function poll() {
    const selected = account, current = version;
    try {
      const qr = await api('accounts/' + selected + '/qr'); if (selected !== account || current !== version) return;
      if (qr.qr) { const code = qrcode(0, 'M'); code.addData(qr.qr); code.make(); $('qr').innerHTML = code.createSvgTag({ cellSize: 5, margin: 2, scalable: true }); }
      if (qr.pairingError) message(qr.pairingError, true);
      if (qr.pairingSucceeded || qr.state === 'connected') await refresh();
    } catch (error) { message(error.message, true); }
  }
  async function action(path) {
    if (busy) return; busy = true; const selected = account, current = version;
    $('pair').disabled = $('qr-start').disabled = true; message('Preparing a secure WhatsApp link…');
    try {
      const data = await api('accounts/' + selected + '/' + path, { method: 'POST', body: '{}' });
      if (selected !== account || current !== version) return;
      if (path === 'pair-code') $('code').textContent = data.pairingCode || data.code || '';
      if(path === 'cancel-pairing') { $('cancel').hidden = true; $('code').textContent=''; $('qr').replaceChildren(); message('Pairing cancelled.'); return; }
      $('cancel').hidden = false; message(path === 'qr' ? 'Waiting for QR code. Keep this page open.' : 'Enter the code in WhatsApp.'); await poll();
    } catch (error) { message(error.message, true); }
    finally { busy = false; $('pair').disabled = $('qr-start').disabled = false; }
  }
  $('login-form').onsubmit = async event => { event.preventDefault(); $('connect').disabled = true; try { await api('auth/login', { method: 'POST', body: JSON.stringify({ password: $('password').value }) }); $('password').value = ''; await enter(); } catch (error) { message(error.message, true); } finally { $('connect').disabled = false; } };
  $('token-connect').onclick = async () => { token = $('token').value; $('token').value = ''; try { await enter(); } catch (error) { token = ''; message(error.message, true); } };
  document.querySelectorAll('[data-account]').forEach(button => button.onclick = () => { if (busy) return; account = button.dataset.account; version++; $('code').textContent = ''; $('qr').replaceChildren(); $('cancel').hidden = true; document.querySelectorAll('[data-account]').forEach(item => { const active = item === button; item.classList.toggle('on', active); item.setAttribute('aria-pressed', active); }); void refresh().catch(error => message(error.message, true)); });
  $('pair').onclick = () => action('pair-code'); $('qr-start').onclick = () => action('qr');
  $('cancel').onclick = () => action('cancel-pairing');
  $('logout').onclick = async () => { clearInterval(timer); version++; token = ''; await api('auth/logout', { method: 'POST', body: '{}' }).catch(() => {}); $('panel').hidden = true; $('login').hidden = false; $('code').textContent = ''; $('qr').replaceChildren(); message('Signed out.'); };
  void enter().catch(() => {});
})();
