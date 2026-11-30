import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { prepareVoiceNote } from '../src/voice-note.js'
// CI runners may not ship FFmpeg with libopus. Production installs it (see install-azure.sh);
// these tests skip, with a visible reason, when the encoder is not available.
const ffmpeg = process.env.AHARANE_FFMPEG_PATH || 'ffmpeg'
const probe = spawnSync(ffmpeg, ['-hide_banner', '-encoders'], { encoding: 'utf8' })
const skip = probe.status === 0 && /libopus/.test(probe.stdout) ? false : 'FFmpeg with libopus is not installed'
function wav(){const samples=8000,b=Buffer.alloc(44+samples*2);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(8000,24);b.writeUInt32LE(16000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(samples*2,40);return b}
test('browser audio is converted to genuine Ogg/Opus without a shell',{skip},async()=>{const result=await prepareVoiceNote(wav(),{mimeType:'audio/wav'});assert.equal(result.buffer.subarray(0,4).toString(),'OggS');assert.ok(result.buffer.includes(Buffer.from('OpusHead')));assert.equal(result.mimeType,'audio/ogg; codecs=opus')})
test('voice-note failures remain actionable and reject invalid data',{skip},async()=>{await assert.rejects(prepareVoiceNote(Buffer.from('invalid'),{mimeType:'audio/webm'}),error=>error.status===422);await assert.rejects(prepareVoiceNote(wav(),{mimeType:'audio/wav',executable:'/missing/ffmpeg'}),error=>error.status===503);await assert.rejects(prepareVoiceNote(wav(),{mimeType:'image/png'}),error=>error.status===400)})
