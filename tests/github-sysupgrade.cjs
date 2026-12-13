const assert = require('node:assert/strict');
const src = require('node:fs').readFileSync('luci-app-github-sysupgrade/htdocs/luci-static/resources/view/github-sysupgrade.js', 'utf8');
const E = (tag, attrs = {}, children = []) => ({
    tag, ...attrs, children: Array.isArray(children) ? children : [children],
    appendChild(el) { this.children.push(el); }, addEventListener(name, fn) { this[name] = fn; }
});
const nodes = el => typeof el === 'object' && el ? [el, ...el.children.flatMap(nodes)] : [];
const version = tag_name => ({ tag_name, body: '## Changes\n| A | B |\n|---|---|\n| v | <img onerror=x> |',
    assets: [{name:'a.img',size:12},{name:'a.img.sha256'}], published_at:'2026-01-01' });
const view = new Function('view','rpc','ui','dom','L','document','fetch','E', src)(
    {extend: x => x}, {declare: () => () => {}}, {createHandlerFn: (_,fn) => fn},
    {content(el, children) { el.children = children; }}, {hasViewPermission: () => true},
    {createTextNode: String}, async url => ({ok:true,json:async () => url.endsWith('/latest') ?
        version('v2') : [version('v2'), version('v1'), {...version('rc'),prerelease:true}]}), E);
(async () => {
    for (const state of [true,false]) {
        const tree = view.render([{release:{}},{repository:'a/b',asset:'a.img',job:{phase:'idle'},
            protected:state, installed:state ? {repository:'a/b',tag:'v1'} : {}}]);
        await nodes(tree).find(n => n.children.includes('检查更新')).click();
        assert.equal(nodes(tree).filter(n => n.tag === 'option').length,2);
        assert.equal(nodes(tree).some(n => n.children.includes('下载到路由器并校验')),state);
        assert.ok(nodes(tree).some(n => n.tag === 'td' && n.children.includes('<img onerror=x>')));
        const select = nodes(tree).find(n => n.tag === 'select');
        select.value = '1';
        select.change();
        assert.ok(nodes(tree).some(n => n.href === 'https://github.com/a/b/releases/tag/v1'));
    }
})().catch(err => { console.error(err); process.exitCode = 1; });
