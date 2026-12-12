// Theme, language detection, indentation and line-ending detection for the editor.

let cmPromise;
export const loadCM = () => (cmPromise ||= import('../vendor/codemirror.js'));

export function buildTheme(cm) {
  const { EditorView, syntaxHighlighting, HighlightStyle, tags: t } = cm;

  const view = EditorView.theme({
    '&': { height: '100%', color: 'var(--text)', backgroundColor: 'var(--surface)', fontSize: 'var(--ed-fs, 14px)' },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.65', overflow: 'auto', overscrollBehavior: 'contain', WebkitOverflowScrolling: 'touch' },
    '.cm-content': { caretColor: 'var(--violet)', padding: '6px 0 45vh' },
    '.cm-line': { padding: '0 14px 0 6px' },
    '.cm-gutters': { backgroundColor: 'var(--surface)', color: 'var(--faint)', border: 'none', borderRight: '1px solid var(--line)' },
    '.cm-lineNumbers .cm-gutterElement': { padding: '0 10px 0 12px', minWidth: '34px', fontSize: '.86em' },
    '.cm-activeLine': { backgroundColor: 'rgba(167,139,250,.07)' },
    '.cm-activeLineGutter': { backgroundColor: 'rgba(167,139,250,.07)', color: 'var(--violet)' },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--violet)', borderLeftWidth: '2px' },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': { backgroundColor: 'rgba(167,139,250,.30)' },
    '.cm-selectionMatch': { backgroundColor: 'rgba(167,139,250,.18)', borderRadius: '2px' },
    '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': { backgroundColor: 'rgba(167,139,250,.28)', outline: '1px solid rgba(167,139,250,.6)', borderRadius: '2px' },
    '.cm-nonmatchingBracket': { backgroundColor: 'rgba(240,112,122,.25)' },
    '.cm-searchMatch': { backgroundColor: 'rgba(227,184,92,.25)', outline: '1px solid rgba(227,184,92,.45)', borderRadius: '2px' },
    '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'rgba(167,139,250,.45)', outline: '1px solid var(--violet)' },
    '.cm-foldPlaceholder': { backgroundColor: 'var(--surface-3)', border: 'none', color: 'var(--muted)', padding: '0 8px', borderRadius: '6px' },
    '.cm-foldGutter .cm-gutterElement': { cursor: 'pointer', padding: '0 4px', color: 'var(--faint)' },
    '.cm-diagnostic': { padding: '4px 10px', fontFamily: 'var(--font)', fontSize: '13px' },
    '.cm-diagnostic-error': { borderLeft: '3px solid var(--err)' },
    '.cm-diagnostic-warning': { borderLeft: '3px solid var(--warn)' },
    '.cm-lintRange-error': { backgroundImage: 'none', textDecoration: 'underline wavy var(--err)', textUnderlineOffset: '3px' },
    '.cm-lintRange-warning': { backgroundImage: 'none', textDecoration: 'underline wavy var(--warn)', textUnderlineOffset: '3px' },
    '.cm-lint-marker-error': { content: 'none' },
    '.cm-tooltip': { backgroundColor: 'var(--surface-2)', border: '1px solid var(--line)', borderRadius: '10px', color: 'var(--text)', boxShadow: '0 8px 24px rgba(0,0,0,.5)', overflow: 'hidden' },
    '.cm-tooltip-autocomplete > ul': { fontFamily: 'var(--mono)', fontSize: '13px', maxHeight: '38vh' },
    '.cm-tooltip-autocomplete > ul > li': { padding: '8px 12px', display: 'flex', alignItems: 'center' },
    '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: 'var(--violet-deep)', color: 'var(--text)' },
    '.cm-completionDetail': { color: 'var(--muted)', marginLeft: 'auto', paddingLeft: '12px', fontStyle: 'normal' },
    '.cm-completionMatchedText': { color: 'var(--violet)', textDecoration: 'none', fontWeight: '600' },
    '.cm-panels': { backgroundColor: 'var(--surface-2)', color: 'var(--text)', borderBottom: '1px solid var(--line)' },
    '.cm-panels-top': { borderBottom: '1px solid var(--line)' },
    '.cm-placeholder': { color: 'var(--faint)' },
  }, { dark: true });

  const hl = HighlightStyle.define([
    { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword, t.definitionKeyword], color: '#c4a7ff' },
    { tag: [t.string, t.special(t.string), t.regexp], color: '#9ccfa6' },
    { tag: [t.number, t.bool, t.null, t.atom], color: '#e8b27a' },
    { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: '#6e6e85', fontStyle: 'italic' },
    { tag: [t.function(t.variableName), t.function(t.propertyName), t.macroName], color: '#e6d28a' },
    { tag: [t.propertyName, t.attributeName], color: '#c9c2f2' },
    { tag: [t.typeName, t.className, t.namespace, t.standard(t.name)], color: '#7fd0c4' },
    { tag: [t.definition(t.variableName), t.definition(t.propertyName)], color: '#f0ecff' },
    { tag: [t.variableName, t.name], color: '#e4e1f2' },
    { tag: [t.tagName, t.heading], color: '#f292a8' },
    { tag: [t.operator, t.punctuation, t.separator, t.bracket, t.angleBracket], color: '#a9a9c0' },
    { tag: [t.meta, t.processingInstruction, t.documentMeta], color: '#8d8d9c' },
    { tag: [t.link, t.url], color: '#b79cf5', textDecoration: 'underline' },
    { tag: t.heading, fontWeight: '700' },
    { tag: t.strong, fontWeight: '700' },
    { tag: t.emphasis, fontStyle: 'italic' },
    { tag: t.strikethrough, textDecoration: 'line-through' },
    { tag: t.invalid, color: '#f0707a' },
    { tag: [t.escape, t.character], color: '#f2c9a0' },
  ]);

  return [view, syntaxHighlighting(hl)];
}

/* ---------- Language detection ---------- */
const NAMES = {
  js: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript', jsx: 'JavaScript React', ts: 'TypeScript', tsx: 'TypeScript React',
  json: 'JSON', jsonc: 'JSON', css: 'CSS', html: 'HTML', htm: 'HTML', md: 'Markdown', markdown: 'Markdown',
  yml: 'YAML', yaml: 'YAML', sh: 'Shell', bash: 'Shell', toml: 'TOML', ini: 'INI', env: 'Env', txt: 'Plain Text', log: 'Log',
};

export function langFor(cm, path) {
  const base = path.slice(path.lastIndexOf('/') + 1);
  const lower = base.toLowerCase();
  const ext = lower.includes('.') ? lower.slice(lower.lastIndexOf('.') + 1) : '';
  const { StreamLanguage } = cm;
  const stream = (mode) => StreamLanguage.define(mode);
  if (lower === 'dockerfile') return { name: 'Dockerfile', support: stream(cm.dockerFile), lint: null };
  if (lower === '.env' || lower.startsWith('.env.') || ext === 'env') return { name: 'Env', support: stream(cm.properties), lint: null };
  if (lower === '.gitignore' || lower === '.npmrc') return { name: 'Config', support: stream(cm.properties), lint: null };
  switch (ext) {
    case 'js': case 'mjs': case 'cjs': return { name: NAMES[ext], support: cm.javascript(), lint: 'syntax' };
    case 'jsx': return { name: NAMES[ext], support: cm.javascript({ jsx: true }), lint: 'syntax' };
    case 'ts': return { name: NAMES[ext], support: cm.javascript({ typescript: true }), lint: 'syntax' };
    case 'tsx': return { name: NAMES[ext], support: cm.javascript({ typescript: true, jsx: true }), lint: 'syntax' };
    case 'json': case 'jsonc': return { name: 'JSON', support: cm.json(), lint: 'json' };
    case 'css': return { name: 'CSS', support: cm.css(), lint: 'syntax' };
    case 'html': case 'htm': return { name: 'HTML', support: cm.html(), lint: null };
    case 'md': case 'markdown': return { name: 'Markdown', support: cm.markdown(), lint: null };
    case 'yml': case 'yaml': return { name: 'YAML', support: cm.yaml(), lint: 'syntax' };
    case 'sh': case 'bash': return { name: 'Shell', support: stream(cm.shell), lint: null };
    case 'toml': return { name: 'TOML', support: stream(cm.toml), lint: null };
    case 'ini': case 'cfg': case 'conf': case 'properties': return { name: 'INI', support: stream(cm.properties), lint: null };
    default: return { name: NAMES[ext] || 'Plain Text', support: [], lint: null };
  }
}

/* ---------- Indentation + line endings ---------- */
export function detectIndent(text) {
  const lines = text.split('\n', 400);
  let tabs = 0;
  let spaces = 0;
  const deltas = {};
  let prev = 0;
  for (const l of lines) {
    if (!l.trim()) continue;
    if (l[0] === '\t') { tabs++; continue; }
    const n = l.match(/^ */)[0].length;
    if (n > 0) spaces++;
    const d = Math.abs(n - prev);
    if (d > 0 && d <= 8) deltas[d] = (deltas[d] || 0) + 1;
    prev = n;
  }
  if (tabs > spaces) return { unit: '\t', label: 'Tabs', size: 4 };
  const best = Object.entries(deltas).sort((a, b) => b[1] - a[1])[0];
  const size = best ? Number(best[0]) : 2;
  const size2 = [2, 3, 4, 8].includes(size) ? size : 2;
  return { unit: ' '.repeat(size2), label: 'Spaces: ' + size2, size: size2 };
}

export const detectEol = (text) => (/\r\n/.test(text) && !/(^|[^\r])\n/.test(text) ? '\r\n' : '\n');
