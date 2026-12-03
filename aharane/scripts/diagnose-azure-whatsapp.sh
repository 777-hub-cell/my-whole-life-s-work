#!/usr/bin/env bash
set -euo pipefail

for key in MSCC_SSH_HOST MSCC_SSH_USER MSCC_SSH_KEY MSCC_SSH_KNOWN_HOSTS; do
  [[ -n "\${!key:-}" ]] || { echo "Missing protected Azure SSH setting: $key" >&2; exit 2; }
done

HOST="$MSCC_SSH_HOST"
USER_NAME="$MSCC_SSH_USER"
PORT="\${MSCC_SSH_PORT:-22}"
[[ "$HOST" =~ ^[A-Za-z0-9][A-Za-z0-9.-]*$ ]] || { echo "Invalid Azure host." >&2; exit 2; }
[[ "$USER_NAME" =~ ^[a-z_][a-z0-9_-]*$ ]] || { echo "Invalid SSH username." >&2; exit 2; }
[[ "$PORT" =~ ^[0-9]{1,5}$ ]] && ((10#$PORT >= 1 && 10#$PORT <= 65535)) || {
  echo "Invalid SSH port." >&2
  exit 2
}

umask 077
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
printf '%s\n' "$MSCC_SSH_KEY" > "$tmp/diagnostic_key"
printf '%s\n' "$MSCC_SSH_KNOWN_HOSTS" > "$tmp/known_hosts"
chmod 600 "$tmp/diagnostic_key" "$tmp/known_hosts"
ssh-keygen -lf "$tmp/known_hosts" >/dev/null 2>&1 || {
  echo "Pinned Azure host key is invalid." >&2
  exit 2
}

ssh_opts=(
  -F /dev/null
  -o BatchMode=yes
  -o StrictHostKeyChecking=yes
  -o "UserKnownHostsFile=$tmp/known_hosts"
  -o IdentitiesOnly=yes
  -o IdentityAgent=none
  -o ConnectTimeout=20
  -o ServerAliveInterval=15
  -o ServerAliveCountMax=3
  -i "$tmp/diagnostic_key"
  -p "$PORT"
)

echo "Running read-only WhatsApp transport checks on the Aharane host..."
ssh "\${ssh_opts[@]}" "$USER_NAME@$HOST" "sudo -n bash -s" <<'REMOTE'
set -euo pipefail

APP="/opt/aharane/current"
if [[ ! -d "$APP" ]]; then
  echo "Aharane release directory is missing."
  exit 2
fi

echo "== Aharane service =="
systemctl is-active aharane.service || true
pid="$(systemctl show -p MainPID --value aharane.service 2>/dev/null || true)"
if [[ "$pid" =~ ^[1-9][0-9]*$ && -r "/proc/$pid/environ" ]]; then
  proxy_names="$(tr '\0' '\n' < "/proc/$pid/environ" | awk -F= 'tolower($1) ~ /^(http_proxy|https_proxy|all_proxy|no_proxy)$/ {print tolower($1)}' | sort -u | paste -sd, -)"
  printf 'Service proxy variable names: %s\n' "\${proxy_names:-none}"
else
  echo "Service proxy variable names: unavailable"
fi

echo "== Recent sanitized pairing events =="
journalctl -u aharane.service --since "24 hours ago" -o cat --no-pager 2>/dev/null \
  | grep -E '"event":"whatsapp\.(pairing-candidate-closed|replacement-pairing-failed|pairing-qr-available|transport-configured)"' \
  | tail -n 40 || true

echo "== Outbound DNS, TCP, TLS and WebSocket checks =="
cd "$APP"
node --input-type=module <<'NODE'
import dns from 'node:dns/promises'
import net from 'node:net'
import tls from 'node:tls'
import WebSocket from 'ws'

const host = 'web.whatsapp.com'
const emit = (stage, fields) => console.log(JSON.stringify({ stage, ...fields }))
const errorFields = error => ({
  code: String(error?.code || ''),
  syscall: String(error?.syscall || ''),
  message: String(error?.message || 'Unknown network error').slice(0, 180),
})

let addresses = []
try {
  addresses = await dns.lookup(host, { all: true, verbatim: true })
  emit('dns', {
    ok: addresses.length > 0,
    host,
    addressFamilies: [...new Set(addresses.map(({ family }) => family))],
  })
} catch (error) {
  emit('dns', { ok: false, host, error: errorFields(error) })
}

async function tcpProbe(family) {
  return new Promise(resolve => {
    const started = Date.now()
    const socket = net.connect({ host, port: 443, family })
    let finished = false
    const finish = result => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      socket.destroy()
      resolve({ stage: \`tcp-ipv\${family}\`, elapsedMs: Date.now() - started, ...result })
    }
    const timer = setTimeout(() => finish({
      ok: false,
      error: { code: 'PROBE_TIMEOUT', message: 'TCP connect exceeded 8 seconds' },
    }), 8000)
    socket.once('connect', () => finish({ ok: true, port: 443 }))
    socket.once('error', error => finish({ ok: false, error: errorFields(error) }))
  })
}

for (const family of [...new Set(addresses.map(({ family }) => family))]) {
  emit('tcp', await tcpProbe(family))
}

await new Promise(resolve => {
  const started = Date.now()
  const socket = tls.connect({
    host,
    port: 443,
    servername: host,
    rejectUnauthorized: true,
    timeout: 10000,
  })
  let finished = false
  const finish = result => {
    if (finished) return
    finished = true
    clearTimeout(timer)
    socket.destroy()
    emit('tls', { elapsedMs: Date.now() - started, ...result })
    resolve()
  }
  const timer = setTimeout(() => finish({
    ok: false,
    error: { code: 'PROBE_TIMEOUT', message: 'TLS handshake exceeded 10 seconds' },
  }), 10000)
  socket.once('secureConnect', () => finish({
    ok: socket.authorized,
    authorized: socket.authorized,
    protocol: socket.getProtocol() || '',
  }))
  socket.once('error', error => finish({ ok: false, error: errorFields(error) }))
})

await new Promise(resolve => {
  const started = Date.now()
  let finished = false
  let socket
  const finish = result => {
    if (finished) return
    finished = true
    clearTimeout(timer)
    try { socket?.terminate() } catch {}
    emit('websocket', { elapsedMs: Date.now() - started, ...result })
    resolve()
  }
  const timer = setTimeout(() => finish({
    ok: false,
    result: 'timeout',
    error: { code: 'PROBE_TIMEOUT', message: 'WebSocket upgrade exceeded 15 seconds' },
  }), 15000)
  try {
    socket = new WebSocket(\`wss://\${host}/ws/chat\`, {
      origin: 'https://web.whatsapp.com',
      handshakeTimeout: 15000,
    })
    socket.once('open', () => finish({ ok: true, result: 'HTTP 101 WebSocket upgrade accepted' }))
    socket.once('unexpected-response', (_request, response) => finish({
      ok: false,
      result: 'HTTP response received',
      statusCode: Number(response.statusCode || 0),
    }))
    socket.once('error', error => finish({ ok: false, result: 'socket error', error: errorFields(error) }))
  } catch (error) {
    finish({ ok: false, result: 'probe setup error', error: errorFields(error) })
  }
})
NODE
REMOTE
