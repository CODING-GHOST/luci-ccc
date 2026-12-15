"""Exchange complete, commit-specific APK sets between CI and ImageBuilder."""
import argparse
import hashlib
from pathlib import Path
import re
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parent
SDK = re.search(r'^sdk=(\S+)$', (ROOT/'build-apk.sh').read_text(), re.M)[1]
REPO = 'https://github.com/CODING-GHOST/luci-ccc/releases/download'
NAME = re.compile(r'(luci-app-[a-z0-9][a-z0-9_-]*)-[0-9][a-zA-Z0-9._+~-]*\.apk')
SHA = re.compile('[0-9a-f]{40}')


def header(commit):
    if not SHA.fullmatch(commit):
        raise ValueError('Invalid commit')
    return f'# {commit} {SDK}'


def digest(path):
    if path.is_symlink() or not path.is_file() or not path.stat().st_size:
        raise ValueError('Missing or empty APK')
    return hashlib.sha256(path.read_bytes()).hexdigest()


def manifest(directory, commit, plugins):
    lines = [header(commit)]
    files = {}
    for path in sorted(directory.glob('*.apk')):
        match = NAME.fullmatch(path.name)
        if not match or match[1] in files:
            raise ValueError('Invalid or duplicate APK: ' + path.name)
        files[match[1]] = path
        lines.append(f'{digest(path)}  {path.name}')
    if not plugins or set(files) != set(plugins):
        raise ValueError('APK set differs from requested plugins')
    return '\n'.join(lines) + '\n'


def download(commit, filename, dest):
    subprocess.run(['curl', '-q', '-fsSL', '--proto', '=https', '--proto-redir', '=https',
                    '--connect-timeout', '5', '--max-time', '30', '--max-filesize', '16777216',
                    '-o', str(dest), f'{REPO}/apk-{commit}/{filename}'], check=True)


def reuse(directory, commit, plugins):
    """Only copy verified files. Return the names that still need compiling."""
    pending = set(plugins)
    if not pending or not SHA.fullmatch(commit) or commit == '0'*40:
        return pending
    with tempfile.TemporaryDirectory(dir=directory) as tmp:
        sums = Path(tmp)/'SHA256SUMS'
        try:
            download(commit, sums.name, sums)
            lines = sums.read_text(encoding='ascii').splitlines()
            if not lines or lines[0] != header(commit):
                raise ValueError('Commit or SDK mismatch')
            assets = {}
            for line in lines[1:]:
                sha, _, filename = line.partition('  ')
                match = NAME.fullmatch(filename)
                if not re.fullmatch('[0-9a-f]{64}', sha) or not match or match[1] in assets:
                    raise ValueError('Invalid SHA256SUMS')
                assets[match[1]] = (filename, sha)
        except (ValueError, OSError, subprocess.CalledProcessError) as exc:
            print(f'Release unavailable: {exc}', file=sys.stderr)
            return pending
        for pkg in sorted(pending.intersection(assets)):
            filename, expected = assets[pkg]
            path = Path(tmp)/filename
            try:
                download(commit, filename, path)
                if digest(path) != expected:
                    raise ValueError('SHA-256 mismatch')
                path.replace(directory/filename)
                pending.remove(pkg)
            except (ValueError, OSError, subprocess.CalledProcessError) as exc:
                print(f'Cannot reuse {pkg}: {exc}', file=sys.stderr)
    return pending


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['reuse', 'seal', 'verify'])
    parser.add_argument('directory', type=Path)
    parser.add_argument('commit')
    parser.add_argument('plugins', nargs='+')
    args = parser.parse_args()
    args.directory.mkdir(exist_ok=True, parents=True)
    if args.action == 'reuse':
        print(' '.join(sorted(reuse(args.directory, args.commit, args.plugins))))
        return
    content = manifest(args.directory, args.commit, args.plugins)
    sums = args.directory/'SHA256SUMS'
    if args.action == 'seal':
        sums.write_bytes(content.encode('ascii'))
    elif sums.read_text(encoding='ascii') != content:
        sys.exit('Cached luci-ccc APK verification failed')


if __name__ == '__main__':
    main()
