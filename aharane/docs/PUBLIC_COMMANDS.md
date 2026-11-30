# Public command inventory and authorization

The public registry loads only `aharane/commands/`; the private registry loads only the sibling `aharane/private-commands/`. Private execution still requires the authenticated Private session's exact owner self-chat, fromMe origin and the configured Private Owner. Public Owner and Private Owner roles remain separate.

There are 76 canonical public implementations (aliases are not counted). Underscore helpers are not commands. Each implementation carries category, description, usage and example metadata. `!help <command>` resolves nested command usage and discovery only includes permitted commands.

Public direct messages can use general, tools, fun and game commands. Group commands opt in with `allowGroups`; each run fetches fresh metadata from the authenticated socket, checks the exact incoming participant and bot membership, and fails closed on unavailable metadata. Administration also requires the sender and bot to be administrators. No UI role flags are used. Participant changes check WhatsApp's returned status before confirming. No private commands are exposed in public help.

Commands use bounded inputs and replies. Network-independent tools perform actual transformations/calculations. Cryptographic randomness uses Node crypto; hashes are not encryption. URL extraction never fetches arbitrary destinations. Group commands use tested transport adapters; mocked tests do not prove live WhatsApp integration.

| Canonical command | Source | Test |
| --- | --- | --- |
| `uppercase` | `commands/tools/uppercase.js` | `test/public-commands.test.js` |
| `lowercase` | `commands/tools/lowercase.js` | `test/public-commands.test.js` |
| `titlecase` | `commands/tools/titlecase.js` | `test/public-commands.test.js` |
| `reverse` | `commands/tools/reverse.js` | `test/public-commands.test.js` |
| `wordcount` | `commands/tools/wordcount.js` | `test/public-commands.test.js` |
| `trimlines` | `commands/tools/trimlines.js` | `test/public-commands.test.js` |
| `slug` | `commands/tools/slug.js` | `test/public-commands.test.js` |
| `sortlines` | `commands/tools/sortlines.js` | `test/public-commands.test.js` |
| `uniquelines` | `commands/tools/uniquelines.js` | `test/public-commands.test.js` |
| `rot13` | `commands/tools/rot13.js` | `test/public-commands.test.js` |
| `replace` | `commands/tools/replace.js` | `test/public-commands.test.js` |
| `extracturls` | `commands/tools/extracturls.js` | `test/public-commands.test.js` |
| `base64encode` | `commands/tools/base64encode.js` | `test/public-commands.test.js` |
| `base64decode` | `commands/tools/base64decode.js` | `test/public-commands.test.js` |
| `urlencode` | `commands/tools/urlencode.js` | `test/public-commands.test.js` |
| `urldecode` | `commands/tools/urldecode.js` | `test/public-commands.test.js` |
| `hexencode` | `commands/tools/hexencode.js` | `test/public-commands.test.js` |
| `hexdecode` | `commands/tools/hexdecode.js` | `test/public-commands.test.js` |
| `sha256` | `commands/tools/sha256.js` | `test/public-commands.test.js` |
| `sha512` | `commands/tools/sha512.js` | `test/public-commands.test.js` |
| `jsonformat` | `commands/tools/jsonformat.js` | `test/public-commands.test.js` |
| `jsonminify` | `commands/tools/jsonminify.js` | `test/public-commands.test.js` |
| `jsonkeys` | `commands/tools/jsonkeys.js` | `test/public-commands.test.js` |
| `jsonget` | `commands/tools/jsonget.js` | `test/public-commands.test.js` |
| `sum` | `commands/tools/sum.js` | `test/public-commands.test.js` |
| `product` | `commands/tools/product.js` | `test/public-commands.test.js` |
| `mean` | `commands/tools/mean.js` | `test/public-commands.test.js` |
| `median` | `commands/tools/median.js` | `test/public-commands.test.js` |
| `range` | `commands/tools/range.js` | `test/public-commands.test.js` |
| `variance` | `commands/tools/variance.js` | `test/public-commands.test.js` |
| `gcd` | `commands/tools/gcd.js` | `test/public-commands.test.js` |
| `lcm` | `commands/tools/lcm.js` | `test/public-commands.test.js` |
| `factorial` | `commands/tools/factorial.js` | `test/public-commands.test.js` |
| `prime` | `commands/tools/prime.js` | `test/public-commands.test.js` |
| `fibonacci` | `commands/tools/fibonacci.js` | `test/public-commands.test.js` |
| `percentage` | `commands/tools/percentage.js` | `test/public-commands.test.js` |
| `percentchange` | `commands/tools/percentchange.js` | `test/public-commands.test.js` |
| `round` | `commands/tools/round.js` | `test/public-commands.test.js` |
| `temperature` | `commands/tools/temperature.js` | `test/public-commands.test.js` |
| `distance` | `commands/tools/distance.js` | `test/public-commands.test.js` |
| `mass` | `commands/tools/mass.js` | `test/public-commands.test.js` |
| `duration` | `commands/tools/duration.js` | `test/public-commands.test.js` |
| `unix` | `commands/tools/unix.js` | `test/public-commands.test.js` |
| `fromunix` | `commands/tools/fromunix.js` | `test/public-commands.test.js` |
| `dateadd` | `commands/tools/dateadd.js` | `test/public-commands.test.js` |
| `datediff` | `commands/tools/datediff.js` | `test/public-commands.test.js` |
| `weekday` | `commands/tools/weekday.js` | `test/public-commands.test.js` |
| `timezone` | `commands/tools/timezone.js` | `test/public-commands.test.js` |
| `hexrgb` | `commands/tools/hexrgb.js` | `test/public-commands.test.js` |
| `rgbhex` | `commands/tools/rgbhex.js` | `test/public-commands.test.js` |
| `contrast` | `commands/tools/contrast.js` | `test/public-commands.test.js` |
| `choose` | `commands/tools/choose.js` | `test/public-commands.test.js` |
| `dice` | `commands/tools/dice.js` | `test/public-commands.test.js` |
| `randomhex` | `commands/tools/randomhex.js` | `test/public-commands.test.js` |
| `uuid` | `commands/tools/uuid.js` | `test/public-commands.test.js` |
| `groupinfo` | `commands/group/groupinfo.js` | `test/group-commands.test.js` |
| `rules` | `commands/group/rules.js` | `test/group-commands.test.js` |
| `admins` | `commands/group/admins.js` | `test/group-commands.test.js` |
| `members` | `commands/group/members.js` | `test/group-commands.test.js` |
| `poll` | `commands/group/poll.js` | `test/group-commands.test.js` |
| `setsubject` | `commands/admin/setsubject.js` | `test/group-commands.test.js` |
| `setdescription` | `commands/admin/setdescription.js` | `test/group-commands.test.js` |
| `announcement` | `commands/admin/announcement.js` | `test/group-commands.test.js` |
| `remove` | `commands/admin/remove.js` | `test/group-commands.test.js` |
| `promote` | `commands/admin/promote.js` | `test/group-commands.test.js` |
| `demote` | `commands/admin/demote.js` | `test/group-commands.test.js` |
| `coinflip` | `commands/fun/coinflip.js` | `test/fun-game-commands.test.js` |
| `eightball` | `commands/fun/eightball.js` | `test/fun-game-commands.test.js` |
| `mock` | `commands/fun/mock.js` | `test/fun-game-commands.test.js` |
| `clap` | `commands/fun/clap.js` | `test/fun-game-commands.test.js` |
| `rps` | `commands/game/rps.js` | `test/fun-game-commands.test.js` |
| `guess` | `commands/game/guess.js` | `test/fun-game-commands.test.js` |
| `trivia` | `commands/game/trivia.js` | `test/fun-game-commands.test.js` |
| `answer` | `commands/game/answer.js` | `test/fun-game-commands.test.js` |
| `qr` | `commands/media/qr.js` | `test/media-info-ai-commands.test.js` |
| `avatar` | `commands/media/avatar.js` | `test/media-info-ai-commands.test.js` |
| `wiki` | `commands/info/wiki.js` | `test/media-info-ai-commands.test.js` |
| `define` | `commands/info/define.js` | `test/media-info-ai-commands.test.js` |
| `weather` | `commands/info/weather.js` | `test/media-info-ai-commands.test.js` |
| `country` | `commands/info/country.js` | `test/media-info-ai-commands.test.js` |
| `ask` | `commands/ai/ask.js` | `test/media-info-ai-commands.test.js` |
| `summarize` | `commands/ai/summarize.js` | `test/media-info-ai-commands.test.js` |
| `help` | `commands/help.js` | `test/public-commands.test.js` |
| `ping` | `commands/ping.js` | `test/command-registry.test.js` |

`trivia` keeps one live question per chat in memory for two minutes (lost on restart by design); `answer` only checks that chat's question. `mock` and `clap` bound their input; `rps`, `guess`, `eightball` and `coinflip` use Node crypto randomness. Media, info and AI commands use `src/command-services.js`. Outbound requests go only to a fixed list of HTTPS API hosts (at most two redirects, each re-checked against the same list; 8 s timeout, size caps, no user-supplied URLs), so a chat user cannot make the server contact an address they typed. `qr` and `avatar` send an image fetched from those providers; `wiki`, `define`, `weather` and `country` read public keyless APIs and say plainly when nothing is found or a service is down. `ask` and `summarize` spend the owner's Groq key, so they are **off unless the owner sets `AHARANE_PUBLIC_AI_COMMANDS=true`**, need `GROQ_API_KEY`, and are limited to 5 requests per chat per 10 minutes and 60 per hour server-wide. Download commands (fetching arbitrary media from user-supplied links) are still not implemented and are not claimed.

All backend checks run through GitHub Actions `npm run check`. No live-server or production change is needed for these tests.
