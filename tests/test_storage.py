import hashlib
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import zlib

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'luci-app-partition-manager/root/usr/lib/partition-manager'))
import storage as s
import manager

N=384*2048
START=80*2048


def fixture(fd):
    m=bytearray(512)
    m[450]=238
    m[510:]=b'\x55\xaa'
    os.ftruncate(fd,N*512)
    s.write(fd,m,0)
    t=bytearray(16384)
    for number,a,b in [(1,512,66048),(2,66048,START),(3,START,N-33),(128,34,512)]:
        struct.pack_into('<16s16sQQ',t,128*(number-1),b'linux',bytes([number]),a,b-1)
    for a,b,base in [(1,N-1,2),(N-1,1,N-33)]:
        h=bytearray(512)
        struct.pack_into('<8sIIIIQQQQ16sQIII',h,0,b'EFI PART',65536,92,0,0,a,b,34,N-34,b'disk',base,128,128,zlib.crc32(t))
        struct.pack_into('<I',h,16,zlib.crc32(h[:92]))
        s.write(fd,t,base*512)
        s.write(fd,h,a*512)


class TestStorage(unittest.TestCase):
    def setUp(self):
        d=tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.path=Path(d.name)
        fd=os.open(self.path/'disk',os.O_RDWR|os.O_CREAT,0o600)
        self.addCleanup(os.close,fd)
        self.fd=fd
        fixture(fd)

    def test_layout(self):
        info=dict(disk='vdX',start=4261888,end=24000000,last=25000000,efiStart=512,
                  systemEnd=4260352,used=150*s.M,bytes=5000*s.M,gpt='one',uuid='test')
        p=s.plan(info,128,4096,4096,0)
        self.assertEqual(p['start'],8321*2048)
        self.assertEqual(p['end'],info['last'])
        self.assertNotEqual(p['token'],s.plan(dict(info,gpt='two'),128,4096,4096,0)['token'])
        for values in [(128,4096,-1,0),(128,'4096',1,0),(32,512,0,10),(128,4096,4096,50000)]:
            with self.assertRaises(ValueError):
                s.plan(info,*values)

    def test_gpt(self):
        h,t,parts=s.gpt(self.fd,N)
        with self.assertRaises(ValueError):
            s.commit(self.fd,N,'stale',START+2048,N-33)
        with self.assertRaises(ValueError):
            s.commit(self.fd,N,s.identity(h,t),START-1,N-33)
        s.commit(self.fd,N,s.identity(h,t),START+2048,N-33)
        after,new,checked=s.gpt(self.fd,N)
        self.assertEqual(new[:288]+new[304:],t[:288]+t[304:])
        self.assertEqual(checked[3],(START+2048,N-33))
        os.pwrite(self.fd,b'BAD',(N-1)*512)
        with self.assertRaises(ValueError):
            s.gpt(self.fd,N)

    def test_overlap(self):
        a=START*512
        b=a+1024*1024
        sample=os.urandom(5*s.M+512)
        s.write(self.fd,sample,a)
        for src,dst in [(a,b),(b,a)]:
            steps=[]
            s.move(self.fd,src,dst,len(sample),a,N*512,lambda n,_:steps.append(n))
            self.assertEqual(steps[-1],len(sample))
            self.assertEqual(s.read(self.fd,len(sample),dst),sample)
        with self.assertRaises(ValueError):
            s.move(self.fd,a,a-512,len(sample),a,N*512,None)

    def test_auth_gate(self):
        with patch.object(manager,'inspect',return_value={}), patch.object(manager,'plan',return_value={'token':'x'}), patch.object(manager.sp,'Popen') as proc:
            for arg in [{},{'confirm':True,'token':'old'},{'confirm':True,'token':'x','password':''}]:
                with self.assertRaises(ValueError):
                    manager.handle('start',arg)
            proc.assert_not_called()

    @unittest.skipUnless(all(shutil.which(x) for x in ('mke2fs','resize2fs','e2fsck','debugfs')),'install e2fsprogs')
    def test_real_ext4(self):
        image=self.path/'fs'
        src=self.path/'contents'
        src.mkdir()
        sample=os.urandom(3*s.M)
        (src/'data').write_bytes(sample)
        def run(*args):
            subprocess.run(args,check=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
        run('mke2fs','-q','-t','ext4','-F','-b','4096','-O','extent,64bit','-d',src,image,'160M')
        run('e2fsck','-fp',image)
        run('resize2fs',image,'96M')
        with image.open('rb') as f:
            fs=s.ext4(f.fileno())
            a=START*512
            b=a+16*s.M
            s.write(self.fd,f.read(),a)
        s.move(self.fd,a,b,fs['bytes'],a,(N-33)*512,lambda *_:None)
        self.assertEqual(s.ext4(self.fd,b),fs)
        with image.open('wb') as f:
            f.write(s.read(self.fd,fs['bytes'],b))
            f.truncate(128*s.M)
        run('e2fsck','-fp',image)
        run('resize2fs',image)
        run('e2fsck','-fn',image)
        run('debugfs','-R','dump /data '+str(self.path/'extracted'),image)
        self.assertEqual(hashlib.sha256(sample).digest(),hashlib.sha256((self.path/'extracted').read_bytes()).digest())


if __name__=='__main__':
    unittest.main()
