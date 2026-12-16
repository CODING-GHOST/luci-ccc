import io
import json
import os
import sys
import tempfile
import time
import unittest
from importlib.machinery import SourceFileLoader
from importlib.util import module_from_spec, spec_from_loader
from pathlib import Path
from unittest.mock import patch


def module(name, path):
    loader = SourceFileLoader(name, 'luci-app-speedtest/root/'+path)
    mod = module_from_spec(spec_from_loader(name, loader))
    loader.exec_module(mod)
    return mod


st = module('speedtest_backend', 'usr/libexec/rpcd/ccc.speedtest')
cgi = module('speedtest_lan', 'www/cgi-bin/ccc-speedtest')
BASE = dict(mode='cn', server='', device='', family='auto', threads=2,
            proxy='socks5', port=1080, host='', discover=False)
GO = dict(id='42', name='Test', sponsor='ISP', dl_speed=125000000, ul_speed=12500000,
          latency=9100000, jitter=1000000, packet_loss=dict(sent=99, dup=0, max=99))
LIBRE = [dict(server={'name': 'Example'}, download=456.78, upload=21.45, ping=9.5, jitter=1.2,
              bytes_sent=1000, bytes_received=2000)]


class SpeedTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        st.ROOT = Path(folder.name)
        if sys.platform.startswith('linux'):
            st.ROOT.chmod(0o700)
        st.CONFIG = st.ROOT/'servers'
        cgi.TICKET = st.ROOT/'ticket'

    def test_cn_units_and_filter(self):
        def run(cmd, stage):
            if '--list' in cmd:
                return ('[  1] 1.20km 1ms Tokyo (Japan) by Foreign\n'
                        '[ 42] 3.50km 10ms Beijing (China) by ISP\n'
                        '[123] 2.00km 30ms Shanghai (China) by ISP\n')
            self.assertEqual(cmd[-2:], ['--server', '42'])
            return json.dumps(dict(servers=[GO]))
        r = st.measure(BASE, run)
        self.assertEqual((r['down'], r['up'], r['ping'], r['jitter'], r['loss']), (1000, 100, 9.1, 1, 1))
        with self.assertRaises(st.TestError):
            st.servers('[1] 1km 1ms Tokyo (Japan) by ISP', True)

    def test_libre_modes(self):
        calls = []
        def run(cmd, stage, proxy):
            calls.append((cmd, proxy))
            return json.dumps(LIBRE)
        r = st.measure(dict(BASE, mode='global', server='33', device='wan', family='6'), run)
        self.assertEqual((r['down'], r['up'], r['traffic']), (456.78, 21.45, 3000))
        self.assertIn('-6', calls[0][0])
        self.assertIn('wan', calls[0][0])
        self.assertIsNone(calls[0][1])
        st.measure(dict(BASE, mode='proxy', server='33'), run)
        self.assertEqual(calls[-1][1], 'socks5://127.0.0.1:1080')
        self.assertIn('--no-icmp', calls[-1][0])
        st.CONFIG.write_text('{"home":"https://test.example.org/backend/"}')
        st.measure(dict(BASE, mode='global', server='@home'), run)
        self.assertIn('--local-json', calls[-1][0])
        self.assertEqual(st.read('server.json', [])[0]['server'], 'https://test.example.org/backend')
        self.assertEqual(st.servers('42: Tokyo (A573) (https://example.org/backend)', False)[0]['id'], '42')

    def test_iperf_directions(self):
        def run(cmd, stage):
            rate = 120 if '-R' in cmd else 80
            return json.dumps({'end': {'sum_received': {'bits_per_second': rate*1e6, 'bytes': 500},
                                       'streams': [{'sender': {'mean_rtt': 2300}}]}})
        r = st.measure(dict(BASE, mode='lan', server='iperf', host='192.168.0.7'), run)
        self.assertEqual((r['down'], r['up'], r['loaded']), (120, 80, 2.3))

    def test_invalid_options(self):
        for changes in (dict(threads=32), dict(mode='proxy', port=22), dict(device='eth0;sh'),
                        dict(server='--help'), dict(mode='global', server='@missing'),
                        dict(mode='lan', server='iperf', host='8.8.8.8'),
                        dict(mode='lan', server='iperf', host='127.0.0.1')):
            with self.assertRaises(st.TestError):
                st.validate(dict(BASE, **changes), ['wan'], {})
        for bad in (float('nan'), float('inf'), -5, '1', True):
            with self.assertRaises(st.TestError):
                st.number(bad)

    def test_history_rollover_and_cancel(self):
        job = dict(mode='cn', route='wan', threads=1, samples=[], id='test')
        for i in range(56):
            st.record(job, st.result('test', i+1, 5))
        records = st.read('history.json', [])
        self.assertEqual((len(records), records[0]['down'], records[-1]['down']), (50, 56, 7))
        st.save('cancel', 'test')
        with patch.object(st, 'measure', return_value=st.result('test', 1000, 20)):
            st.worker(job, BASE)
        self.assertEqual(st.read('job', {})['phase'], 'stopped')
        self.assertEqual(st.read('history.json', []), records)

    def test_ticket_and_cgi(self):
        def post(key, op, data=b''):
            raw = key.encode()+op+data
            dst = io.BytesIO()
            cgi.serve({'CONTENT_LENGTH': str(len(raw)), 'REQUEST_METHOD': 'POST'}, io.BytesIO(raw), dst)
            return dst.getvalue().split(b'\r\n\r\n')
        reply = st.start(dict(BASE, mode='lan', server='browser'), None)
        key = reply['ticket']
        self.assertNotIn('ticket', st.read('job', {}))
        self.assertIn(b'403', post('a'*48, b'd')[0])
        self.assertIn(b'403', post(key, b'u')[0])
        self.assertEqual(len(post(key, b'd')[1]), cgi.SIZE)
        self.assertIn(b'Content-Length: 0', post(key, b'u', bytes(cgi.SIZE))[0])
        data = dict(down=100, up=80, ping=5, jitter=2, traffic=50000, samples=[[100, 0]])
        st.browser_finish(st.read('job', {}), dict(ticket=key, result=json.dumps(data)))
        self.assertEqual(st.read('history.json', [])[0]['up'], 80)
        self.assertIn(b'403', post(key, b'p')[0])
        st.save('ticket', dict(key=key, until=time.monotonic()-1))
        self.assertIn(b'403', post(key, b'd')[0])

    @unittest.skipUnless(sys.platform.startswith('linux'), 'Linux flock')
    def test_worker_subprocess_and_stop(self):
        job = dict(mode='global', id='abc', threads=1, route='wan', samples=[])
        def simulate(options, run):
            raw = run([sys.executable, '-I', '-c', 'import os; print(os.environ["HTTPS_PROXY"])'],
                      'test', 'socks5://127.0.0.1:1080')
            if raw.strip() != 'socks5://127.0.0.1:1080':
                raise ValueError()
            return st.parse_libre(LIBRE)
        with patch.object(st, 'measure', side_effect=simulate):
            st.worker(job, BASE)
            self.assertEqual(st.read('job', {})['phase'], 'done')
            st.save('cancel', job['id'])
            st.worker(job, BASE)
            self.assertEqual(st.read('job', {})['phase'], 'stopped')
        self.assertEqual(len(st.read('history.json', [])), 1)

    @unittest.skipUnless(sys.platform.startswith('linux'), 'Linux flock')
    def test_rpc_lock_and_clear(self):
        mask = os.umask(0o077)
        self.addCleanup(os.umask, mask)
        st.ROOT.chmod(0o700)
        reply = st.handle('start', dict(BASE, mode='lan', server='browser'))
        with self.assertRaises(st.TestError):
            st.handle('start', BASE)
        with self.assertRaises(st.TestError):
            st.handle('stop', dict(id='stale'))
        st.handle('stop', reply)
        st.handle('clear', {})
        self.assertEqual(st.handle('status', {})['history'], [])
