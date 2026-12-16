const assert = require('node:assert/strict');
const src = require('node:fs').readFileSync('luci-app-btop/htdocs/luci-static/resources/view/btop.js','utf8');
const E = (tag, attrs={}, children=[]) => ({
    tag, dataset:{}, value:'', ...attrs, children:Array.isArray(children)?children:[children],
    setAttribute(k,v){ this[k]=v; }, appendChild(c){ this.children.push(c); }
});
const nodes = n => n?.tag ? [n,...n.children.flatMap(nodes)] : [];
const button = (tree,s) => nodes(tree).find(n=>n.tag==='button' && n.children.includes(s));
let poll, writable = false, modal, data, calls = [];
const saved = new Map();
global.localStorage = {getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)};
const field = (tree,key) => nodes(tree).find(n=>n['aria-label']===key);
const has = (tree,text) => nodes(tree).some(n=>n.children.includes(text));
const rpc = {declare: ({method}) => async (...args) => {
    if (method==='snapshot') return data;
    calls.push(args);
    return {ok:true};
}};
const ui = {showModal:(_,c)=>modal=E('div',{},c),hideModal:()=>modal=null,addNotification(){}};
const view = new Function('view','rpc','ui','poll','dom','L','document','E',src)(
    {extend:x=>x},rpc,ui,{add:fn=>poll=fn},{content:(el,c)=>el.children=c},
    {hasViewPermission:()=>writable},{createTextNode:String,createElementNS:(_,tag)=>E(tag)},E);
const sample = t => ({
    time:t,hz:100,cpu:{cpu:[t*100,t*60],cpu0:[t*100,t*60]},wan:'pppoe-wan',
    net:{'br-lan':[1024*t,512*t],'pppoe-wan':[512*t,1024*t],eth0:[0,0],eth1:[0,0]},
    disk:{sda:[4096*t,200*t],nvme0n1:[200*t,300*t]},space:{sda:{size:4096,volumes:[{name:'sda1',used:200,total:3000}]}},
    memory:{MemTotal:4096,MemAvailable:1024,SwapTotal:0,SwapFree:0,Cached:100},
    root:[500,1000],load:['1','2','3'],uptime:7200,count:20,
    processes:Array.from({length:20},(_,i)=>({pid:i+10,ppid:i===0?0:i===17?11:10,start:'31',name:'task-'+i,
        rss:i*1024,ticks:t*(100-i),state:'S',allowed:true}))
});
(async()=>{
    const tree = view.render();
    data = sample(1);
    await poll();
    assert.equal(button(tree,'结束'),undefined);
    for(const value of ['LAN · br-lan','WAN · pppoe-wan','磁盘 · nvme0n1','磁盘 · sda','sda1'])
        assert.ok(has(tree,value),value);
    const add=field(tree,'添加网络接口');
    add.value='eth0'; add.change();
    const change=field(tree,'切换网络接口 eth0');
    change.value='eth1'; change.change();
    assert.deepEqual([...saved.values()],['["eth1"]']);
    data = sample(3);
    await button(tree,'立即刷新').click();
    for(const value of ['40.0%','75.0%','↓ 接收 1.0 KiB/s','读取 4.0 KiB/s','100.0%'])
        assert.ok(nodes(tree).some(n=>n.children.includes(value)),value);
    button(tree,'下一页').click();
    assert.ok(nodes(tree).some(n=>n.children.includes('task-19')));
    const input = nodes(tree).find(n=>n.type==='search');
    input.value='task-17';
    input.input();
    assert.equal(nodes(tree).filter(n=>n.tag==='tr').length,2);
    const mode=field(tree,'进程视图');
    mode.value='tree'; mode.change();
    for(const name of ['task-0','task-1','task-17']) assert.ok(has(tree,name));
    assert.equal(nodes(tree).filter(n=>n.tag==='tr').length,4);
    input.value=''; input.input();
    button(tree,'▼').click();
    assert.equal(nodes(tree).filter(n=>n.tag==='tr').length,2);
    button(tree,'▶').click();
    assert.ok(has(tree,'task-1'));
    button(tree,'暂停').click();
    assert.equal(poll(),undefined);
    writable = true;
    const admin=view.render();
    await poll();
    assert.ok(field(admin,'切换网络接口 eth1'));
    assert.equal(button(admin,'▼'),undefined);
    delete data.net.eth1;
    delete data.disk.sda;
    await button(admin,'立即刷新').click();
    assert.ok(has(admin,'接口离线，等待重新连接'));
    assert.ok(!has(admin,'磁盘 · sda'));
    button(admin,'移除').click();
    assert.equal(saved.size,0);
    data=sample(5);
    data.processes[0].start='99';
    await button(admin,'立即刷新').click();
    assert.ok(!nodes(admin).some(n=>n.children.includes('100.0%')));
    button(admin,'内存 RSS').click();
    button(admin,'结束').click();
    button(modal,'取消').click();
    assert.deepEqual(calls,[]);
    button(admin,'结束').click();
    await button(modal,'请求结束').click();
    assert.deepEqual(calls,[[29,'31','task-19']]);

    // Tall screens fit more tasks. Scrolling must not change the page size.
    let resize;
    global.window = {innerHeight:2000,scrollY:0,addEventListener:(_,fn)=>resize=fn};
    global.ResizeObserver = class { observe() {} };
    const tall = view.render();
    await poll();
    const table = nodes(tall).find(n=>n.tag==='table');
    table.tBodies = [{rows:[{cells:[{},{}]}],getBoundingClientRect:()=>({top:1000-window.scrollY})}];
    nodes(tall).find(n=>n.children.some(c=>c?.children?.includes('点击列名排序 · 单核满载为 100%'))).offsetHeight=30;
    const rowCount = () => nodes(tall).find(n=>n.tag==='tbody').children.length;
    resize();
    assert.equal(rowCount(),20);
    window.innerHeight=1200;
    window.scrollY=800;
    resize();
    assert.equal(rowCount(),15);
    assert.doesNotMatch(src,/overflow:\s*(auto|scroll)/);
})().catch(err=>{console.error(err);process.exitCode=1;});
