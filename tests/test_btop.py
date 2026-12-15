from importlib.machinery import SourceFileLoader
from importlib.util import module_from_spec, spec_from_loader
from pathlib import Path
import signal
import tempfile
import unittest
from unittest.mock import patch

loader = SourceFileLoader('btop', 'luci-app-btop/root/usr/libexec/rpcd/ccc.btop')
monitor = module_from_spec(spec_from_loader(loader.name, loader))
loader.exec_module(monitor)


class Monitor(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        monitor.PROC = Path(tmp.name)
        monitor.SYS = monitor.PROC/'sys'
        (monitor.PROC/'413').mkdir()
        self.stat()

    def stat(self, name='worker ) #1', flags=0):
        tail = ['S', 1, 1, 1, 0, 0, flags, 0, 0, 0, 0, 25, 11, 0, 0, 0, 0, 1, 0, 4242, 0, 300]
        (monitor.PROC/'413/stat').write_text('413 ('+name+') '+' '.join(map(str, tail)))

    def test_snapshot(self):
        (monitor.SYS/'block/sda').mkdir(parents=True)
        (monitor.PROC/'net').mkdir()
        (monitor.PROC/'net/dev').write_text('head\nhead\neth0: 10 1 0 0 0 0 0 0 20 0 0 0 0 0 0 0\n')
        (monitor.PROC/'stat').write_text('cpu 10 2 3 40 5 6 7 8 99 99\n')
        (monitor.PROC/'meminfo').write_text('MemTotal: 100 kB\nMemAvailable: 20 kB\n')
        (monitor.PROC/'uptime').write_text('200.8 810.4\n')
        (monitor.PROC/'diskstats').write_text('8 0 sda 1 0 50 0 1 0 40 0\n8 1 sda1 1 0 50 0 1 0 40 0\n')
        result = monitor.snapshot()
        self.assertEqual(result['cpu']['cpu'], [81, 45])
        self.assertEqual(result['net'], {'eth0': [10, 20]})
        self.assertEqual(result['disk'], {'sda': [25600, 20480]})
        self.assertEqual(result['memory']['MemAvailable'], 20480)
        task = result['processes'][0]
        self.assertEqual(task['ticks'], 36)
        self.assertEqual(task['ppid'], 1)
        self.assertEqual(task['rss'], monitor.PAGE*300)
        self.assertEqual(task['name'], 'worker ) #1')
        self.assertNotIn('cmdline', task)

    def test_disks_and_wan(self):
        with patch.object(monitor.subprocess, 'check_output', return_value=b'{"l3_device":"pppoe-wan","device":"eth0"}'):
            self.assertEqual(monitor.wan_device(['eth0','pppoe-wan']), 'pppoe-wan')
            self.assertEqual(monitor.wan_device(['eth0']), 'eth0')
        (monitor.SYS/'dev/block').mkdir(parents=True)
        for disk, part, dev in [('sda','sda1','8:1'),('nvme0n1','nvme0n1p2','259:2')]:
            path = monitor.SYS/'block'/disk
            (path/part).mkdir(parents=True)
            (path/'size').write_text('2048')
            (monitor.SYS/'dev/block'/dev).symlink_to(path/part)
        (monitor.PROC/'self').mkdir()
        (monitor.PROC/'self/mountinfo').write_text(
            '1 0 8:1 / /data rw - ext4 /dev/sda1 rw\n2 0 8:1 / /alias rw - ext4 /dev/sda1 rw\n'
            '3 0 259:2 / / rw - ext4 /dev/root rw\n')
        with patch.object(monitor.shutil, 'disk_usage') as usage:
            usage.return_value.used, usage.return_value.total = 24, 100
            space = monitor.disk_space(['sda','nvme0n1'])
            self.assertEqual(usage.call_count,2)
            self.assertEqual(space['sda']['size'], 1048576)
            self.assertEqual(space['sda']['volumes'][0]['name'],'sda1')
            self.assertTrue(space['nvme0n1']['volumes'][0]['root'])

    def test_identity_and_protection(self):
        with patch.object(monitor, 'CAN_SIGNAL', True), \
             patch.object(monitor.os, 'pidfd_open', return_value=42, create=True) as pin, \
             patch.object(monitor.os, 'close'), \
             patch.object(monitor.signal, 'pidfd_send_signal', create=True) as send:
            for pid in [1, 0, -1, True, '413']:
                self.assertIn('error', monitor.terminate(pid, '4242', 'worker ) #1'))
            pin.assert_not_called()
            self.assertIn('error', monitor.terminate(413, '4241', 'worker ) #1'))
            self.assertIn('error', monitor.terminate(413, '4242', 'other'))
            for name, flags in [('rpcd', 0), ('kworker', 0x200000)]:
                self.stat(name, flags)
                self.assertIn('error', monitor.terminate(413, '4242', name))
            send.assert_not_called()
            self.stat()
            self.assertTrue(monitor.terminate(413, '4242', 'worker ) #1')['ok'])
            send.assert_called_once_with(42, signal.SIGTERM)
