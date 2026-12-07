// Owner-only speed check for the chat AI, run from the private account's self-chat:
//   .speed          times the AI provider with the bot's real settings and shows recent reply timings
//   .speed voice    also times a voice-note generation
const seconds = ms => (ms / 1000).toFixed(1) + 's'

export default {
  name: 'speed',
  description: 'Check how fast the chat AI is responding and where the time goes.',
  usage: '.speed · .speed voice',
  async run(ctx) {
    const ai = ctx.ai
    if (!ai?.speedTest) return ctx.reply('The speed check is not available right now.')
    const test = await ai.speedTest()
    if (!test.available) return ctx.reply('The chatbot is off: no DeepSeek key is set.')
    const good = test.results.filter(item => item.ok)
    const lines = ['*AI speed*', `Model: ${test.model} · thinking: ${test.thinking}`]
    lines.push('Provider, ' + test.results.length + ' tiny requests: ' + test.results.map(item => item.ok ? seconds(item.ms) : 'failed' + (item.status ? ' (' + item.status + ')' : '')).join(', '))
    const worst = good.length ? Math.max(...good.map(item => item.ms)) : 0
    if (test.thinking === 'enabled') lines.push('⚠️ Thinking is on. Set DEEPSEEK_THINKING=disabled in the ENV tab for much faster replies.')
    if (/pro/i.test(test.model)) lines.push('⚠️ This is the bigger, slower model. DEEPSEEK_MODEL=deepseek-flash is much faster for chat.')
    if (good.length && worst > 4000) lines.push('⚠️ The provider itself is slow right now (over 4s for a tiny request).')
    else if (good.length) lines.push('✅ The provider is fast, so any extra delay comes from somewhere else (see below).')
    if (ctx.args?.[0]?.toLowerCase() === 'voice') {
      if (!ai.voiceAvailable?.()) lines.push('Voice replies: off (needs the DeepSeek key, CHATBOT_TTS and FFmpeg).')
      else {
        const voice = await ai.voiceTest()
        lines.push('Voice note: ' + (voice.ok ? seconds(voice.ms) : 'failed' + (voice.status ? ' (' + voice.status + ')' : '')))
      }
    }
    const recent = ai.recentTimings?.() || []
    if (recent.length) {
      lines.push('', '*Last replies* (names / media / AI / voice / total)')
      for (const item of recent.slice(-5)) {
        const part = value => (value == null ? '-' : seconds(value))
        lines.push(`• ${part(item.namesMs)} / ${part(item.mediaMs)} / ${part(item.replyMs)} / ${part(item.ttsMs)} / ${part(item.totalMs)}${item.voice ? ' 🎙️' : ''}`)
      }
    } else lines.push('', 'No replies timed yet since the last restart.')
    return ctx.reply(lines.join('\n'))
  },
}
