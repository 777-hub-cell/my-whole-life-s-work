import { h, confirmDialog, toast, fmtUptime, fmtTime, fmtAgo, sampleBadge } from '../ui.js';
import { icon } from '../icons.js';
import { systemApi, logsApi } from '../api.js';
import { state, set } from '../store.js';
import { SAMPLE_MODE } from '../config.js';
import * as drafts from '../editor/session.js';

function greeting() {
  const hr = new Date().getHours();
  return hr < 5 ? 'Good night.' : hr < 12 ? 'Good morning.' : hr < 18 ? 'Good afternoon.' : 'Good evening.';
}

export async function mount(view, ctx) {
  let alive = true;
  let busy = false;
  let info = null;

  const jobHost = h('div');
  const body = h('div');
  view.append(
    h('div', { class: 'hello' }, h('div', { class: 'eyebrow' }, 'Overview'), h('h1', {}, greeting())),
    jobHost,
    body
  );

  async function load() {
    try {
      const [i, logs] = await Promise.all([systemApi.info(), logsApi.list({})]);
      if (!alive) return;
      info = i;
      draw(logs.slice(0, 3));
    } catch (e) {
      if (!alive) return;
      body.replaceChildren(h('div', { class: 'empty' }, h('p', {}, state.online ? 'Could not reach MSCC.' : 'You are offline.'),
        h('button', { class: 'btn', on: { click: load } }, 'Try again')));
    }
  }

  function draw(recent) {
    const hasUpdate = !!info.available && info.updateSupported === true;
    body.replaceChildren(
      h('div', { class: 'tiles' },
        h('button', { class: 'tile' + (hasUpdate ? ' has-update' : ''), disabled: !info.updateSupported, title: info.updateSupported ? '' : 'Secure updater is not installed', on: { click: doUpdate } },
          icon('refresh', 26),
          h('div', {}, h('div', { class: 't' }, 'Update'), h('div', { class: 's' }, hasUpdate ? info.available + ' available' : 'Updater not connected'))),
        h('button', { class: 'tile', on: { click: doRestart } },
          icon('power', 26),
          h('div', {}, h('div', { class: 't' }, 'Restart'), h('div', { class: 's' }, 'Restart MSCC')))
      ),

      h('div', { class: 'section-title' }, 'System tools'),
      h('div', { class: 'group act-list' },
        h('button', { class: 'row', on: { click: doRepair } },
          h('span', { class: 'lead bare' }, icon('wrench', 22)),
          h('span', { class: 'grow' }, h('div', { class: 't' }, 'Diagnostics'), h('div', { class: 's' }, 'Run read-only health checks')),
          icon('chevR', 18, 'chev')),
        h('button', { class: 'row', on: { click: () => ctx.go('#/more/backups') } },
          h('span', { class: 'lead bare' }, icon('archive', 22)),
          h('span', { class: 'grow' }, h('div', { class: 't' }, 'Backups'), h('div', { class: 's' }, 'Not connected on this server yet')),
          icon('chevR', 18, 'chev'))
      ),

      h('div', { class: 'section-title' }, 'System'),
      h('dl', { class: 'card kv' },
        h('dt', {}, 'Version'), h('dd', {}, info.version),
        h('dt', {}, 'Uptime'), h('dd', {}, fmtUptime(info.uptimeMs)),
        h('dt', {}, 'Runtime'), h('dd', {}, info.runtime),
        h('dt', {}, 'Memory'), h('dd', {}, info.memory),
        h('dt', {}, 'Last update'), h('dd', {}, info.lastUpdate ? info.lastUpdate.to + ' (' + info.lastUpdate.outcome + ')' : 'None')
      ),

      h('div', { class: 'section-title' }, 'Recent activity', h('button', { class: 'btn link', on: { click: () => ctx.go('#/logs') } }, 'All logs')),
      recent.length
        ? h('div', { class: 'group' }, recent.map((l) =>
            h('div', { class: 'row', style: 'min-height:56px' },
              h('span', { class: 'grow' },
                h('div', { class: 'log-meta' }, h('span', {}, fmtTime(l.ts)), h('span', { class: 'lv ' + l.level }, l.level.toUpperCase())),
                h('div', { class: 'log-msg' }, l.message)))))
        : h('p', { class: 'note' }, 'No recent activity.'),
      SAMPLE_MODE ? sampleBadge() : null
    );
  }

  function guardBusy() {
    if (busy) {
      toast('Another operation is already running', 'info');
      return true;
    }
    if (!state.online) {
      toast('You are offline. This action needs a connection.', 'error');
      return true;
    }
    return false;
  }

  /** Runs a server job and reports only what the server reports. */
  async function runJob(kind, title) {
    busy = true;
    const steps = h('ol');
    const result = h('div', { class: 'result' });
    const card = h('div', { class: 'card job', role: 'status' }, h('h3', {}, title), steps, result);
    jobHost.replaceChildren(card);
    if (kind !== 'repair') set({ service: 'restarting' });
    let jobId;
    try {
      jobId = await systemApi.startJob(kind);
    } catch (e) {
      result.textContent = 'Could not start: ' + e.message;
      result.className = 'result err';
      busy = false;
      set({ service: 'online' });
      return false;
    }
    let misses = 0;
    while (alive) {
      try {
        const j = await systemApi.pollJob(jobId);
        misses = 0;
        steps.replaceChildren(...j.steps.map((s, i) => {
          const done = i < j.index || j.state === 'done';
          const now = i === j.index && j.state === 'running';
          return h('li', { class: done ? 'done' : now ? 'now' : '' },
            h('span', { class: 'mark' }, done ? icon('check', 16) : now ? h('span', { class: 'spin', style: 'width:14px;height:14px' }) : ''),
            s);
        }));
        if (j.state === 'done') {
          result.textContent = j.result;
          busy = false;
          set({ service: 'online' });
          return true;
        }
        if (j.state === 'failed') {
          result.textContent = 'Failed: ' + (j.result || 'unknown error');
          result.className = 'result err';
          busy = false;
          set({ service: 'online' });
          return false;
        }
      } catch {
        if (++misses >= 6) {
          // We do not know the outcome, and we say so.
          result.textContent = 'Lost contact with MSCC. The outcome is unknown. Check Logs before trying again.';
          result.className = 'result err';
          busy = false;
          return false;
        }
        await new Promise((r) => setTimeout(r, 1500));
      }
    }
    busy = false;
    return false;
  }

  function unsavedWarning() {
    const n = drafts.dirtyCount();
    return state.guard?.isDirty() || n ? '\n\nYou have unsaved changes' + (n ? ' in ' + n + ' open file' + (n > 1 ? 's' : '') : '') + ' that will be lost.' : '';
  }

  async function doRestart() {
    if (guardBusy()) return;
    const ok = await confirmDialog({
      title: 'Restart MSCC?',
      body: 'The service will be briefly unavailable while it restarts.' + unsavedWarning(),
      confirm: 'Restart', danger: true,
    });
    if (!ok) return;
    if (await runJob('restart', 'Restarting MSCC')) {
      set({ restartRequired: false });
      load();
    }
  }

  async function doRepair() {
    if (guardBusy()) return;
    const ok = await confirmDialog({
      title: 'Run diagnostics?',
      body: 'Runs read-only health checks for the MSCC process and account registry. It does not change or repair files.',
      confirm: 'Run checks',
    });
    if (!ok) return;
    await runJob('repair', 'Checking MSCC health');
    load();
  }

  async function doUpdate() {
    if (guardBusy()) return;
    if (!info.updateSupported) {
      toast('The secure updater is not installed yet.', 'info');
      return;
    }
    if (!info.available) {
      toast('MSCC is up to date (' + info.version + ')');
      return;
    }
    const ok = await confirmDialog({
      title: 'Update to ' + info.available + '?',
      body: 'Installed: ' + info.version + '\nAvailable: ' + info.available +
        '\n\nA backup is taken first and MSCC restarts. The result is shown once the service reports healthy.' + unsavedWarning(),
      confirm: 'Update', danger: true,
    });
    if (!ok) return;
    if (await runJob('update', 'Updating MSCC')) {
      set({ restartRequired: false });
      load();
    }
  }

  body.append(h('div', { class: 'loading' }, h('span', { class: 'spin' })));
  load();
  return () => { alive = false; };
}
