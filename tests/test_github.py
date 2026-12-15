import hashlib
import json
import os
import subprocess
from importlib.machinery import SourceFileLoader
from importlib.util import module_from_spec, spec_from_loader
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

loader = SourceFileLoader('github', 'luci-app-github-sysupgrade/root/usr/libexec/rpcd/github.sysupgrade')
gh = module_from_spec(spec_from_loader(loader.name, loader))
loader.exec_module(gh)


class Update(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        gh.BASE = Path(t.name)
        gh.TOKEN = gh.BASE/'shared'/'github.token'
        gh.TARGET = gh.BASE/'firmware.bin'
        self.sha = hashlib.sha256(b'abc').hexdigest()
        self.job = dict(repository='owner/repo', asset='a.img.gz', tag='v1', size=3, digest='sha256:'+self.sha)
        self.cfg = dict(self.job, protected=True)
        self.manifest = self.sha+'  a.img.gz\n'
        self.token = 'github_pat_' + 'A'*40
        self.release = dict(tag_name='v1', assets=[dict(name='a.img.gz', size=3), dict(name='other')])

    def test_shared_token(self):
        with patch.object(gh, 'config', return_value=self.cfg):
            self.assertFalse(gh.handle('status', {})['configured'])
            for token in ('', 'short', self.token + '\nX: injection'):
                with self.assertRaises(ValueError):
                    gh.handle('credential', dict(token=token, clear=False))
            for token in (self.token, self.token+'B'):
                reply = gh.handle('credential', dict(token=token, clear=False))
                self.assertEqual(gh.read_token(), token)
                self.assertEqual(gh.TOKEN.stat().st_mode & 0o777, 0o600)
                self.assertEqual(gh.TOKEN.parent.stat().st_mode & 0o777, 0o700)
                status = gh.handle('status', {})
                self.assertTrue(status['configured'])
                self.assertNotIn(token, str([reply, status]))
            gh.TOKEN.chmod(0o644)
            self.assertIsNone(gh.handle('status', {})['configured'])
            gh.handle('credential', dict(token='', clear=True))
            self.assertFalse(gh.TOKEN.exists())
            gh.TOKEN.symlink_to(gh.BASE/'lock')
            with self.assertRaises(ValueError):
                gh.read_token()

    def test_api(self):
        gh.credential(self.token, False)
        def query(kind='latest', tag=''):
            return gh.releases(self.cfg, 'owner/repo', 'a.img.gz', kind, tag)
        with patch.object(gh.subprocess, 'run') as run:
            for kind, tag in [('latest', '/'), ('tag', '../x'), ('other', '')]:
                with self.assertRaises(ValueError):
                    query(kind, tag)
            run.assert_not_called()
            run.return_value.stdout = json.dumps(self.release).encode()+b'200'
            reply = query()
            args = run.call_args.args[0]
            self.assertEqual(args[-1], 'https://api.github.com/repos/owner/repo/releases/latest')
            self.assertNotIn('-L', args)
            self.assertIn(self.token.encode(), run.call_args.kwargs['input'])
            self.assertNotIn(self.token, str([args, reply, (gh.BASE/'latest').read_text()]))
            self.assertEqual(reply['source'], 'token')
            self.assertEqual(len(reply['data']['assets']), 1)
            run.return_value.stdout = b'302'
            self.assertEqual(query()['source'], 'cache')
            self.assertIn('-4', run.call_args.args[0])
            self.assertEqual(run.call_args.kwargs['input'], b'')
            os.utime(gh.BASE/'latest', (1, 1))
            self.assertIn('error', query())

    def test_anonymous(self):
        versions = [self.release, dict(self.release, draft=True), dict(self.release, prerelease=True)]
        with patch.object(gh, 'release_data', side_effect=[OSError(), versions]) as api:
            result = gh.releases(self.cfg, 'owner/repo', 'a.img.gz', 'history', '')
            self.assertEqual(result['source'], 'ipv4')
            self.assertEqual(len(result['data']), 1)
            self.assertTrue(all(not call.args[1] for call in api.call_args_list))
        with patch.object(gh.subprocess, 'run', side_effect=[subprocess.CalledProcessError(7, 'curl'), None]) as run:
            gh.fetch('https://github.com/test', gh.BASE/'file', 123)
            self.assertIn('-4', run.call_args.args[0])

    def fetch(self, url, dest, size):
        self.assertTrue(url.startswith('https://github.com/owner/repo/releases/download/v1/a.img.gz'))
        dest.write_bytes(self.manifest.encode() if url.endswith('.sha256') else b'abc')

    def test_validation(self):
        gh.validate('owner/repo', 'a.img.gz')
        for repo, name in [('a/b/c', 'a.img'), ('a/b', '../a.img'), ('a/b', 'x.iso'), ('a/b', 'a;cmd.img')]:
            with self.assertRaises(ValueError):
                gh.validate(repo, name)

    def test_corruption(self):
        with patch.object(gh, 'fetch', self.fetch):
            for key, value in [('size', 4), ('digest', 'sha256:123')]:
                gh.worker(dict(self.job, **{key: value}))
                self.assertEqual(gh.read()['phase'], 'failed')
            self.manifest = self.sha+'  b.img.gz'
            gh.worker(self.job)
            self.assertEqual(gh.read()['phase'], 'failed')
            self.assertFalse((gh.BASE/'image').exists())

    def test_prepare(self):
        with patch.object(gh, 'fetch', self.fetch), patch.object(gh, 'config', return_value=self.cfg):
            gh.worker(self.job)
            self.assertEqual(gh.read()['phase'], 'ready')
            data = {'sha256': self.sha}
            self.cfg['protected'] = False
            with self.assertRaises(ValueError):
                gh.handle('prepare', data)
            self.cfg['protected'] = True
            gh.TARGET.write_bytes(b'existing')
            with self.assertRaises(ValueError):
                gh.handle('prepare', data)
            gh.TARGET.unlink()
            with self.assertRaises(ValueError):
                gh.handle('prepare', {'sha256': 'other'})
            self.assertEqual(gh.handle('prepare', data)['sha256sum'], self.sha)
            self.assertEqual(gh.TARGET.read_bytes(), b'abc')
            self.assertEqual(gh.read()['phase'], 'idle')
