import hashlib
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
        gh.TARGET = gh.BASE/'firmware.bin'
        self.sha = hashlib.sha256(b'abc').hexdigest()
        self.job = dict(repository='owner/repo', asset='a.img.gz', tag='v1', size=3, digest='sha256:'+self.sha)
        self.cfg = dict(self.job, protected=True)
        self.manifest = self.sha+'  a.img.gz\n'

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
