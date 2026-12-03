(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  let account = 'private', token = '', signedIn = false, generation = 0;
  let owners = {}, busy = false, pollTimer, expiryTimer;
  let mode = '', lastQr = '', pollSerial = 0, pollFailures = 0;
  const labels = { connected:'Connected', connecting:'Connecting', reconnecting:'Reconnecting', pairing:'Linking', 'not-paired':'Not paired', 'needs-pairing':'Needs re-pairing', 'reconnect-exhausted':'Reconnect failed', 'rate-limited':'Rate limited', disconnected:'Disconnected', stopped:'Stopped' };
  function message(text, error = false) {
    const node = byId(signedIn ? 'message' : 'login-message');
    node.textContent = text;
    node.classList.toggle('error', error);
  }
  function clearChallenge() {
    clearTimeout(expiryTimer); lastQr = '';
    byId('code').textContent = '';
    byId('qr').replaceChildren(); byId('qr').hidden = true;
  }
  function clearAttempt() {
    clearChallenge(); mode = ''; byId('cancel').hidden = true;
  }
  function expireAt(time) {
    clearTimeout(expiryTimer);
    if (Number.isFinite(time)) expiryTimer = setTimeout(() => {
      clearAttempt(); message('Pairing expired. Request a new code or QR.', true);
    }, Math.max(0, time - Date.now()));
  }
  async function api(path, options = {}) {
    const response = await fetch('/aharane/api/' + path, { credentials:'same-origin', cache:'no-store',
      signal:AbortSignal.timeout(90000), ...options, headers:{ 'Content-Type':'application/json', ...(token ? { Authorization:'Bearer '+token } : {}) } });
    if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('The installation is unavailable. Check the connection and retry.');
    const data = await response.json();
    if (!response.ok || data.ok === false) {
      const error = new Error(data.error || 'Request failed (' + response.status + ').');
      error.status = response.status;
      error.payload = data;
      throw error;
    }
    return data;
  }
  function setIdentity() {
    byId('account-name').textContent = account === 'private' ? 'Private WhatsApp' : 'Public WhatsApp';
    byId('account-state').textContent = 'Checking…';
    byId('configured-number').textContent = (account === 'private' ? owners.privateOwnerNumber || owners.ownerNumber : owners.publicBotNumber)
      ? 'Pairing codes use the number saved for this account.'
      : 'For a pairing code, first save this account’s number in Configuration. You can also link with a QR.';
    document.querySelectorAll('[data-account]').forEach(button => {
      const selected = button.dataset.account === account;
      button.classList.toggle('on', selected); button.setAttribute('aria-pressed', String(selected));
    });
  }
  function status(data) {
    byId('account-state').textContent = data.connected ? 'Connected' : labels[data.state] || 'Status unavailable';
  }
  function schedulePoll(current, seq) {
    if (!signedIn || document.hidden || busy || current !== generation || seq !== pollSerial) return;
    const delay = pollFailures
      ? Math.min(12000, 2000 * (2 ** Math.min(pollFailures, 3)))
      : 2000;
    pollTimer = setTimeout(poll, delay);
  }
  async function refresh() {
    const current = generation;
    const result = await api('status');
    if (current === generation) status(result.accounts?.[account] || {});
  }
  async function poll() {
    clearTimeout(pollTimer);
    const current = generation, seq = ++pollSerial;
    try {
      if (!signedIn || document.hidden || busy) return;
      const data = await api('accounts/'+account+'/qr');
      if (current !== generation || seq !== pollSerial || busy) return;
      pollFailures = 0;
      status(data);
      if (data.pairingMode && data.pairingInProgress === true) {
        mode = data.pairingMode;
        byId('cancel').hidden = false;
        expireAt(data.pairingExpiresAt);
      }
      if (data.pairingError) { clearAttempt(); message(data.pairingError, true); return; }
      if (data.pairingInProgress !== true && (data.state === 'connected' || data.pairingSucceeded)) {
        clearAttempt(); message('This account is connected.'); return;
      }
      if (mode && data.pairingInProgress === false) { clearAttempt(); message('Pairing ended. Request a new code or QR.', true); return; }
      if (mode) expireAt(data.pairingExpiresAt);
      if (mode === 'code') {
        const recoveredCode = String(data.pairingCode || '');
        if (recoveredCode && byId('code').textContent !== recoveredCode) {
          byId('code').textContent = recoveredCode;
          message('Enter this code in WhatsApp.');
        } else if (!recoveredCode && !byId('code').textContent) {
          message('Preparing your pairing code…');
        }
      }
      if (!mode && data.pairingInProgress !== true && !data.pairingError) byId('cancel').hidden = true;
      if (mode === 'qr') {
        if (!data.qr) {
          if (lastQr) message('Waiting for an updated QR code.');
          lastQr = ''; byId('qr').replaceChildren(); byId('qr').hidden = true;
        } else if (data.qr !== lastQr) {
          const qr = qrcode(0,'M'); qr.addData(data.qr); qr.make();
          byId('qr').innerHTML = qr.createSvgTag({ cellSize:5, margin:4, scalable:true });
          byId('qr').hidden = false; lastQr = data.qr; message('Scan this QR in WhatsApp.');
        }
      }
    } catch (error) {
      if (current === generation && seq === pollSerial) {
        pollFailures = Math.min(pollFailures + 1, 4);
        byId('account-state').textContent = 'Reconnecting…';
        const challenge = mode === 'qr' ? 'QR code' : 'pairing code';
        message(mode
          ? 'Connection to Aharane was interrupted. Keeping your ' + challenge + ' visible while status checks retry.'
          : 'Connection to Aharane was interrupted. Checking again…');
      }
    } finally {
      schedulePoll(current, seq);
    }
  }
  async function enter() {
    const current = generation;
    const result = await api('owners');
    if (current !== generation) return;
    owners = result.owners || {};
    await refresh(); if (current !== generation) return;
    signedIn = true; pollFailures = 0; byId('login-message').textContent = '';
    byId('panel').hidden = false; byId('login').hidden = true;
    setIdentity(); void poll();
  }
  async function action(path) {
    if (busy || !signedIn) return;
    const canceling = path === 'cancel-pairing';
    const current = ++generation;
    clearTimeout(pollTimer);
    if (!canceling) { clearChallenge(); mode = ''; }
    busy = true;
    byId('pair').disabled = byId('qr-start').disabled = byId('cancel').disabled = true;
    message(path === 'cancel-pairing' ? 'Cancelling…' : 'Requesting a WhatsApp link…');
    try {
      const data = await api('accounts/'+account+'/'+path,{ method:'POST', body:'{}' });
      if (current !== generation) return;
      if (path === 'cancel-pairing') { clearAttempt(); message('Pairing cancelled.'); return; }
      mode = path === 'qr' ? 'qr' : 'code'; byId('cancel').hidden = false; expireAt(data.pairingExpiresAt);
      if (mode === 'code') {
        const code = data.pairingCode || data.code;
        if (!code) throw new Error('No code was returned. Request a new code.');
        byId('code').textContent = code; message('Enter this code in WhatsApp.');
      } else message('Waiting for the QR code…');
    } catch (error) {
      if (current === generation) {
        if (canceling) {
          message(error.message, true);
        } else if (!Number.isInteger(error.status) || error.status >= 500 || error.status === 409) {
          message('The pairing response was interrupted. Checking whether the attempt is still active…', true);
        } else {
          clearAttempt(); message(error.message, true);
        }
      }
    } finally {
      busy = false; byId('pair').disabled = byId('qr-start').disabled = byId('cancel').disabled = false;
      if (signedIn && current === generation) { pollFailures = 0; void poll(); }
    }
  }
  byId('login-form').onsubmit = async event => {
    event.preventDefault(); byId('connect').disabled = true;
    try { await api('auth/login',{ method:'POST', body:JSON.stringify({password:byId('password').value}) }); byId('password').value=''; await enter(); }
    catch (error) { message(error.message,true); } finally { byId('connect').disabled=false; }
  };
  byId('token-connect').onclick = async () => {
    token=byId('token').value; byId('token').value=''; byId('token-connect').disabled=true;
    try { await enter(); } catch (error) { token=''; message(error.message,true); } finally { byId('token-connect').disabled=false; }
  };
  document.querySelectorAll('[data-account]').forEach(button=>button.onclick=()=>{
    if(busy || account===button.dataset.account) return;
    generation++; pollFailures = 0; account=button.dataset.account; clearAttempt(); setIdentity(); message(''); void poll();
  });
  byId('pair').onclick=()=>action('pair-code'); byId('qr-start').onclick=()=>action('qr');
  byId('cancel').onclick=()=>action('cancel-pairing');
  byId('logout').onclick=async()=>{
    const current=++generation; clearTimeout(pollTimer); clearAttempt();
    try { await api('auth/logout',{method:'POST',body:'{}'}); }
    catch(error) { if(current===generation){message(error.message,true);void poll();}return; }
    signedIn=false;token='';owners={};account='private';byId('panel').hidden=true;byId('login').hidden=false;message('Signed out.');
  };
  window.addEventListener('offline',()=>{
    generation++; clearTimeout(pollTimer); pollFailures = 0;
    byId('account-state').textContent = 'Offline';
    message(mode
      ? 'You are offline. Your current pairing code or QR remains visible until it expires. Reconnect to continue.'
      : 'Offline. Reconnect to check WhatsApp connection status.', true);
  });
  window.addEventListener('online',()=>{ if(signedIn) { message('Connection restored. Checking pairing status…'); void poll(); } });
  document.addEventListener('visibilitychange',()=>{ if(!document.hidden&&signedIn)void poll(); });
  void enter().catch(()=>{});
})();
