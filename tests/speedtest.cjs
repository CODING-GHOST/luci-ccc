const assert = require('node:assert/strict');
const fs = require('node:fs');
const src = fs.readFileSync('luci-app-speedtest/htdocs/luci-static/resources/view/speedtest.js','utf8');
const E=(tag,attrs={},children=[])=>({
    tag,...attrs,value:attrs.value??(tag==='select'?children[0]?.value:''),children:Array.isArray(children)?children:[children],
    setAttribute(k,v){this[k]=v;},
    appendChild(c){this.children.push(c);},
    get textContent(){return this.children.map(c=>typeof c==='string'?c:c.textContent).join('');},
    set textContent(s){this.children=[s];}
});
const nodes=n=>n?.tag?[n,...n.children.flatMap(nodes)]:[];
const stored=new Map();
global.localStorage={getItem:k=>stored.get(k),setItem:(k,v)=>stored.set(k,v)};
global.window={confirm:()=>true};
let data, poll, writable=true, calls=[];
const rpc={declare:({method})=>async(...args)=>{
    calls.push([method,...args]);
    if(method==='status') return data;
    if(method==='start') data.job={phase:'running',id:'run1',mode:args[0],message:'running'};
    if(method==='stop') data.job={phase:'stopped'};
    if(method==='clear') data.history=[];
    return {ok:true};
}};
const view=new Function('view','rpc','dom','poll','L','document','E',src)(
    {extend:x=>x},rpc,{content:(el,c)=>el.children=c},{add:f=>poll=f},
    {hasViewPermission:()=>writable},{createTextNode:String,createElementNS:(_,tag)=>E(tag)},E);
(async()=>{
    const entry={mode:'global',timestamp:1,threads:2,route:'wan',node:'<i>test</i>',down:800,up:80,ping:9};
    data={devices:['wan'],custom:['test'],history:Array(9).fill(entry),
        job:{phase:'done',mode:'global',result:entry,samples:[[800,80]]}};
    let root=view.render(data);
    const byLabel=name=>nodes(root).find(n=>n['aria-label']===name);
    const button=name=>nodes(root).find(n=>n.tag==='button'&&n.textContent===name);
    const change=(name,v)=>{const n=byLabel(name);n.value=v;n.change();};
    assert.ok(root.textContent.includes('1 MB/s = 8 Mb/s'));
    const units=nodes(root).find(n=>n.class==='st-group st-units');
    assert.deepEqual(units.children.map(n=>n.textContent),['Mb/s','MB/s']);
    assert.match(nodes(root).find(n=>n.tag==='style').textContent,/\.st-units button\.st-btn\{text-transform:none!important/);
    assert.ok(root.textContent.includes('800.00'));
    button('MB/s').click();
    assert.ok(root.textContent.includes('100.00'));
    assert.ok(!root.textContent.includes('800.00'));
    assert.equal(data.history[0].down,800);
    assert.equal(nodes(root).filter(n=>n.class==='st-record').length,8);
    button('下一页').click();
    assert.equal(nodes(root).filter(n=>n.class==='st-record').length,1);
    button('代理测速').click();
    assert.equal(byLabel('出口接口'),undefined);
    byLabel('代理端口').value='1080';
    change('测速节点','manual');
    byLabel('节点 ID').value='42';
    button('国际测速').click();
    assert.equal(byLabel('节点 ID').value,'42');
    button('代理测速').click();
    assert.equal(byLabel('测速节点').value,'manual');
    await button('开始测速').click();
    assert.deepEqual(calls[0].slice(0,8),['start','proxy','42','','auto',2,'socks5',1080]);
    await poll();
    await button('停止测速').click();
    assert.ok(calls.some(c=>c[0]==='stop'&&c[1]==='run1'));
    button('局域网').click();
    change('测速节点','iperf');
    assert.ok(byLabel('服务端 IP'));
    await button('清空记录').click();
    assert.equal(data.history.length,0);
    writable=false;
    root=view.render(data);
    assert.ok(button('开始测速').disabled);
    assert.ok(button('获取节点').disabled);
    assert.doesNotMatch(src,/overflow(?:-[xy])?:\s*(auto|scroll)|innerHTML/);
    const acl=JSON.parse(fs.readFileSync('luci-app-speedtest/root/usr/share/rpcd/acl.d/luci-app-speedtest.json'));
    assert.deepEqual(acl['luci-app-speedtest'].read.ubus['ccc.speedtest'],['status']);
})().catch(e=>{console.error(e);process.exitCode=1;});
