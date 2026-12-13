"""GPT, ext4 geometry, and bounded, overlap-safe movement. All offsets are 512-byte LBAs."""
import hashlib
import os
import struct
import uuid
import zlib

S = 512
M = 1 << 20
SPM = M // S


def need(ok, message):
    if not ok:
        raise ValueError(message)


def read(fd, size, pos):
    data = os.pread(fd, size, pos)
    need(len(data) == size, '磁盘读取不完整')
    return data


def write(fd, data, pos):
    need(os.pwrite(fd, data, pos) == len(data), '磁盘写入不完整')


def gpt(fd, sectors):
    need(68 < sectors < 2**54, '容量异常')
    mbr = read(fd, S, 0)
    need(mbr[510:] == b'\x55\xaa' and mbr[450] == 238 and
         not any(mbr[i] for i in (466, 482, 498)), '仅支持保护 MBR 的 GPT')
    heads = []
    tables = []
    for here, other, base in [(1, sectors-1, 2), (sectors-1, 1, sectors-33)]:
        h = bytearray(read(fd, S, here*S))
        sig, version, length, crc, _, a, b, low, high, guid, lba, count, width, check = struct.unpack_from(
            '<8sIIIIQQQQ16sQIII', h)
        struct.pack_into('<I', h, 16, 0)
        need(sig == b'EFI PART' and version == 65536 and length == 92 and
             zlib.crc32(h[:92]) == crc and (a,b,low,lba,count,width) == (here,other,34,base,128,128)
             and high == sectors-34 and any(guid), 'GPT 头或磁盘末端异常')
        struct.pack_into('<I', h, 16, crc)
        table = read(fd, 32*S, base*S)
        need(zlib.crc32(table) == check, 'GPT 分区数组校验失败')
        heads.append(h)
        tables.append(table)
    need(tables[0] == tables[1] and heads[0][40:72] == heads[1][40:72], '主备 GPT 不一致')
    parts = {}
    ids = set()
    for i in range(128):
        kind, uid, start, last = struct.unpack_from('<16s16sQQ', table, 128*i)
        if not any(kind):
            continue
        need(any(uid) and uid not in ids and low <= start <= last <= high, '无效分区记录')
        ids.add(uid)
        parts[i+1] = (start,last+1)
    need(set(parts) in ({1,2,3}, {1,2,3,128}), '仅支持 EFI、根分区和一个数据分区')
    if 128 in parts:
        need(parts[128] == (34,parts[1][0]), '引导保留区不匹配')
    need(parts[1][1] == parts[2][0] and parts[2][1] <= parts[3][0], '系统分区不连续或存在重叠')
    return heads, table, parts


def identity(heads, table):
    return hashlib.sha256(heads[0] + table + heads[1]).hexdigest()


def commit(fd, n, fingerprint, start, end):
    heads, table, parts = gpt(fd, n)
    need(identity(heads, table) == fingerprint, 'GPT 已改变')
    need(parts[2][1] <= start < end <= n-33, '数据分区越界')
    updated = bytearray(table)
    struct.pack_into('<QQ', updated, 2*128+32, start, end-1)
    for h in reversed(heads):
        struct.pack_into('<I', h, 88, zlib.crc32(updated))
        struct.pack_into('<I', h, 16, 0)
        struct.pack_into('<I', h, 16, zlib.crc32(h[:92]))
        here = struct.unpack_from('<Q', h, 24)[0]
        base = struct.unpack_from('<Q', h, 72)[0]
        write(fd, updated, base*S)
        write(fd, h, here*S)
        os.fsync(fd)
        need(read(fd, len(updated), base*S) == updated and read(fd, S, here*S) == h, 'GPT 回读失败')
    need(gpt(fd, n)[1] == updated, '新分区表校验失败')


def ext4(fd, offset=0):
    b = read(fd, 1024, offset+1024)
    u32 = lambda i: struct.unpack_from('<I', b, i)[0]
    flags = u32(96)
    need(b[56:58] == b'\x53\xef' and flags & 64 and not flags & (8 | 0x10000)
         and not (u32(100) & 0x200) and u32(24) <= 2 and any(b[104:120]), '只支持普通 ext4')
    bs = 1024 << u32(24)
    blocks = u32(4) + ((u32(336) << 32) if flags & 128 else 0)
    free = u32(12) + ((u32(344) << 32) if flags & 128 else 0)
    need(0 <= free < blocks, 'ext4 容量无效')
    return dict(uuid=str(uuid.UUID(bytes=b[104:120])), bytes=blocks*bs, used=(blocks-free)*bs)


def plan(info, efi, root, gap, size):
    for v, low, high in ((efi,32,1024),(root,512,32768),(gap,0,1048576),(size,0,2**31-1)):
        need(type(v) is int and low <= v <= high, '分区参数超出范围')
    old, limit = info['start'], info['last']
    first = max(info['systemEnd'], info['efiStart']+(efi+root)*SPM)
    start = ((first+SPM-1)//SPM + gap)*SPM
    end = start+size*SPM if size else limit
    need(start < end <= limit, '可用连续空间不足')
    capacity = (end-start)*S
    need(capacity >= 64*M and capacity > info['used']+16*M, '数据量超过目标容量或余量不足')
    need((start,end) != (old,info['end']) or info['bytes']+M <= capacity, '当前已符合目标')
    spec = dict(start=start, end=end, capacity=capacity, shift=start-old,
                efi=efi, root=root, gap=gap, size=size)
    bound = (info['disk'],info['gpt'],info['uuid'],info['bytes'],start,end,efi,root,gap,size)
    spec['token'] = hashlib.sha256(repr(bound).encode()).hexdigest()
    return spec


def move(fd, src, dst, length, low, high, progress):
    """Bound each chunk by the shift. Flush and read back before marking a checkpoint."""
    need(length > 0 and min(src,dst) >= low and max(src,dst)+length <= high, '搬移范围越界')
    if src == dst:
        return
    chunk = min(8*M, abs(src-dst))
    done = 0
    checkpoint = 0
    while done < length:
        count = min(chunk,length-done)
        offset = length-done-count if dst > src else done
        data = read(fd,count,src+offset)
        write(fd,data,dst+offset)
        need(read(fd,count,dst+offset) == data, '数据回读不一致')
        done += count
        if done == length or done-checkpoint >= min(abs(src-dst),256*M):
            os.fsync(fd)
            progress(done, length)
            checkpoint = done
