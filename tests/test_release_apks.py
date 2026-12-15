import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import release_apks as release


class ReleaseAPKs(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.output = self.root/'out'
        self.output.mkdir()
        self.commit = 'b'*40
        self.plugins = ['luci-app-one', 'luci-app-two']
        for name in self.plugins:
            (self.root/(name+'-0.1.0-r1.apk')).write_bytes(name.encode())
        self.sums = self.root/'SHA256SUMS'
        self.sums.write_text(release.manifest(self.root, self.commit, self.plugins), encoding='ascii')

    def copy(self, commit, name, dest):
        self.assertEqual(commit, self.commit)
        dest.write_bytes((self.root/name).read_bytes())

    def reuse(self):
        with patch.object(release, 'download', self.copy):
            return release.reuse(self.output, self.commit, self.plugins)

    def test_exact_set(self):
        self.assertFalse(self.reuse())
        self.assertEqual(release.manifest(self.output, self.commit, self.plugins), self.sums.read_text())
        (self.output/'luci-app-one-2.0-r1.apk').write_bytes(b'duplicate')
        with self.assertRaises(ValueError):
            release.manifest(self.output, self.commit, self.plugins)

    def test_corrupt_or_missing(self):
        (self.root/'luci-app-one-0.1.0-r1.apk').write_bytes(b'wrong')
        self.assertEqual(self.reuse(), {'luci-app-one'})
        self.assertEqual(len(list(self.output.glob('*.apk'))), 1)
        with patch.object(release, 'download', side_effect=subprocess.CalledProcessError(22, 'curl')):
            self.assertEqual(release.reuse(self.output, self.commit, self.plugins), set(self.plugins))

    def test_wrong_source_or_unsafe_filename(self):
        original = self.sums.read_text()
        for value in (original.replace(self.commit, '0'*40), original.replace(release.SDK, 'different'),
                      original.replace('luci-app-one-', '../luci-app-one-'), original+original.splitlines()[1]+'\n'):
            self.sums.write_text(value)
            self.assertEqual(self.reuse(), set(self.plugins))
            self.assertFalse(list(self.output.iterdir()))
