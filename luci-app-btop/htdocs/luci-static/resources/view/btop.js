'use strict';
'require view';
'require rpc';
'require ui';
'require poll';
'require dom';

const snapshot = rpc.declare({object: 'ccc.btop', method: 'snapshot'});
const terminate = rpc.declare({object: 'ccc.btop', method: 'terminate', params: ['pid', 'start', 'name']});
const repo = 'https://github.com/CODING-GHOST/luci-ccc';
const txt = value => document.createTextNode(String(value));
const link = (path, label) => E('a', {href: repo + path, target: '_blank', rel: 'noopener noreferrer'}, label);
const label = (s, cls = '') => E('span', {class: cls}, [txt(s)]);
const button = (s, fn) => E('button', {type:'button', class:'btn cbi-button', click:fn}, [txt(s)]);
const select = (title, change) => E('select', {'aria-label':title, class:'cbi-input-select', change});
const pct = n => n == null ? '—' : n.toFixed(1) + '%';
const ratio = (a,b) => b > 0 ? Math.min(100, Math.max(0, a * 100 / b)) : null;
function bytes(n) {
    if (n == null) return '—';
    const i = Math.min(4, Math.floor(Math.log2(Math.max(n,1))/10));
    return (n / 1024 ** i).toFixed(i ? 1 : 0) + ' ' + ['B','KiB','MiB','GiB','TiB'][i];
}

function measure(data, before) {
    const dt = data.time - before?.time;
    const valid = dt > 0 && dt < 60;
    const cpu = {}, net = {}, disk = {};
    for (const [key, [total,idle]] of Object.entries(data.cpu)) {
        const old = before?.cpu[key];
        const delta = total - old?.[0];
        cpu[key] = valid && old ? ratio(delta - idle + old[1], delta) : null;
    }
    for (const [kind, out] of [['net',net],['disk',disk]]) {
        for (const [name, counters] of Object.entries(data[kind])) {
            const old = before?.[kind][name];
            out[name] = counters.map((n,i) => valid && old && n >= old[i] ? (n-old[i])/dt : null);
        }
    }
    const prior = new Map(before?.processes.map(p => [p.pid,p]));
    const tasks = data.processes.map(p => {
        const old = prior.get(p.pid);
        const cpu = valid && old?.start === p.start && p.ticks >= old.ticks ?
            (p.ticks-old.ticks)*100/(dt*data.hz) : null;
        return {...p,cpu};
    });
    return {cpu, net, disk, tasks};
}

const storageKey = 'luci-ccc.btop.interfaces';
function savedInterfaces() {
    try {
        const saved = JSON.parse(localStorage.getItem(storageKey));
        if (Array.isArray(saved)) return [...new Set(saved.filter(n => typeof n === 'string' && /^[\w.:-]{1,15}$/.test(n)))];
    } catch {}
    return [];
}

// Input is already sorted. Keep that order within sibling groups.
function processTree(tasks, query, folded) {
    const byPid = new Map(tasks.map(p => [p.pid,p]));
    const visible = new Set(), children = new Map();
    for (const task of tasks) {
        if (query && !query(task)) continue;
        for (let p=task; p && !visible.has(p.pid); p=byPid.get(p.ppid)) visible.add(p.pid);
    }
    for (const p of tasks) {
        if (!visible.has(p.pid)) continue;
        const parent = visible.has(p.ppid) ? p.ppid : 0;
        if (!children.has(parent)) children.set(parent,[]);
        children.get(parent).push(p);
    }
    const rows = [], stack = [];
    function push(parent,depth) {
        const group = children.get(parent) || [];
        for (let i=group.length-1;i>=0;i--) stack.push({p:group[i],depth,last:i===group.length-1});
    }
    push(0,0);
    while (stack.length) {
        const {p,depth,last} = stack.pop();
        const key = p.pid+':'+p.start, closed = !query && folded.has(key);
        rows.push({...p,depth,last,key,closed,branch:children.has(p.pid)});
        if (!closed) push(p.pid,depth+1);
    }
    return rows;
}

const processRowHeight = 40;
const css = [
    '.ccc-btop{--mint:#48dfbb;--blue:#74baff;--amber:#f5c675;--muted:#a8bacd;--line:#304159;color:#ebf3ff;background:#101a29;border-radius:12px;padding:16px;font:14px/1.55 system-ui,sans-serif;font-variant-numeric:tabular-nums}',
    '.ccc-btop *{box-sizing:border-box}.ccc-btop .bar{display:flex;align-items:center;flex-wrap:wrap;gap:8px 14px;justify-content:space-between}',
    '.ccc-btop .cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:12px 0}',
    '.ccc-btop .box{min-width:0;padding:14px;background:#172438;border:1px solid var(--line);border-radius:9px}',
    '.ccc-btop .title{font-size:16px;font-weight:650;color:#ebf3ff}.ccc-btop .muted{font-size:12px;color:var(--muted)}',
    '.ccc-btop .big{font:600 25px/1.5 ui-monospace,monospace}.ccc-btop .mint{color:var(--mint)}.ccc-btop .blue{color:var(--blue)}.ccc-btop .hot{color:var(--amber)}',
    '.ccc-btop svg{width:100%;height:78px;display:block;margin:8px 0;background:repeating-linear-gradient(0deg,#30415975 0 1px,transparent 1px 25%)}',
    '.ccc-btop .cores{display:grid;grid-template-columns:repeat(auto-fit,minmax(102px,1fr));gap:5px 12px}',
    '.ccc-btop .cores .bar{gap:2px}.ccc-btop .track{display:block;height:5px;background:#304159;border-radius:4px;overflow:hidden;margin:4px 0}.ccc-btop .track i{display:block;height:100%;background:currentColor}',
    '.ccc-btop .btn,.ccc-btop select,.ccc-btop input{font:inherit!important;background:#1f3249!important;color:#ecf5ff!important;border:1px solid #405573!important;border-radius:6px!important;min-width:0!important;width:auto!important;max-width:100%;height:auto!important;padding:4px 9px!important;margin:0!important;box-shadow:none!important}',
    '.ccc-btop .btn:hover{border-color:var(--mint)!important}.ccc-btop .btn:disabled{opacity:.5}.ccc-btop input::placeholder{color:#a8bacd}',
    '.ccc-btop table{margin:10px 0;width:100%;min-width:0;border-collapse:collapse;color:#ebf3ff;background:transparent!important}',
    '.ccc-btop table tr,.ccc-btop table td,.ccc-btop table th{background:transparent!important;color:inherit;border:none!important;text-align:right;vertical-align:middle;padding:6px!important;white-space:nowrap}',
    '.ccc-btop table td{border-top:1px solid var(--line)!important}.ccc-btop table tr:hover{background:#20334d!important}.ccc-btop table :is(td,th):nth-child(2){text-align:left}',
    '.ccc-btop table .btn{background:transparent!important;border:0!important;color:var(--blue)!important;padding:2px!important}.ccc-btop table td .btn{color:var(--amber)!important}',
    '.ccc-btop{container-type:inline-size}.ccc-btop .io{grid-template-columns:repeat(6,minmax(0,1fr));gap:9px}',
    '.ccc-btop .io .box{grid-column:span 3;padding:10px 12px}.ccc-btop .io .box:only-child{grid-column:1/-1}',
    '.ccc-btop .io svg{height:46px;margin:5px 0}.ccc-btop .io .bar{gap:3px 8px}.ccc-btop .io .title{font-size:14px}',
    '.ccc-btop .io .box .bar:first-child{min-height:29px;margin-bottom:3px}.ccc-btop .io .btn,.ccc-btop .io select{font-size:12px!important;padding:2px 6px!important}',
    '.ccc-btop .volume{display:grid;grid-template-columns:auto 1fr auto;align-items:center;gap:8px}.ccc-btop .volume .track{min-width:20px}',
    '.ccc-btop .tree-name{display:inline-flex;max-width:100%;align-items:center;gap:4px}.ccc-btop .tree-name .btn{color:var(--mint)!important}.ccc-btop .tree-name .muted{font-family:monospace}',
    '.ccc-btop table td:nth-child(2){white-space:normal;overflow-wrap:anywhere}.ccc-btop tbody tr{height:'+processRowHeight+'px}',
    '@container (max-width:620px){',
    '.ccc-btop table,.ccc-btop thead,.ccc-btop tbody{display:block}',
    '.ccc-btop table tr{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));height:auto;border-top:1px solid var(--line)!important}',
    '.ccc-btop table tr :is(td,th){min-width:0;text-align:left;white-space:normal;overflow-wrap:anywhere;border:none!important}',
    '.ccc-btop table td[colspan]{grid-column:1/-1}.ccc-btop .tree-name{padding-left:0!important}.ccc-btop table .btn{white-space:normal}',
    '}',
    '@container (min-width:660px){.ccc-btop .io .box.triple{grid-column:span 2}}',
    '@container (min-width:660px) and (max-width:939px){.ccc-btop .io .triple{padding:8px;font-size:12px}.ccc-btop .io .triple .muted{font-size:11px}}',
    '@container (max-width:659px){.ccc-btop .cards{grid-template-columns:1fr}.ccc-btop .io .box{grid-column:1/-1}.ccc-btop .box{padding:10px}}',
    '@media(max-width:850px){.ccc-btop{padding:8px}}'
].join('\n');

function chart(series, limit, title) {
    const svg = (tag, props) => {
        const el = document.createElementNS('http://www.w3.org/2000/svg',tag);
        for (const [k,v] of Object.entries(props)) el.setAttribute(k,v);
        return el;
    };
    const root = svg('svg',{viewBox:'0 0 480 80',preserveAspectRatio:'none',role:'img','aria-label':title});
    const max = limit || Math.max(1,...series.flat());
    series.forEach((values,i) => {
        const color = i ? '#74baff' : '#48dfbb';
        let points = [];
        const flush = () => {
            if (!points.length) return;
            root.appendChild(svg('polygon',{points:[points[0][0]+',80',...points,points.at(-1)[0]+',80'].join(' '),fill:color,opacity:.1}));
            root.appendChild(svg('polyline',{points:points.join(' '),fill:'none',stroke:color,'stroke-width':2,'vector-effect':'non-scaling-stroke'}));
            const [cx,cy] = points.at(-1);
            root.appendChild(svg('circle',{cx,cy,r:2.5,fill:color}));
            points = [];
        };
        values.forEach((n,j) => {
            if (n == null) flush();
            else points.push([477-(values.length-1-j)*8,77-74*n/max]);
        });
        flush();
    });
    return root;
}

const bar = (...items) => E('div',{class:'bar'},items);
const box = (...children) => E('div',{class:'box'},children);
const meter = n => E('span',{class:'track'},[E('i',{class:n >= 85 ? 'hot' : 'mint',style:'width:'+(n || 0)+'%'})]);
const options = values => values.map(v => E('option',{value:String(v)},[txt(v)]));
const states = {R:'运行',S:'睡眠',D:'等待 I/O',T:'暂停',t:'跟踪',Z:'僵尸',I:'空闲',X:'退出'};

return view.extend({
    handleSave:null, handleSaveApply:null, handleReset:null,
    render() {
        const writable = L.hasViewPermission();
        const status = label('正在采样…','muted'), info = label('','muted');
        const cpu = E('div'), ram = E('div'), ioGrid = E('div',{class:'cards io'});
        const table = E('table'), count = label('','muted'), pageInfo = label('','muted');
        const history = [];
        let last, latest, paused = false, busy = false, interval = 2, next = 0;
        let sort = 'cpu', desc = true, page = 0;
        const minRows = 15;
        let size = minRows;
        const search = E('input',{type:'search',placeholder:'搜索进程名或 PID','aria-label':'搜索进程名或 PID',
            input:() => { page = 0; drawTable(); }});
        let extras = savedInterfaces(), treeMode = false, layout = '';
        const folded = new Set(), panels = [];
        const mode = select('进程视图',() => {
            treeMode = mode.value === 'tree';
            page = 0;
            drawTable();
        });
        dom.content(mode,[E('option',{value:'flat'},'平铺'),E('option',{value:'tree'},'进程树')]);
        const add = select('添加网络接口',() => {
            if (add.value) saveExtras([...extras,add.value]);
        });
        function saveExtras(names) {
            extras = [...new Set(names)];
            try {
                if (extras.length) localStorage.setItem(storageKey,JSON.stringify(extras));
                else localStorage.removeItem(storageKey);
            } catch {
                ui.addNotification(null,E('p',{},'浏览器无法保存接口选择，本次页面内仍然有效。'),'warning');
            }
            drawMetrics();
        }
        function arrange(m) {
            const keys = Object.keys(m.net), disks = Object.keys(m.disk);
            const lan = keys.includes('br-lan') ? 'br-lan' : keys.includes('lan') ? 'lan' : 'br-lan';
            const wan = m.wan || 'wan';
            const fixed = [lan,wan];
            const signature = JSON.stringify([keys,disks,fixed,extras]);
            if (signature === layout) return;
            layout = signature;
            const available = keys.filter(n => !fixed.includes(n) && !extras.includes(n));
            dom.content(add,[E('option',{value:''},'＋ 添加网络接口'),...options(available)]);
            add.value = '';
            add.disabled = !available.length;
            panels.length = 0;
            const cards = [];
            function panel(kind,key,header) {
                const el = E('div');
                panels.push({kind,key,el});
                cards.push(E('div',{class:'box'},[header,el]));
            }
            panel('net',lan,bar(label('LAN · '+lan,'title')));
            panel('net',wan,bar(label('WAN · '+wan,'title')));
            for (const key of extras) {
                if (fixed.includes(key)) continue;
                const picker = select('切换网络接口 '+key,() => saveExtras(extras.map(n=>n===key?picker.value:n)));
                dom.content(picker,options([key,...available]));
                picker.value = key;
                panel('net',key,bar(label('网络','title'),picker,button('移除',() => saveExtras(extras.filter(n=>n!==key)))));
            }
            const netCount = cards.length;
            for (const key of disks)
                panel('disk',key,bar(label('磁盘 · '+key,'title'),label(bytes(m.space?.[key]?.size),'muted')));
            // Keep pairs together. Put three adjacent cards on one row for odd counts.
            if (cards.length%2) {
                const start = netCount%2 ? netCount-3 : cards.length-3;
                for (const card of cards.slice(start,start+3)) card.className = 'box triple';
            }
            dom.content(ioGrid,cards);
        }
        const pause = button('暂停',() => {
            paused = !paused;
            pause.textContent = paused ? '继续' : '暂停';
            if (paused) status.textContent = '已暂停';
            else { last = null; refresh(); }
        });
        const speed = select('刷新间隔',() => { interval = +speed.value; next = 0; });
        dom.content(speed,[1,2,5,10].map(v => E('option',{value:String(v)},v+' 秒')));
        speed.value = '2';
        const prev = button('上一页',() => { page--; drawTable(); });
        const forward = button('下一页',() => { page++; drawTable(); });
        const pager = bar(label('点击列名排序 · 单核满载为 100%','muted'),bar(prev,pageInfo,forward));
        // Measure from the page origin so scrolling never changes the current page size.
        function fitProcesses() {
            const body = table.tBodies[0];
            if (!body || !body.rows.length || body.rows[0].cells.length === 1) return;
            // Leave space for the pager, panel padding and LuCI footer. Use the CSS
            // row minimum so wrapped names and a short last page cannot resize each other.
            const top = body.getBoundingClientRect().top + window.scrollY;
            const available = window.innerHeight - top - pager.offsetHeight - 90;
            const capacity = Math.max(minRows, Math.floor(available / processRowHeight));
            if (capacity !== size) {
                page = Math.floor(page * size / capacity);
                size = capacity;
                drawTable();
            }
        }
        if (typeof ResizeObserver !== 'undefined') {
            const observer = new ResizeObserver(() => {
                if (!table.isConnected) {
                    observer.disconnect();
                    window.removeEventListener('resize',fitProcesses);
                    return;
                }
                requestAnimationFrame(fitProcesses);
            });
            for (const el of [cpu,ioGrid,table,pager]) observer.observe(el);
            window.addEventListener('resize',fitProcesses);
        }
        function confirmExit(p) {
            const send = button('请求结束',async () => {
                send.disabled = true;
                try {
                    const r = await terminate(p.pid,p.start,p.name);
                    if (!r.ok) throw new Error(r.error || '请求失败');
                    ui.hideModal();
                    ui.addNotification(null,E('p',{},[txt('已向 '+p.name+' 发送 SIGTERM，进程可能稍后退出或由服务自动重启。')]),'info');
                    await refresh();
                } catch (e) {
                    ui.hideModal();
                    ui.addNotification(null,E('p',{},[txt(e.message)]),'error');
                }
            });
            ui.showModal('结束进程',[
                E('p',{},[txt('向 '+p.name+'（PID '+p.pid+'）发送 SIGTERM？这可能中断连接或导致未保存的数据丢失。')]),
                E('div',{class:'right'},[button('取消',() => ui.hideModal()),' ',send])
            ]);
        }
        function drawTable() {
            if (!latest) return;
            const q = search.value.trim().toLowerCase();
            const match = p => p.name.toLowerCase().includes(q) || String(p.pid).includes(q);
            const sorted = latest.tasks.slice().sort((a,b) => {
                const x = a[sort], y = b[sort];
                if (x == null || y == null) return Number(x == null)-Number(y == null) || a.pid-b.pid;
                return (desc ? -1 : 1)*(typeof x === 'string' ? x.localeCompare(y) : x-y) || a.pid-b.pid;
            });
            const rows = treeMode ? processTree(sorted,q ? match : null,folded) : sorted.filter(match);
            const headers = [['pid','PID'],['name','进程'],['state','状态'],['cpu','CPU'],['rss','内存 RSS']];
            const titles = headers.map(([key,title]) => E('th',{},[button(title+(key===sort ? desc?' ↓':' ↑':''),() => {
                desc = key===sort ? !desc : ['cpu','rss'].includes(key);
                sort = key; page = 0; drawTable();
            })]));
            if (writable) titles.push(E('th',{},'操作'));
            const pages = Math.max(1,Math.ceil(rows.length/size));
            page = Math.max(0,Math.min(page,pages-1));
            count.textContent = rows.length+' / '+latest.count+' 个进程'+(latest.tasks.length < latest.count?'（仅采样前 2048 个）':'');
            pageInfo.textContent = (page+1)+' / '+pages;
            prev.disabled = !page;
            forward.disabled = page+1>=pages;
            const body = rows.slice(page*size,(page+1)*size).map(p => {
                let name = txt(p.name);
                if (treeMode) {
                    const toggle = button(p.closed?'▶':'▼',() => {
                        if (p.closed) folded.delete(p.key);
                        else folded.add(p.key);
                        drawTable();
                    });
                    toggle.title = q ? '搜索期间自动展开' : p.closed ? '展开子进程' : '折叠子进程';
                    toggle.disabled = !!q;
                    name = E('span',{class:'tree-name',title:'父 PID '+p.ppid,
                        style:'padding-left:'+Math.min(12,Math.max(0,p.depth-1))*14+'px'},[
                        label(p.depth ? p.last?'└─':'├─' : '','muted'),p.branch ? toggle : txt(''),name
                    ]);
                }
                const cells = [txt(p.pid),name,label(states[p.state] || p.state,p.state==='R'?'mint':'muted'),
                    label(pct(p.cpu),p.cpu>=85?'hot':'mint'),txt(bytes(p.rss))];
                if (writable) cells.push(p.allowed ? button('结束',() => confirmExit(p)) : txt('—'));
                return E('tr',{},cells.map(c => E('td',{},[c])));
            });
            if (!body.length) body.push(E('tr',{},[E('td',{colspan:titles.length},'没有匹配的进程')]));
            dom.content(table,[E('thead',{},[E('tr',{},titles)]),E('tbody',{},body)]);
        }
        function drawMetrics() {
            if (!latest) return;
            const m = latest, mem = m.memory;
            const cores = Object.entries(m.cpu).filter(([name]) => name !== 'cpu');
            dom.content(cpu,[
                bar(label('CPU · '+cores.length+' 核','title'),label(m.temperature == null ? '' : m.temperature+' °C','hot')),
                bar(label(pct(m.cpu.cpu),'big mint'),label('负载 '+m.load.join(' / '),'muted')),
                chart([history.map(s => s.cpu)],100,'CPU 使用率'),
                E('div',{class:'cores'},cores.map(([key,n]) => E('div',{},[
                    bar(label(key.toUpperCase(),'muted'),label(pct(n))),meter(n)])))
            ]);
            const swap = mem.SwapTotal-mem.SwapFree;
            dom.content(ram,[
                bar(label('内存','title'),label('总计 '+bytes(mem.MemTotal),'muted')),
                bar(label(pct(m.used),'big mint'),label('可用 '+bytes(mem.MemAvailable),'muted')),
                chart([history.map(s => s.used)],100,'内存使用率'),
                bar(label('已用 '+bytes(mem.MemTotal-mem.MemAvailable)),label('缓存 '+bytes(mem.Cached),'muted')),
                meter(m.used),bar(label('交换空间','muted'),label(mem.SwapTotal ? bytes(swap)+' / '+bytes(mem.SwapTotal) : '未启用'))
            ]);
            arrange(m);
            for (const {el,kind,key} of panels) {
                const rates = m[kind][key], network = kind==='net';
                const names = network ? ['↓ 接收','↑ 发送'] : ['读取','写入'];
                const nodes = rates ? [
                    bar(...names.map((name,i) => label(name+' '+(rates[i]==null?'—':bytes(rates[i])+'/s'),i?'blue':'mint'))),
                    chart([0,1].map(i => history.map(s => s[kind][key]?.[i] ?? null)),0,key+' 速率')
                ] : [label('接口离线，等待重新连接','muted')];
                if (network && rates) {
                    const totals = m.rawNet[key];
                    nodes.push(bar(label('累计接收 '+bytes(totals[0]),'muted'),label('累计发送 '+bytes(totals[1]),'muted')));
                } else if (!network) {
                    const volumes = m.space?.[key]?.volumes || [];
                    if (!volumes.length) nodes.push(label('无可读的挂载分区','muted'));
                    for (const v of volumes) nodes.push(E('div',{class:'volume'},[
                        label(v.root?'根分区 /':v.name,'muted'),meter(ratio(v.used,v.total)),
                        label(bytes(v.used)+' / '+bytes(v.total),'muted')
                    ]));
                }
                dom.content(el,nodes);
            }
        }
        async function refresh() {
            if (busy) return;
            busy = true;
            try {
                const data = await snapshot();
                if (!data?.cpu?.cpu || !data.memory?.MemTotal || !Array.isArray(data.processes)) throw new Error();
                const delta = measure(data,last);
                const used = ratio(data.memory.MemTotal-data.memory.MemAvailable,data.memory.MemTotal);
                if (last && data.time <= last.time) history.length = 0;
                latest = {...data,...delta,used,rawNet:data.net};
                history.push({cpu:delta.cpu.cpu,used,net:delta.net,disk:delta.disk});
                if (history.length>60) history.shift();
                last = data;
                if (folded.size) {
                    const live = new Set(delta.tasks.map(p=>p.pid+':'+p.start));
                    for (const key of folded) if (!live.has(key)) folded.delete(key);
                }
                drawMetrics();
                drawTable();
                const t = data.uptime;
                info.textContent = '运行 '+Math.floor(t/86400)+' 天 '+Math.floor(t/3600)%24+' 时 '+Math.floor(t/60)%60+' 分 · 最近 '+history.length+' 次采样';
                status.textContent = paused ? '已暂停' : delta.cpu.cpu==null ? '等待下一次采样计算速率' : '更新于 '+new Date().toLocaleTimeString();
            } catch {
                status.textContent = '采样失败，保留上次数据，请检查 rpcd';
            } finally { busy = false; next = Date.now()+interval*1000-250; }
        }
        poll.add(() => {
            if (!paused && !document.hidden && Date.now()>=next) return refresh();
        },1);
        return E('div',{class:'cbi-map'},[
            E('h2',{},'实时监控'),
            E('p',{class:'cbi-map-descr'},[
                '查看系统资源和进程，默认每 2 秒刷新。 (来自 CCC) ',
                link('/tree/main/luci-app-btop#readme','使用说明 ↗'),' · ',link('','GitHub 仓库 ↗')
            ]),
            E('style',{},[txt(css)]),
            E('div',{class:'ccc-btop'},[
                bar(info,bar(status,add,speed,pause,button('立即刷新',refresh))),
                E('div',{class:'cards'},[box(cpu),box(ram)]),
                ioGrid,
                box(bar(bar(label('进程','title'),count),bar(mode,search)),
                    table,pager)
            ])
        ]);
    }
});
