const assert = require('node:assert/strict');
const fs = require('node:fs');
const E = (tag, attrs = {}, children = []) => ({
    tag, ...attrs, children: Array.isArray(children) ? children : [children],
    appendChild(el) { this.children.push(el); },
    replaceChildren(...els) { this.children = els; },
    addEventListener(name, fn) { this[name] = fn; }
});
const nodes = el => typeof el === 'object' && el ? [el, ...el.children.flatMap(nodes)] : [];
const location = {hash:'#upgrade=64,3072'};
const github = {repository:'a/b', asset:'a.img',tag:'v1',digest:'a'.repeat(64)};
const saved = {efi:64,root:3072,github,token:'job1',created:Date.now()};
const info = {efiStart:512,rootStart:66048,systemEnd:4261888,start:4261888,end:6000000,last:6000000};
let downloaded;
function view(name) {
    const src = fs.readFileSync('luci-app-'+name+'/htdocs/luci-static/resources/view/'+name+'.js','utf8');
    const version = tag_name => ({tag_name, assets:[{name:'a.img',size:123},{name:'a.img.sha256'}]});
    return new Function('view','rpc','ui','poll','E','L','window','sessionStorage','document','dom','fetch','setTimeout',src)(
        {extend:x=>x}, {declare:spec=>async (...args)=>{
            if (spec.method === 'download') downloaded = args;
            return {job:{phase:'idle'},ok:true};
        }}, {createHandlerFn:(_,fn)=>fn}, {add(){}}, E, {url:path=>path,hasViewPermission:()=>true},
        {location}, {getItem:()=>JSON.stringify(saved)}, {createTextNode:String},
        {content:(el,ch)=>el.children=ch}, async url=>({ok:true,json:async()=>url.endsWith('/latest') ?
            version('v2') : url.endsWith('/tags/v1') ? version('v1') : []}), ()=>0);
}
(async()=>{
    const pm = view('partition-manager');
    for (const [phase,token,ready] of [['done','job2',false], ['failed','job1',false], ['done','job1',true]]) {
        const tree = pm.render([info,{phase,job:{spec:{token}}}]);
        assert.deepEqual(nodes(tree).filter(n=>n.tag==='input').map(n=>n.value), [64,3072,4096,0]);
        assert.equal(nodes(tree).some(n=>n.href==='admin/system/ota#resume-upgrade'),ready);
    }
    location.hash='#resume-upgrade';
    const gh=view('github-sysupgrade');
    const tree=gh.render([{release:{}},{repository:'a/b',asset:'a.img',protected:true,job:{phase:'idle'}}]);
    await nodes(tree).find(n=>n.children.includes('检查更新')).click();
    assert.equal(downloaded,undefined);
    await nodes(tree).find(n=>n.children.includes('重新下载原版本并校验')).click();
    assert.deepEqual(downloaded,['a/b','a.img','v1',123,'sha256:'+github.digest]);
    saved.github=null;
    const manual=pm.render([info,{phase:'done',job:{spec:{token:'job1'}}}]);
    assert.ok(nodes(manual).some(n=>n.href==='admin/system/flash'));
})().catch(e=>{console.error(e);process.exitCode=1;});
