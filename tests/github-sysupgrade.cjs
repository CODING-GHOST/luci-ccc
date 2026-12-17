const assert = require('node:assert/strict');
const src = require('node:fs').readFileSync('luci-app-github-sysupgrade/htdocs/luci-static/resources/view/github-sysupgrade.js', 'utf8');
const E = (tag, attrs = {}, children = []) => ({
    tag, ...attrs, children: Array.isArray(children) ? children : [children],
    appendChild(el) { this.children.push(el); }, addEventListener(name, fn) { this[name] = fn; }
});
const nodes = el => typeof el === 'object' && el ? [el, ...el.children.flatMap(nodes)] : [];
const version = tag_name => ({ tag_name, body: '## Changes\n| A | B |\n|---|---|\n| v | <img onerror=x> |',
    assets: [{name:'a.img',size:12},{name:'a.img.sha256'}], published_at:'2026-01-01' });
let rpcCall = () => {}, offline = false, requests = 0;
let nextPoll;
const view = new Function('view','rpc','ui','dom','L','document','fetch','E','setTimeout', src)(
    {extend: x => x}, {declare: spec => (...args) => rpcCall(spec.method, ...args)},
    {createHandlerFn: (_,fn) => fn, addNotification() {}},
    {content(el, children) { el.children = children; }}, {hasViewPermission: () => true},
    {createTextNode: String}, async (url, opts) => {
        requests++;
        assert.equal(opts.credentials, 'omit');
        assert.equal(opts.headers, undefined);
        if (offline) throw new Error('offline');
        return {ok:true,json:async () => url.endsWith('/latest') ?
            version('v2') : [version('v2'), version('v1'), {...version('rc'),prerelease:true}]};
    }, E, (fn, ms) => {
        if (ms === 2000) nextPoll = fn;
        else return setTimeout(fn, ms);
    });
(async () => {
    const job = {phase:'downloading', tag:'v3', size:4*1048576};
    const active = view.render([{release:{}},{job}]);
    const bar = () => nodes(active).find(n => n.tag === 'progress');
    assert.equal(bar().value, 0);
    assert.equal(bar().max, job.size);
    for (const [received, label] of [[3*1048576,'75.0%'],[job.size-1,'99.9%'],[job.size,'100%']]) {
        rpcCall = () => ({job:{...job,received}});
        await nextPoll();
        assert.equal(bar().value, received);
        assert.ok(nodes(active).some(n => n.children.includes(label)));
    }
    assert.ok(nodes(active).some(n => n.children.includes('正在校验 v3')));
    for (const phase of ['ready','failed']) {
        const page = view.render([{release:{}},{job}]);
        rpcCall = () => ({job:{...job,phase,asset:'a.img',sha256:'abc',error:'校验失败'}});
        await nextPoll();
        assert.ok(!nodes(page).some(n => n.tag === 'progress'));
    }
    rpcCall = () => {};
    for (const [installed, expected] of [
        [{repository:'CODING-GHOST/ImmortalWrt-x86-ImageBuilder',tag:'2026.12.13-1612-49132481735'}, '2026-12-14 00:12 UTC+8（根据构建标签）'],
        [{built_at:'2026-12-15 12:30:00 UTC+8'}, '2026-12-15 12:30:00 UTC+8']
    ]) {
        const current = view.render([{release:{}},{installed,job:{phase:'idle'}}]);
        assert.ok(nodes(current).some(n=>n.children.includes(expected)));
    }
    for (const state of [true,false]) {
        const tree = view.render([{release:{}},{repository:'a/b',asset:'a.img',job:{phase:'idle'},
            protected:state, installed:state ? {repository:'a/b',tag:'v1'} : {}}]);
        await nodes(tree).find(n => n.children.includes('检查更新')).click();
        assert.equal(nodes(tree).filter(n => n.tag === 'option').length,2);
        assert.equal(nodes(tree).some(n => n.children.includes('下载到路由器并校验')),state);
        assert.ok(nodes(tree).some(n => n.tag === 'td' && n.children.includes('<img onerror=x>')));
        const notes = nodes(tree).find(n => n.class === 'ccc-release-notes');
        assert.ok(notes && !notes.style);
        const css = nodes(tree).find(n => n.tag === 'style').children.join('');
        assert.match(css,/min-height:max\(26em,calc\(100dvh/);
        assert.doesNotMatch(css,/overflow:\s*(auto|scroll)/);
        const select = nodes(tree).find(n => n.tag === 'select');
        select.value = '1';
        select.change();
        assert.ok(nodes(tree).some(n => n.href === 'https://github.com/a/b/releases/tag/v1'));
    }
    const tree = view.render([{release:{}},{repository:'a/b',asset:'a.img',job:{phase:'idle'}}]);
    const click = label => nodes(tree).find(n => n.children.includes(label)).click();
    const input = nodes(tree).find(n => n.type === 'password');
    input.value = 'A'.repeat(40);
    let saved;
    rpcCall = (...args) => { saved = args; return {ok:true, configured:true}; };
    await click('保存 Token');
    assert.deepEqual(saved, ['credential', 'A'.repeat(40), false]);
    assert.equal(input.value, '');
    requests = 0;
    rpcCall = (_,repo,asset,kind) => ({source:'token', data:kind==='latest' ? version('v3') : []});
    await click('检查更新');
    assert.equal(requests, 0);
    assert.ok(nodes(tree).some(n=>n.children.includes('v3（最新）')));
    offline = true;
    rpcCall = (_,repo,asset,kind) => ({source:'cache',timestamp:123, data:kind==='latest' ? version('v3') : []});
    await click('检查更新');
    assert.ok(nodes(tree).some(n=>n.children.includes('v3（缓存）')));
    rpcCall = () => ({error:'unavailable'});
    await click('检查更新');
    assert.ok(nodes(tree).some(n=>n.href === 'https://github.com/a/b/releases/latest/download/a.img.sha256'));
})().catch(err => { console.error(err); process.exitCode = 1; });
