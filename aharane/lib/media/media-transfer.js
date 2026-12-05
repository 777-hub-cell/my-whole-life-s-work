import { createWriteStream } from 'node:fs'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'

function checkHeader(bytes, mime) {
  const kind = String(mime || '').split(';')[0].toLowerCase()
  const tag = (str, offset = 0) => bytes.subarray(offset, offset + str.length).equals(Buffer.from(str))
  let matches = true
  switch (kind) {
    case 'image/png': matches = bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')); break
    case 'image/jpeg': matches = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff; break
    case 'image/webp': matches = tag('RIFF') && tag('WEBP', 8); break
    case 'image/gif': matches = tag('GIF87a') || tag('GIF89a'); break
    case 'video/mp4': case 'audio/mp4': case 'video/3gpp': matches = tag('ftyp', 4); break
    case 'audio/ogg': case 'video/ogg': matches = tag('OggS'); break
    case 'video/webm': case 'audio/webm': matches = bytes.subarray(0, 4).equals(Buffer.from('1a45dfa3', 'hex')); break
    case 'audio/mpeg': matches = tag('ID3') || (bytes[0] === 255 && (bytes[1] & 0xe0) === 0xe0); break
    case 'audio/wav': case 'audio/x-wav': matches = tag('RIFF') && tag('WAVE', 8); break
    case 'application/pdf': matches = tag('%PDF-'); break
  }
  if (!matches) throw Object.assign(new Error('Attachment content does not match its declared format.'), { status: 415 })
}

// Production supplies the transport's decrypted Readable. Buffer input keeps
// the decoder adapter used by the original synthetic harness compatible.
export async function saveTransfer(data, path, row, limit, signal) {
  const stream = !Buffer.isBuffer(data) && !(data instanceof Uint8Array)
  let size = 0, header = Buffer.alloc(0)
  const verify = new Transform({
    transform(chunk, encoding, done) {
      size += chunk.length
      if (size > limit) return done(Object.assign(new Error('Attachment exceeds the configured size limit.'), { status: 413 }))
      if (stream && header.length < 64) header = Buffer.concat([header, chunk.subarray(0, 64 - header.length)])
      done(null, chunk)
    },
    flush(done) {
      if (!size) return done(Object.assign(new Error('Attachment is empty.'), { status: 422 }))
      if (stream && row.size > 0 && row.size !== size) return done(Object.assign(new Error('Attachment length does not match the message.'), { status: 422 }))
      try {
        if (stream) checkHeader(header, row.mimeType)
        done()
      } catch (error) { done(error) }
    },
  })
  const output = createWriteStream(path, { flags: 'wx', mode: 0o600 })
  await pipeline(stream ? data : [data], verify, output, { signal })
  return size
}
