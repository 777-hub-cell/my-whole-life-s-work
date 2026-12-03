import { spawn } from 'node:child_process'
/** Convert browser MediaRecorder containers to WhatsApp-compatible Ogg/Opus. */
export async function prepareVoiceNote(buffer, { mimeType, executable = process.env.AHARANE_FFMPEG_PATH || 'ffmpeg', timeoutMs = 20000 } = {}) {
  if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > 24 * 1024 * 1024 || !String(mimeType).startsWith('audio/')) throw Object.assign(new Error('Choose a supported audio recording up to 24 MB.'), { status: 400 })
  return new Promise((resolve, reject) => {
    const child = spawn(executable, ['-hide_banner','-loglevel','error','-i','pipe:0','-vn','-ac','1','-ar','48000','-c:a','libopus','-b:a','32k','-application','voip','-t','3600','-f','ogg','pipe:1'], { stdio: ['pipe','pipe','pipe'], windowsHide: true })
    const chunks = []; let total = 0, settled = false
    const finish = (error, result) => { if (settled) return; settled = true; clearTimeout(timer); if (error) reject(error); else resolve(result) }
    const timer = setTimeout(() => { child.kill('SIGKILL'); finish(Object.assign(new Error('Voice note conversion timed out. Try a shorter recording.'), { status: 503 })) }, timeoutMs)
    child.on('error', () => finish(Object.assign(new Error('Voice note conversion is unavailable. Install FFmpeg on the Aharane server and retry.'), { status: 503 })))
    child.stdout.on('data', chunk => { total += chunk.length; if (total > 24 * 1024 * 1024) { child.kill('SIGKILL'); finish(Object.assign(new Error('Converted voice note exceeds 24 MB.'), { status: 413 })) } else chunks.push(chunk) })
    child.stderr.resume(); child.stdin.on('error', () => {})
    child.on('close', code => {
      const output = Buffer.concat(chunks)
      if (code !== 0 || !output.length || output.subarray(0,4).toString() !== 'OggS') finish(Object.assign(new Error('This recording could not be converted. Try recording again or send it as an audio attachment.'), { status: 422 }))
      else finish(null, { buffer: output, mimeType: 'audio/ogg; codecs=opus' })
    })
    child.stdin.end(buffer)
  })
}
