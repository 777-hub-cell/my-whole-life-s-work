#!/usr/bin/env python3
"""Create and verify a complete, credential-free web source distribution."""
import argparse
import hashlib
import json
import re
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE_DIRS = ('control-centre', 'public', 'src', 'commands', 'private-commands', 'plugins', 'lib', 'scripts', 'test', 'e2e', 'dev', 'docs', 'examples', 'infra')
ROOT_FILES = ('README.md', 'UPDATE-PACKAGE.md', 'package.json', 'package-lock.json', 'playwright.config.mjs', '.env.example', 'install-azure.sh', 'LICENSE')
BLOCKED = {'node_modules', '.git', '.cache', '__pycache__', 'android', 'data', 'logs', 'chat-media', 'whatsapp-auth', 'whatsapp-auth-private', 'whatsapp-auth-backups', 'test-results', 'playwright-report'}
BAD_EXTENSION = {'.zip', '.apk', '.aab', '.db', '.sqlite', '.sqlite3', '.pem', '.key', '.p12', '.pfx', '.log', '.pyc'}
PATTERNS = [re.compile(rb'-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----'), re.compile(rb'gh[pousr]_[A-Za-z0-9]{30,}'), re.compile(rb'xox[baprs]-[A-Za-z0-9-]{20,}'), re.compile(rb'sk-(?:proj-)?[A-Za-z0-9_-]{40,}')]
REQUIRED = ('control-centre/index.html', 'control-centre/production-bridge.js', 'control-centre/product-core.js', 'control-centre/product-ui.js', 'control-centre/design.css', 'control-centre/sw.js', 'control-centre/recover.html', 'control-centre/vendor/jszip.min.js', 'control-centre/vendor/qrcode.min.js', 'public/index.html', 'public/pairing.js', 'src/index.js', 'src/chat-store.js', 'src/message-analytics.js', 'lib/media/voice-note.js', 'package-lock.json', 'docs/DECISIONS.md', 'docs/FEATURE-AUDIT.md', 'docs/API-CHANGES.md', 'docs/PERFORMANCE.md', 'docs/VERIFICATION.md')

def selected():
    candidates = [ROOT / name for name in ROOT_FILES if (ROOT / name).is_file()]
    for directory in SOURCE_DIRS:
        candidates.extend(path for path in (ROOT / directory).rglob('*') if path.is_file())
    result = []
    for path in sorted(set(candidates)):
        relative = path.relative_to(ROOT)
        # Android is out of scope; its separate full-checkout contract test is
        # executed before packaging, while the web suite remains self-contained.
        if str(relative) in {'test/android-client-contract.test.js', 'scripts/deploy-azure-ssh.sh'}:
            continue
        # Keep this one explicitly named Ed25519 verification key: it is public demo data, not a private signing key.
        demo_public_key = str(relative) == 'examples/update-index/DEMO-PUBLIC-KEY.pem'
        if any(part in BLOCKED for part in relative.parts) or (path.suffix.lower() in BAD_EXTENSION and not demo_public_key):
            continue
        if path.name.startswith('.env') and str(relative) != '.env.example':
            continue
        if path.is_symlink():
            raise ValueError('Symbolic link is not a source artifact: ' + str(relative))
        data = path.read_bytes()
        if any(pattern.search(data) for pattern in PATTERNS):
            raise ValueError('Potential secret requires review: ' + str(relative))
        result.append((str(relative), data))
    return result

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    output = args.output.resolve()
    if output.is_relative_to(ROOT):
        raise ValueError('Write the archive outside the source directory.')
    files = selected()
    names = {name for name, _ in files}
    missing = set(REQUIRED) - names
    if missing:
        raise ValueError('Missing required source: ' + ', '.join(sorted(missing)))
    manifest = ''.join(hashlib.sha256(data).hexdigest() + '  ' + name + '\n' for name, data in files if name != 'docs/SOURCE-FILES.sha256')
    (ROOT / 'docs/SOURCE-FILES.sha256').write_text(manifest)
    files = selected()
    output.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(output, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for name, data in files:
            archive.writestr(name, data)
    with zipfile.ZipFile(output) as archive:
        if archive.testzip() is not None:
            raise ValueError('Archive integrity check failed.')
        assert len(archive.namelist()) == len(set(archive.namelist()))
        for name, expected in files:
            assert archive.read(name) == expected
            assert not any(part in BLOCKED for part in Path(name).parts)
            assert Path(name).suffix.lower() not in BAD_EXTENSION
    digest = hashlib.sha256(output.read_bytes()).hexdigest()
    output.with_suffix('.zip.sha256').write_text(digest + '  ' + output.name + '\n')
    report = {'filename': output.name, 'sizeBytes': output.stat().st_size, 'sha256': digest, 'files': len(files), 'integrity': 'passed', 'requiredSources': 'passed', 'secretPatternScan': 'passed', 'sensitivePathsExcluded': True, 'nestedArchives': 0, 'androidIncluded': False}
    output.with_suffix('.verification.json').write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps(report, indent=2))

if __name__ == '__main__':
    main()
