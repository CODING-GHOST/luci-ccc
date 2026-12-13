"""Local maintenance worker. Never accept device names or command lines from clients."""
import ctypes
import fcntl
import hmac
import json
import os
from pathlib import Path
import re
import shutil
import subprocess as sp
import sys
import tempfile
import time

sys.path.insert(0, str(Path(__file__).resolve().parent))
from storage import S, M, commit, ext4, gpt, identity, move, need, plan, read

BASE = Path('/etc/partition-manager')
STATE = BASE/'state.json'
SYS = Path('/sys/class/block')
BOOT = Path('/proc/sys/kernel/random/boot_id')
PARAMS = ('efi','root','gap','size')
os.umask(0o077)


def save(path, data):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    os.replace(f.name,path)
    fd = os.open(path.parent, os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def state():
    return json.loads(STATE.read_text()) if STATE.exists() else dict(phase='idle')


def report(phase, text, **extra):
    save(STATE, json.dumps(dict(phase=phase, message=text, **extra)).encode())


def mounts():
    return [s.split() for s in Path('/proc/self/mountinfo').read_text().splitlines()]


def inspect():
    roots = {Path('/sys/dev/block',r[2]).resolve() for r in mounts() if r[4] in ('/','/rom')}
    roots = [r for r in roots if (r/'partition').exists() and (r/'partition').read_text().strip()=='2']
    need(len(roots)==1, '不能唯一确定系统盘 p2')
    disk = roots[0].parent.name
    need(re.fullmatch(r'(?:sd[a-z]+|vd[a-z]+|nvme[0-9]+n[0-9]+|mmcblk[0-9]+)',disk), '不支持的系统盘')
    prefix = disk + ('p' if disk[-1].isdigit() else '')
    n = int((SYS/disk/'size').read_text())
    need(int((SYS/disk/'queue/logical_block_size').read_text())==512, '仅支持 512 字节逻辑扇区')
    with open('/dev/'+disk,'rb',buffering=0) as dev:
        heads, table, parts = gpt(dev.fileno(), n)
    for number, (start,end) in parts.items():
        node = SYS/(prefix+str(number))
        need(node.exists() and node.resolve().parent == roots[0].parent and
             int((node/'start').read_text())==start and int((node/'size').read_text())==end-start,
             '内核分区和 GPT 不一致，请核查后重启')
    name = prefix+'3'
    node = SYS/name
    devno = (node/'dev').read_text().strip()
    need(not list((node/'holders').iterdir()) and not int((node/'ro').read_text()), '分区只读或被设备映射占用')
    rows = mounts()
    mounted = [r for r in rows if r[2]==devno]
    need(len(mounted)<=1, '数据分区有多个挂载点')
    path = ''
    if mounted:
        row = mounted[0]
        path = row[4]
        need(row[3]=='/' and row[row.index('-')+1]=='ext4' and
             re.fullmatch(r'/(mnt|media)/[^\\]+',path) and
             not any(r[4].startswith(path+'/') for r in rows), '存在嵌套挂载或非普通数据挂载')
    with open('/dev/'+name,'rb',buffering=0) as dev:
        fs = ext4(dev.fileno())
    start,end = parts[3]
    need(fs['bytes'] <= (end-start)*S, '文件系统超过分区边界')
    return dict(disk=disk, part=name, mount=path, sectors=n, last=n-33,
                efiStart=parts[1][0], rootStart=parts[2][0], systemEnd=parts[2][1],
                start=start, end=end, gpt=identity(heads,table), **fs)


def authenticate(password):
    need(type(password) is str and 0<len(password)<=512 and '\0' not in password, '请输入 root 密码')
    with open('/etc/shadow') as f:
        value = next(s.split(':')[1] for s in f if s.startswith('root:'))
    need(value.startswith('$'), 'root 密码未设置或已锁定')
    crypt = ctypes.CDLL(None).crypt
    crypt.argtypes = (ctypes.c_char_p,ctypes.c_char_p)
    crypt.restype = ctypes.c_char_p
    if not hmac.compare_digest(crypt(password.encode(),value.encode()) or b'',value.encode()):
        time.sleep(2)
        raise ValueError('root 验证失败')


def command(args, allowed=(0,)):
    result = sp.run(args, stdin=sp.DEVNULL, stdout=sp.PIPE, stderr=sp.STDOUT,
                    env=dict(PATH='/usr/sbin:/usr/bin:/sbin:/bin',LC_ALL='C'))
    if result.returncode not in allowed:
        tool=Path(args[3] if Path(args[0]).name=='ld' else args[0]).name
        if BASE.exists():
            save(BASE/'last-error.log', result.stdout[-4096:])
        raise ValueError(tool+' 执行失败，退出码 '+str(result.returncode))
    return result.stdout.decode(errors='replace')


def ram_tools(directory):
    """Run tools with their musl loader and dependency closure staged in tmpfs."""
    need(any(r[4]=='/tmp' and r[r.index('-')+1]=='tmpfs' for r in mounts()), '/tmp 必须是 tmpfs')
    need(shutil.disk_usage(directory).free >= 64*M, '临时内存空间不足')
    loader = Path('/lib/ld-musl-x86_64.so.1')
    need(loader.exists(),'仅支持 x86-64 musl')
    shutil.copyfile(loader, directory/'ld')
    (directory/'ld').chmod(0o700)
    result = {}
    for tool in ['e2fsck','resize2fs']:
        binary = shutil.which(tool)
        need(binary, '缺少 '+tool)
        deps = command([str(loader),'--list',binary])
        for dep in re.findall(r'=> (/[^ ]+)',deps):
            shutil.copyfile(dep, directory/Path(dep).name)
        shutil.copyfile(binary, directory/tool)
        (directory/tool).chmod(0o700)
        result[tool]=[str(directory/'ld'),'--library-path',str(directory),str(directory/tool)]
        command(result[tool]+['-V'],(0,1))
    return result


def check_fs(tools, dev):
    command(tools['e2fsck']+['-f','-n',dev])


def update(info, spec, tools, journal, progress):
    dev = '/dev/'+info['part']
    disk = '/dev/'+info['disk']
    check_fs(tools,dev)
    if info['bytes'] > spec['capacity']:
        journal('shrink','离线缩小 ext4')
        # resize2fs requires a recorded successful offline check, not just a read-only pass.
        command(tools['e2fsck']+['-f','-p',dev])
        command(tools['resize2fs']+[dev,str(spec['capacity']//M)+'M'])
        check_fs(tools,dev)
    part = os.open(dev,os.O_RDWR | os.O_EXCL | os.O_NOFOLLOW)
    try:
        fcntl.ioctl(part,0x1261)  # BLKFLSBUF: invalidate the partition mapping before whole-disk I/O
        fs = ext4(part)
        need(fs['uuid']==info['uuid'] and fs['bytes']<=spec['capacity'], '缩容结果不符')
        with open(disk,'r+b',buffering=0) as raw:
            fd=raw.fileno()
            heads,table,parts=gpt(fd, info['sectors'])
            need(identity(heads,table)==info['gpt'], '磁盘已变更')
            src,dst=info['start']*S,spec['start']*S
            if hasattr(os,'posix_fadvise'):
                os.posix_fadvise(fd,src,fs['bytes'],os.POSIX_FADV_DONTNEED)
            need(ext4(fd,src)==fs, '磁盘视图尚未同步')
            journal('move','搬移并回读数据块')
            move(fd,src,dst,fs['bytes'],parts[2][1]*S,info['last']*S,progress)
            need(ext4(fd,dst)==fs, '新位置 ext4 校验失败')
            journal('commit','更新并核对主备 GPT')
            commit(fd,info['sectors'],info['gpt'],spec['start'],spec['end'])
        return part
    except BaseException:
        os.close(part)
        raise


def run(job):
    info,spec = job['info'],job['spec']
    stopped=[]
    unmounted=False
    dirty=False
    def journal(phase,message):
        nonlocal dirty
        dirty=True
        report(phase,message,job=job)
    def progress(done,length):
        save(BASE/'progress.json',json.dumps(dict(done=done,total=length)).encode())
    try:
        current=inspect()
        need(plan(current,*(spec[k] for k in PARAMS))==spec and info['mount']==current['mount'], '计划已失效')
        need(not Path('/tmp/sysupgrade').exists(),'已存在升级操作')
        with tempfile.TemporaryDirectory(dir='/tmp',prefix='pm-') as path:
            tools=ram_tools(Path(path))
            with open('/dev/'+info['disk'],'rb',buffering=0) as d:
                save(BASE/'before.gpt',read(d.fileno(),34*S,0)+read(d.fileno(),33*S,(info['sectors']-33)*S))
            report('prepare','暂停存储服务并检查 ext4',job=job)
            if info['mount']:
                for service in ('samba4','ksmbd','nfsd','minidlna','transmission','aria2','dockerd'):
                    script='/etc/init.d/'+service
                    if Path(script).exists() and sp.run([script,'running'],stdout=sp.DEVNULL).returncode==0:
                        command([script,'stop'])
                        stopped.append(script)
                os.sync()
                command(['umount',info['mount']])
                unmounted=True
            current=inspect()
            need(not current['mount'] and plan(current,*(spec[k] for k in PARAMS))==spec,'分区被占用或已变化')
            part=update(info,spec,tools,journal,progress)
            # Keep the old kernel device exclusively claimed until reboot.
            report('reboot','GPT 已验证，正在重启',job=job)
            os.sync()
            command(['/sbin/reboot'])
            time.sleep(90)
            os.close(part)
            raise ValueError('重启未完成，请检查后手动重启')
    except Exception as exc:
        if not dirty:
            if unmounted:
                sp.run(['mount','-t','ext4','/dev/'+info['part'],info['mount']])
            for script in reversed(stopped):
                sp.run([script,'start'])
        report('blocked' if dirty else 'failed',str(exc),job=job)


def finish():
    saved=state()
    if saved['phase']!='reboot':
        return
    job=saved['job']
    if job['boot']==BOOT.read_text():
        return
    try:
        info=inspect()
        spec=job['spec']
        need(info['uuid']==job['info']['uuid'] and info['disk']==job['info']['disk']
             and (info['start'],info['end'])==(spec['start'],spec['end']), '重启后的分区与计划不一致')
        dev='/dev/'+info['part']
        if not info['mount']:
            check_fs({'e2fsck':['e2fsck']},dev)
        if info['bytes']+4096<=spec['capacity']:
            command(['resize2fs',dev])
        info=inspect()
        need(0<=spec['capacity']-info['bytes']<4096,'文件系统容量核对失败')
        report('done','分区边界、UUID 和容量校验完成',job=job)
    except Exception as exc:
        report('blocked',str(exc),job=job)


def handle(method,args):
    if method=='status':
        saved=state()
        if saved['phase']=='move' and (BASE/'progress.json').exists():
            saved.update(json.loads((BASE/'progress.json').read_text()))
        return saved
    if method=='inspect':
        return inspect()
    need(method in ('preview','start'),'未知方法')
    info=inspect()
    spec=plan(info,*(args.get(k) for k in PARAMS))
    if method=='preview':
        return dict(info=info,spec=spec)
    need(args.get('confirm') is True and args.get('token')==spec['token'],'请重新预览并确认风险')
    authenticate(args.get('password'))
    BASE.mkdir(mode=0o700,exist_ok=True)
    lock=os.open(BASE/'lock',os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600)
    try:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        need(state()['phase'] in ('idle','done','failed'),'已有任务或待人工检查的异常')
        job=dict(info=info,spec=spec,boot=BOOT.read_text())
        (BASE/'progress.json').unlink(missing_ok=True)
        report('queued','任务已提交',job=job)
        try:
            sp.Popen([sys.executable,'-I',__file__,'worker'],start_new_session=True,pass_fds=(lock,),
                     cwd='/',stdin=sp.DEVNULL,stdout=sp.DEVNULL,stderr=sp.DEVNULL)
        except Exception:
            report('failed','无法启动后台任务')
            raise
    finally:
        os.close(lock)
    return dict(ok=True)


if __name__=='__main__':
    if sys.argv[1:]==['worker'] and state()['phase']=='queued':
        run(state()['job'])
    elif sys.argv[1:]==['finish']:
        finish()
