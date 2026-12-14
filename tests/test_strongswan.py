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
        m.CONFIG = Path(tmp.name) / 'ipsec.conf'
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
  demo[12]: IKEv1 SPIs: 1234_i 5678_r
  demo[12]: IKE proposal: AES_CBC_128/HMAC_SHA1_96
  demo{1}: INSTALLED, TUNNEL, reqid 1, ESP in UDP SPIs: 123_i 456_o
  demo{1}: AES, 800 bytes_i (3 pkts, 12s ago), 30 bytes_o
  demo{1}: 0.0.0.0/0 === 192.0.2.50/32
  demo{2}: INSTALLED, TUNNEL
  demo{2}: AES, 1 bytes_i (1 pkt, 4s ago), 9 bytes_o
  demo[17]: ESTABLISHED 8 seconds ago, 2001:db8::1[a]...2001:db8::2[b]
  demo[17]: Remote EAP identity: bob
  demo[21]: CONNECTING, 192.0.2.1...192.0.2.3
""")
        self.assertEqual(data['connecting'], 1)
        a, b = data['sessions']
        self.assertEqual((a['rx'], a['tx'], a['children'], a['user']), (801, 39, 2, 'alice'))
        self.assertEqual(a['addresses'], ['192.0.2.50/32'])
        self.assertEqual((a['identity'], a['ike'], a['auth']), ('id', 'IKEv1', 'XAuth'))
        self.assertEqual(a['proposal'], 'AES_CBC_128/HMAC_SHA1_96')
        self.assertTrue(a['udp'])
        self.assertEqual((a['rxPackets'], a['rxIdle']), (4, 4))
        self.assertIsNone(a['txPackets'])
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

    def test_note_is_only_a_comment(self):
        source = SAMPLE.replace(b'example', b'keep # luci-device: secret').replace(b'\n', b'\r\n')
        params = dict(user='alice', label='办公电脑')
        saved = m.edit_note(source, params)
        self.assertEqual(m.label_from_comment(m.accounts(saved)[0]['alice'][3]), '办公电脑')
        self.assertEqual(m.edit_note(saved, dict(params, label='')), source)
        for label in ['x\nanother : PSK "key"', '#tag', 'x' * 65]:
            with self.assertRaises(m.Error):
                m.edit_note(source, dict(params, label=label))
        with patch.object(m, 'state', return_value=self.status), patch.object(m, 'command') as call:
            m.update(dict(params, revision=self.status['revision']), note=True)
            call.assert_not_called()
            with self.assertRaises(m.Error):
                m.update(dict(params, revision='old'), note=True)

    def test_service_control(self):
        with patch.object(m, 'service_warning', return_value=''), patch.object(m, 'running', return_value=True), \
             patch.object(m, 'command', return_value='') as call:
            for action in ['reload', 'restart; echo', 'start']:
                with self.assertRaises(m.Error):
                    m.service(action)
            call.assert_not_called()
            self.assertTrue(m.service('restart')['ok'])
            call.assert_called_once_with('/etc/init.d/ipsec', 'restart', timeout=12)
            self.assertTrue(m.service('enable')['ok'])
            call.return_value = None
            with self.assertRaises(m.Error):
                m.service('stop')
        with patch.object(m, 'service_warning', return_value='conflict'), patch.object(m, 'command') as call:
            with self.assertRaises(m.Error):
                m.service('enable')
            call.assert_not_called()

    def test_pool_validation_and_preservation(self):
        source = (b'config setup\r\nconn\tmobile\r\n  rightsourceip = 10.0.0.20-10.0.0.40  # pool\r\n'
                  b'  rightdns=10.0.0.1\r\nconn other\r\n  rightsourceip=10.0.0.42-10.0.0.49')
        m.CONFIG.write_bytes(source)
        m.CONFIG.chmod(0o640)
        rev = m.revision(m.CONFIG.stat())
        pools = m.parse_pools(source)
        params = dict(name='mobile', start='10.0.0.21', end='10.0.0.41', revision=rev)
        dhcp = json.dumps({'values': {
            'lan': {'.type': 'dhcp', 'interface': 'lan', 'start': '60', 'limit': '150'},
            'printer': {'.type': 'host', 'ip': '10.0.0.50'}}})
        with patch.object(m, 'service_warning', return_value=''), \
             patch.object(m, 'read_pools', return_value=(source, pools, rev)), \
             patch.object(m, 'command', side_effect=lambda *args: {
                 'network.lan.ipaddr': '10.0.0.1', 'network.lan.netmask': '255.255.255.0',
                 '{"config":"dhcp"}': dhcp}[args[-1]]):
            for changes in [dict(start='10.0.0.1'), dict(end='10.0.0.42'), dict(start='10.0.0.45'),
                            dict(start='10.0.0.50', end='10.0.0.51'), dict(end='10.0.0.60'),
                            dict(end='10.0.0.255'), dict(end='10.0.1.1'), dict(revision='old'),
                            dict(name='missing'), dict(end='10.0.0.30\n  auto=start')]:
                with self.subTest(changes=changes), self.assertRaises(m.Error):
                    m.save_pool(dict(params, **changes))
            self.assertEqual(m.CONFIG.read_bytes(), source)
            m.save_pool(params)
            self.assertEqual(m.CONFIG.read_bytes(), source.replace(b'20-10.0.0.40', b'21-10.0.0.41'))
            self.assertEqual(m.CONFIG.stat().st_mode & 0o777, 0o640)
            with self.assertRaises(m.Error):
                m.save_pool(params)
        for extra in [b'include\t/tmp/other', b'  also=other', b'  rightsourceip=192.0.2.0/24', b'conn mobile']:
            with self.assertRaises(m.Error):
                m.parse_pools(source + b'\n' + extra)

    def test_acl_and_menu(self):
        acl = json.loads(next((ROOT / 'usr/share/rpcd/acl.d').glob('*.json')).read_text())
        role = acl['luci-app-strongswan-manager']
        self.assertEqual(role['read']['ubus']['strongswan.manager'], ['status'])
        self.assertEqual(role['write']['ubus']['strongswan.manager'], ['account', 'note', 'service', 'pool'])
        menu = json.loads(next((ROOT / 'usr/share/luci/menu.d').glob('*.json')).read_text())
        self.assertNotIn('uci', menu['admin/vpn/strongswan-manager']['depends'])
