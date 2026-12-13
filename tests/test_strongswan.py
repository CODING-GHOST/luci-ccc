import json
from importlib.machinery import SourceFileLoader
from importlib.util import module_from_spec, spec_from_loader
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path('luci-app-strongswan-manager/root')
loader = SourceFileLoader('manager', str(ROOT / 'usr/libexec/rpcd/strongswan.manager'))
m = module_from_spec(spec_from_loader(loader.name, loader))
loader.exec_module(m)
SAMPLE = b': PSK "sample-only"\n# keep\nalice : XAUTH "example" # note\n'


class Manager(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        m.SECRETS = Path(tmp.name) / 'ipsec.secrets'
        m.LOCK = Path(tmp.name) / 'lock'
        m.SECRETS.write_bytes(SAMPLE)
        m.SECRETS.chmod(0o600)
        rev = m.revision(m.SECRETS.stat())
        self.params = dict(action='reset', name='alice', kind='XAUTH',
                           password='SampleOnly-2026', revision=rev)
        self.status = dict(warning='', revision=rev)

    def test_session_counters(self):
        data = m.sessions("""Security Associations (2 up, 1 connecting):
  demo[12]: ESTABLISHED 3 minutes ago, 192.0.2.1[server]...192.0.2.2[id]
  demo[12]: Remote XAuth identity: alice
  demo{1}: INSTALLED, TUNNEL
  demo{1}: AES, 800 bytes_i (3 pkts), 30 bytes_o
  demo{1}: 0.0.0.0/0 === 192.0.2.50/32
  demo{2}: INSTALLED, TUNNEL
  demo{2}: AES, 1 bytes_i, 9 bytes_o
  demo[17]: ESTABLISHED 8 seconds ago, 2001:db8::1[a]...2001:db8::2[b]
  demo[17]: Remote EAP identity: bob
  demo[21]: CONNECTING, 192.0.2.1...192.0.2.3
""")
        self.assertEqual(data['connecting'], 1)
        a, b = data['sessions']
        self.assertEqual((a['rx'], a['tx'], a['children'], a['user']), (801, 39, 2, 'alice'))
        self.assertEqual(a['addresses'], ['192.0.2.50/32'])
        self.assertEqual((b['peer'], b['user']), ('2001:db8::2', 'bob'))
        self.assertFalse(b['counters'])

    def test_status_secrecy_and_offline(self):
        with patch.object(m, 'command', return_value=None):
            status = m.state()
        self.assertFalse(status['online'])
        self.assertTrue(status['warning'])
        self.assertEqual(status['accounts'], [dict(name='alice', kind='XAUTH')])
        for secret in ['sample-only', 'example', 'note']:
            self.assertNotIn(secret, json.dumps(status))

    def test_add_delete_and_reject(self):
        data = m.edit(SAMPLE, 'add', 'bob', 'EAP', 'SampleOnly-2026')
        self.assertEqual(m.edit(data, 'delete', 'bob', 'EAP', ''), SAMPLE)
        for name in ['Alice', 'a b', 'bob\n', 'foo:PSK']:
            with self.assertRaises(m.Error):
                m.edit(data, 'add', name, 'EAP', 'SampleOnly-2026')
        for password in ['short', 'sample"\n: PSK "sample', 'unsafe\\sequence']:
            with self.assertRaises(m.Error):
                m.edit(data, 'reset', 'bob', 'EAP', password)
        for extra in [b'include /tmp/other\n', SAMPLE, b'"extra user" : EAP "sample"\n']:
            with self.assertRaises(m.Error):
                m.edit(data + extra, 'delete', 'bob', 'EAP', '')

    def test_atomic_reset(self):
        with patch.object(m, 'state', return_value=self.status), patch.object(m, 'command', return_value='') as call:
            m.update(self.params)
            call.assert_called_once_with('/usr/sbin/ipsec', 'rereadsecrets')
        self.assertEqual(m.SECRETS.read_bytes(), SAMPLE.replace(b'example', b'SampleOnly-2026'))
        self.assertEqual(m.SECRETS.stat().st_mode & 0o777, 0o600)

    def test_rollback_and_stale(self):
        with patch.object(m, 'state', return_value=self.status), patch.object(m, 'command', side_effect=[None, '']):
            with self.assertRaisesRegex(m.Error, '已恢复'):
                m.update(self.params)
            with self.assertRaisesRegex(m.Error, '刷新'):
                m.update(dict(self.params, revision='stale'))
        self.assertEqual(m.SECRETS.read_bytes(), SAMPLE)

    def test_acl_and_menu(self):
        acl = json.loads(next((ROOT / 'usr/share/rpcd/acl.d').glob('*.json')).read_text())
        role = acl['luci-app-strongswan-manager']
        self.assertEqual(role['read']['ubus']['strongswan.manager'], ['status'])
        self.assertEqual(role['write']['ubus']['strongswan.manager'], ['account'])
        menu = json.loads(next((ROOT / 'usr/share/luci/menu.d').glob('*.json')).read_text())
        self.assertNotIn('uci', menu['admin/vpn/strongswan-manager']['depends'])
