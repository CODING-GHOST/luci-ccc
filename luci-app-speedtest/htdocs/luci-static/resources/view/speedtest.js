'use strict';
'require view';
'require rpc';
'require dom';
'require poll';

const call = (method, params=[]) => rpc.declare({object:'ccc.speedtest',method,params});
const status = call('status'), stop = call('stop',['id']), clearHistory = call('clear');
const start = call('start',['mode','server','device','family','threads','proxy','port','host','discover']);
const finish = call('finish',['ticket','result']);
const repo = 'https://github.com/CODING-GHOST/luci-ccc';
const modes = {cn:'国内测速', global:'国际测速', proxy:'代理测速', lan:'局域网'};
const storageKey = 'ccc.speedtest.unit';
const text = v => document.createTextNode(String(v));
const link = (path,label) => E('a',{href:repo+path,target:'_blank',rel:'noopener noreferrer'},label);
const el = (tag,cls,...kids) => E(tag,{class:cls},kids);
const box = (cls,...kids) => el('div',cls,...kids);
const caption = v => el('span','',text(v));
const button = (label,click,cls='') => E('button',{type:'button',class:'st-btn '+cls,click},label);
const select = (name,items,change=()=>{}) => E('select',{'aria-label':name,change},choices(items));
const field = (name,input) => el('label','st-field',el('span','st-dim',name),input);
const value = n => Number.isFinite(n) ? n.toFixed(2) : '—';
const speed = (mbps,unit) => Number.isFinite(mbps) ? value(mbps/(unit==='MB/s'?8:1)) : '—';
const formatBytes = n => n==null ? '—' : n>=1e9 ? value(n/1e9)+' GB' : value(n/1e6)+' MB';
const average = values => values.reduce((a,b)=>a+b,0)/values.length;
function choices(items) {
    return items.map(([key,label])=>E('option',{value:String(key)},[text(label)]));
}

const css = `
.ccc-st{--bg:#101b2a;--panel:#17263a;--line:#30445c;--muted:#afc2d8;--down:#4fe4bb;--up:#79bbff;--text:#eff6ff;background:var(--bg);color:var(--text);padding:clamp(10px,2vw,22px);border-radius:14px;font:14px/1.55 system-ui,sans-serif;font-variant-numeric:tabular-nums;container-type:inline-size;overflow-wrap:anywhere}
.ccc-st *{min-width:0;box-sizing:border-box}
.ccc-st [hidden]{display:none!important}
.ccc-st .st-row{display:flex;align-items:center;justify-content:space-between;gap:8px 14px;flex-wrap:wrap}
.ccc-st .st-group{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.ccc-st .st-dim{font-size:13px;color:var(--muted)}
.ccc-st .st-label{font-weight:650;font-size:16px}
.ccc-st .st-panel{border:1px solid var(--line);border-radius:12px;background:var(--panel);padding:clamp(12px,1.6vw,20px);margin-top:14px}
.ccc-st :is(.st-btn,select,input){font:inherit!important;min-width:0!important;max-width:100%;color:var(--text)!important;background:#20344b!important;border:1px solid #3a526a!important;border-radius:7px!important;padding:7px 11px!important;line-height:1.5!important;margin:0!important;box-shadow:none!important;height:auto!important}
.ccc-st .st-btn{white-space:normal;cursor:pointer;width:auto!important}
.ccc-st .st-units button.st-btn{text-transform:none!important}
.ccc-st .st-btn:hover,.ccc-st .st-btn:focus-visible{border-color:var(--down)!important}
.ccc-st .st-btn[aria-pressed=true]{color:var(--down)!important;border-color:#3c9c91!important;background:#153f43!important}
.ccc-st .st-btn.st-go{font-weight:700!important;background:var(--down)!important;color:#0a312b!important;border:none!important;padding:9px 24px!important}
.ccc-st .st-btn.st-stop{color:#ffad9f!important;border-color:#ac5d58!important}
.ccc-st :disabled{opacity:.55;cursor:default}
.ccc-st .st-field{display:grid;gap:5px;margin:0}
.ccc-st .st-field :is(select,input){width:100%!important}
.ccc-st .st-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(170px,100%),1fr));gap:12px;margin:12px 0}
.ccc-st .st-node{flex:1 1 300px}
.ccc-st .st-picker{align-items:flex-end}
.ccc-st .st-note{margin-top:9px;color:var(--muted);font-size:13px}
.ccc-st .st-down{color:var(--down)}
.ccc-st .st-up{color:var(--up)}
.ccc-st .st-metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin:16px 0}
.ccc-st .st-num{display:block;font-size:clamp(22px,3.2cqw,40px);font-weight:620;line-height:1.35;letter-spacing:-.025em}
.ccc-st .st-chart{background:var(--bg);border-radius:9px;padding:12px;margin:10px 0}
.ccc-st .st-chart svg{display:block;width:100%;height:clamp(140px,19vh,280px);margin:8px 0}
.ccc-st .st-chart.st-small svg{height:92px}
.ccc-st .st-error{color:#ffb1a5}
.ccc-st .st-status{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.ccc-st .st-status:before{content:"";width:8px;height:8px;background:var(--muted);border-radius:50%}
.ccc-st .st-active:before{background:var(--down);box-shadow:0 0 0 4px #4fe4bb20}
.ccc-st .st-record{display:grid;grid-template-columns:1.15fr 2fr repeat(4,1fr);gap:8px 12px;align-items:center;padding:13px 0;border-top:1px solid var(--line);margin-top:8px}
.ccc-st .st-record>div{display:grid;gap:3px}
.ccc-st .st-record .st-dim{font-size:12px}
.ccc-st .st-empty{text-align:center;padding:24px 0;color:var(--muted)}
@container(max-width:820px){.ccc-st .st-record{grid-template-columns:repeat(3,minmax(0,1fr))}.ccc-st .st-record>div:nth-child(2){grid-column:span 2}.ccc-st .st-metrics{grid-template-columns:repeat(2,minmax(0,1fr))}}
@container(max-width:520px){.ccc-st .st-modes,.ccc-st .st-record{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));width:100%}.ccc-st .st-record>div:nth-child(2){grid-column:span 1}.ccc-st .st-fields{grid-template-columns:1fr}.ccc-st .st-go{width:100%!important}}
`;

// Shared scale for download and upload. Only numeric data enters SVG attributes.
function plot(samples,unit,history=false) {
    const svg = (tag,attrs) => {
        const node = document.createElementNS('http://www.w3.org/2000/svg',tag);
        for (const [key,val] of Object.entries(attrs)) node.setAttribute(key,String(val));
        return node;
    };
    const peak = Math.max(0,...samples.flat());
    const limit = Math.max(1,peak) * 1.08;
    const root = svg('svg',{viewBox:'0 0 800 160',preserveAspectRatio:'none',role:'img',
        'aria-label':history?'历史测速趋势':'实时速率曲线'});
    for (let y=0;y<=160;y+=40)
        root.appendChild(svg('path',{d:'M0 '+y+'H800',stroke:'#30445c','stroke-dasharray':'4 5'}));
    for (let i=0;i<2 && samples.length;i++) {
        const color = i?'#79bbff':'#4fe4bb';
        const points = samples.map((v,j)=>[j*800/Math.max(1,samples.length-1),158-154*v[i]/limit]);
        if(points.length===1) points.push([800,points[0][1]]);
        root.appendChild(svg('polygon',{points:'0,160 '+points.join(' ')+' 800,160',fill:color,opacity:.08}));
        root.appendChild(svg('polyline',{points:points.join(' '),fill:'none',stroke:color,
            'stroke-width':2.3,'stroke-linejoin':'round','vector-effect':'non-scaling-stroke'}));
    }
    return box('st-chart'+(history?' st-small':''),
        box('st-row',el('span','st-dim',history?'历史趋势 · 从早到晚':'实时速率 · '+unit),
            box('st-group',el('span','st-down','↓ 下载'),el('span','st-up','↑ 上传'))),
        root, box('st-row st-dim',caption(samples.length?'峰值 '+speed(peak,unit)+' '+unit:'等待采样'),
            caption(history?samples.length+' 次记录':'最近 '+samples.length+' 个采样点')));
}

// Only the initiating browser receives the short-lived upload/download ticket.
async function browserTest(ticket,threads,signal,show) {
    const size = 8*1024*1024, payload = new Uint8Array(size);
    const request = async op => {
        const body = new Blob(op==='u'?[ticket+op,payload]:[ticket+op],{type:'application/octet-stream'});
        const response = await fetch('/cgi-bin/ccc-speedtest',{method:'POST',body,signal,
            credentials:'same-origin',cache:'no-store',redirect:'error'});
        if (!response.ok || (await response.arrayBuffer()).byteLength !== (op==='d'?size:0))
            throw new Error('浏览器测速失败，请检查 CGI、上传大小限制或会话有效期');
    };
    const ping = async () => {
        const then = performance.now();
        await request('p');
        return performance.now()-then;
    };
    const idle = [], loaded = [], samples = [], result = {samples,traffic:0};
    await request('p');
    for(let i=0;i<5;i++) idle.push(await ping());
    result.ping = average(idle);
    result.jitter = average(idle.slice(1).map((v,i)=>Math.abs(v-idle[i])));
    for (const key of ['down','up']) {
        const down = key==='down', begin=performance.now();
        let bytes=0, last=begin, previous=0;
        const update = () => {
            const now=performance.now(), rate=(bytes-previous)*8/(now-last)/1000;
            if(now-last<300) return;
            previous=bytes;
            last=now;
            samples.push(down?[rate,0]:[0,rate]);
            show(result,down?'浏览器下载':'浏览器上传');
        };
        const lane = async () => {
            do {
                await request(down?'d':'u');
                bytes+=size;
                result.traffic+=size;
                update();
            } while(performance.now()-begin<5000);
        };
        const probe = async () => {
            while(performance.now()-begin<4200 && !signal.aborted) {
                await new Promise(resolve=>setTimeout(resolve,900));
                loaded.push(await ping());
            }
        };
        const transfer = Promise.all(Array.from({length:threads},lane)).then(()=>{
            result[key]=bytes*8/(performance.now()-begin)/1000;
        });
        await Promise.all([transfer,probe()]);
    }
    result.loaded=average(loaded);
    return result;
}

return view.extend({
    handleSave:null, handleSaveApply:null, handleReset:null,
    load() { return status(); },
    render(initial) {
        const writable=L.hasViewPermission();
        let state=initial, mode='cn', unit='Mb/s', page=0, busy=false, local=null;
        const catalogs={cn:[],libre:[]};
        const libre=key=>key==='global'||key==='proxy';
        let previousID='', running=false, polling=false, notice='';
        try { if (localStorage.getItem(storageKey)==='MB/s') unit='MB/s'; } catch {}
        const tabs=box('st-group st-modes'), units=box('st-group st-units');
        const node=select('测速节点',[],updateForm);
        const customID=E('input',{type:'text',inputmode:'numeric',maxlength:8,placeholder:'输入节点 ID','aria-label':'节点 ID'});
        const device=select('出口接口',[['','系统默认'],...(initial.devices||[]).map(v=>[v,v])]);
        const family=select('地址族',[['auto','自动'],['4','IPv4'],['6','IPv6']]);
        const threads=select('并发连接',[1,2,4,8].map(n=>[n,n===1?'单连接':n+' 个连接']));
        threads.value='2';
        const proxy=select('本机代理',[['socks5','SOCKS5'],['http','HTTP']]);
        const port=E('input',{type:'number',min:1024,max:65535,placeholder:'代理监听端口','aria-label':'代理端口'});
        const host=E('input',{type:'text',placeholder:'例如 192.168.1.20','aria-label':'服务端 IP'});
        const lanPort=E('input',{type:'number',min:1024,max:65535,value:'5201','aria-label':'iPerf3 端口'});
        const controls=box('st-fields'), hint=box('st-note'), summary=box(''), history=box('');
        const message=E('div',{class:'st-status',role:'status'});
        const refresh=button('获取节点',()=>launch(true));
        const action=button('开始测速',()=>running?cancel():launch(false),'st-go');
        const clearBtn=button('清空记录',async()=>{
            if (!window.confirm('清空路由器 /tmp 中的全部测速记录？')) return;
            await perform(clearHistory);
            page=0;
            refreshView();
        });
        const inputs=[node,device,family,threads,proxy,port,host,lanPort,customID,refresh];
        const labels = {};
        for (const [k,title] of Object.entries(modes)) {
            const tab=button(title,()=>{
                const retain=libre(mode)&&libre(k);
                mode=k; notice='';
                if(retain) updateForm();
                else populate();
                refreshView();
            });
            labels[k]=tab;
            tabs.appendChild(tab);
        }
        for (const key of ['Mb/s','MB/s']) {
            const b=button(key,()=>{
                unit=key;
                try { localStorage.setItem(storageKey,key); } catch {}
                refreshView();
            });
            units.appendChild(b);
        }
        function populate() {
            const nodes=libre(mode)?catalogs.libre:catalogs.cn;
            const items=mode==='lan'?[['browser','当前浏览器 ↔ 路由器'],['iperf','路由器 ↔ iPerf3 服务端']]:
                [['','自动选择低延迟节点'],...nodes.map(s=>[s.id,s.name+' #'+s.id+(s.ping!=null?' · '+s.ping+' ms':'')]),
                ...(mode==='cn'?[]:(initial.custom||[]).map(n=>['@'+n,'自建 · '+n])),['manual','手动输入节点 ID']];
            dom.content(node,choices(items));
            node.value=items[0][0];
            updateForm();
        }
        function updateForm() {
            const lan=mode==='lan', browser=lan && node.value==='browser';
            refresh.hidden=lan;
            const fields=[];
            if(node.value==='manual') fields.push(field('节点 ID',customID));
            if(mode==='proxy') fields.push(field('本机代理',proxy),field('127.0.0.1 端口',port));
            if(lan && !browser) fields.push(field('服务端 IP',host),field('iPerf3 端口',lanPort));
            if(!browser && mode!=='proxy') fields.push(field('出口接口',device),field('地址族',family));
            fields.push(field('并发连接',threads));
            dom.content(controls,fields);
            hint.textContent=({
                cn:'speedtest-go · 自动选择附近的中国大陆节点。手动 ID 以实际节点为准。系统透明代理可能改变出口。',
                global:'LibreSpeed · 通过系统路由访问公共或自建节点。与代理对比时，请使用相同的节点 ID。',
                proxy:'LibreSpeed · 使用本机无认证代理端口，出口由代理服务决定。请确认该端口已开启并指向目标节点。',
                lan:browser?'通过当前 LuCI 连接测速。请在局域网内直接访问，远程管理或反向代理也会计入这段链路。':
                    '请先在局域网的另一台设备运行 iperf3 -s。下载指服务端发送到路由器，上传方向相反。'
            })[mode];
        }
        function renderSummary(job) {
            const done=job.result, points=(job.samples||[]).slice(-80), last=points.at(-1)||[];
            const r=done||job.live||{};
            const metric=(name,v,u,cls='')=>box('',el('span','st-dim',name+' · '+u),el('strong','st-num '+cls,text(v)));
            const traffic=r.traffic??job.traffic;
            dom.content(summary,[
                box('st-row',el('span','st-label',text(r.node||modes[job.mode]||'测速结果')),
                    el('span','st-dim',text(job.route||''))),
                box('st-metrics',metric('↓ 下载',speed(r.down??last[0],unit),unit,'st-down'),
                    metric('↑ 上传',speed(r.up??last[1],unit),unit,'st-up'),
                    metric('空载延迟',value(r.ping),'ms'),metric('抖动',value(r.jitter),'ms')),
                plot(points,unit),
                box('st-row st-dim',caption('负载延迟 '+value(r.loaded)+' ms'),caption('丢包 '+value(r.loss)+'%'),
                    caption('CPU '+value(job.cpu)+'%'),caption('流量 '+((r.estimated||(!done&&!job.live))&&traffic?'约 ':'')+formatBytes(traffic))),
                el('div','st-note',job.mode==='lan' && job.route==='当前管理连接'?
                    '浏览器采样含 HTTP 和 CGI 开销。负载延迟为传输期间的请求往返时间。':
                    '曲线按测速进程读写量估算，完成值取自测速引擎。iPerf3 负载延迟为上传 TCP RTT。未提供的数据以 — 显示。')
            ]);
        }
        function renderHistory() {
            const records=state.history||[], count=records.length;
            page=Math.min(page,Math.max(0,Math.ceil(count/8)-1));
            const rows=records.slice(page*8,page*8+8);
            const cell=(name,v,cls='')=>box(cls,el('span','st-dim',text(name)),el('span','',text(v)));
            const list=[box('st-row',el('span','st-label','测速历史 · '+count+' / 50'),clearBtn),
                el('div','st-note','仅保留最近 50 次成功结果，存放在 /tmp 内存盘，重启后清空。')];
            if(!count) list.push(box('st-empty','完成一次测速后，结果将显示在这里。'));
            if(count>1) list.push(plot(records.slice().reverse().map(r=>[r.down,r.up]),unit,true));
            for (const r of rows) {
                list.push(box('st-record',
                    cell(modes[r.mode],new Date(r.timestamp*1000).toLocaleString()),
                    cell(r.route+' · '+r.threads+' 连接',r.node),
                    cell('下载 '+unit,speed(r.down,unit),'st-down'),cell('上传 '+unit,speed(r.up,unit),'st-up'),
                    cell('延迟 / 抖动 ms',value(r.ping)+' / '+value(r.jitter)),
                    cell('流量 / 丢包',(r.estimated?'约 ':'')+formatBytes(r.traffic)+' / '+value(r.loss)+'%')));
            }
            if(count>8) {
                const prev=button('上一页',()=>{page--; renderHistory();});
                const next=button('下一页',()=>{page++; renderHistory();});
                prev.disabled=page===0; next.disabled=(page+1)*8>=count;
                list.push(box('st-row',prev,text((page+1)+' / '+Math.ceil(count/8)),next));
            }
            dom.content(history,list);
        }
        function refreshView() {
            const job=state.job||{};
            running=['running','browser'].includes(job.phase);
            if(job.phase==='nodes' && previousID!==job.id && mode===job.mode) {
                previousID=job.id;
                catalogs[libre(mode)?'libre':'cn']=job.nodes;
                populate();
            }
            for(const [key,b] of Object.entries(labels)) {
                b.setAttribute('aria-pressed',String(key===mode));
                b.disabled=running||busy;
            }
            for(const b of units.children) b.setAttribute('aria-pressed',String(b.textContent===unit));
            for(const input of inputs) input.disabled=!writable||running||busy;
            clearBtn.disabled=!writable||running||busy||!state.history?.length;
            action.disabled=!writable||busy;
            action.className='st-btn '+(running?'st-stop':'st-go');
            action.textContent=running?'停止测速':'开始测速';
            const sameMode=job.mode===mode||!job.mode;
            message.className='st-status '+(notice||(sameMode&&job.phase==='error')?'st-error':running?'st-active':'');
            message.textContent=notice||(!writable?'只读模式':sameMode&&job.message||'准备就绪');
            renderSummary(sameMode?job:{mode});
            renderHistory();
        }

        async function sync() {
            const current=await status();
            if(current.error) throw new Error(current.error);
            if(local && current.job.id===local.id && current.job.phase==='browser'){
                if(state.job.id===local.id) return;
            } else if(local) local.controller.abort();
            state=current;
        }
        async function perform(fn) {
            busy=true; notice=''; refreshView();
            try {
                const response=await fn();
                if(response.error) throw new Error(response.error);
                await sync();
                return response;
            } catch(e) {
                notice=e.message||'操作失败，请重试';
                try { await sync(); } catch {}
            } finally {
                busy=false; refreshView();
            }
        }
        async function cancel() {
            const id=state.job.id;
            local?.controller.abort();
            await perform(()=>stop(id));
        }
        async function launch(discover) {
            const browser=mode==='lan' && node.value==='browser';
            const system=mode!=='proxy' && !browser;
            const server=discover?'':node.value==='manual'?customID.value.trim():node.value;
            if(!discover && node.value==='manual' && !/^\d{1,8}$/.test(server)){
                notice='请输入数字节点 ID'; refreshView(); return;
            }
            if(!discover && !window.confirm('测速将占用上下行带宽，可能消耗数 GB 流量并影响其他设备。确定开始？')) return;
            page=0;
            const n=Number(threads.value);
            const response=await perform(()=>start(mode,server,system?device.value:'',system?family.value:'auto',
                n,proxy.value,Number(mode==='proxy'?port.value:lanPort.value),host.value.trim(),discover));
            if(!response?.ticket) return;
            const controller=new AbortController(), id=response.id;
            local={id,controller};
            const timer=setTimeout(()=>controller.abort(),55000);
            try {
                const stats=await browserTest(response.ticket,n,controller.signal,(r,stage)=>{
                    if(local?.id!==id) return;
                    Object.assign(state.job,{samples:r.samples,live:r,message:stage});
                    message.textContent=stage;
                    renderSummary(state.job);
                });
                local=null;
                await perform(()=>finish(response.ticket,JSON.stringify(stats)));
            } catch(e) {
                if(local?.id===id && !busy) {
                    await perform(()=>stop(id));
                    notice=controller.signal.aborted?'浏览器测速超时或已停止':e.message;
                }
            } finally {
                clearTimeout(timer);
                controller.abort();
                if(local?.id===id) local=null;
                refreshView();
            }
        }
        if(initial.error) notice=initial.error;
        if(initial.job?.mode) mode=initial.job.mode;
        populate();
        if(mode==='lan' && initial.job.route!=='当前管理连接'){
            node.value='iperf';
            updateForm();
        }
        refreshView();
        poll.add(async()=>{
            if(!running||busy||polling||document.hidden) return;
            polling=true;
            try { await sync(); notice=''; refreshView(); }
            catch { message.textContent='暂时无法读取进度，正在重试…'; }
            finally { polling=false; }
        },1);
        return E('div',{class:'cbi-map'},[
            E('h2',{},'网络测速'),
            E('p',{class:'cbi-map-descr'},['测试路由器出口、代理或局域网，运行时每秒更新，测速会消耗流量。 (来自 CCC) ',
                link('/tree/main/luci-app-speedtest#readme','使用说明 ↗'),' · ',link('','GitHub 仓库 ↗')]),
            E('style',{},[text(css)]),
            box('ccc-st',box('st-row',tabs,box('st-group',units,el('span','st-dim','1 MB/s = 8 Mb/s'))),
                box('st-panel',box('st-row st-picker',box('st-node',field('测速节点',node)),refresh),
                    controls,box('st-row',message,action),hint),
                box('st-panel',summary),box('st-panel',history))
        ]);
    }
});
