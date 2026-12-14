const assert = require('node:assert/strict');
const fs = require('node:fs');
const source = fs.readFileSync('luci-app-strongswan-manager/htdocs/luci-static/resources/view/strongswan-manager.js', 'utf8');
const E = (tag, attrs = {}, children = []) => ({
    tag, ...attrs, children: Array.isArray(children) ? children : [children]
});
const nodes = el => el && el.tag ? [el, ...el.children.flatMap(nodes)] : [];
const button = (tree, label) => nodes(tree).find(n => n.tag === 'button' && n.children.includes(label));
const calls = [];
let modal, writable = false;
const data = {
    running: true, online: true, enabled: true, up: 1, connecting: 0, revision: 'users',
    accounts: [{ name: 'alice', kind: 'XAUTH', label: '手机' }],
    sessions: [{ user: 'alice', name: 'demo', id: '5', identity: 'client.example', addresses: [] }],
    poolRevision: 'config', pools: [{ name: 'demo', start: '192.0.2.10', end: '192.0.2.20' }],
    poolStats: [{ pool: '192.0.2.10-192.0.2.20', size: 11, online: 1, offline: 0 }]
};
const rpc = {
    declare: spec => async (...args) => {
        if (spec.method === 'status') return data;
        calls.push([spec.method, ...args]);
        return { ok: true };
    }
};
const ui = {
    createHandlerFn: (_, fn) => fn,
    showModal: (_, contents) => { modal = E('dialog', {}, contents); },
    hideModal: () => { modal = null; },
    addNotification() {}
};
const page = new Function('view', 'rpc', 'ui', 'poll', 'E', 'L', 'document', 'dom', source)(
    { extend: value => value }, rpc, ui, { add() {} }, E, { hasViewPermission: () => writable },
    { createTextNode: String }, { content: (el, children) => { el.children = children; } }
);

(async () => {
    const readOnly = page.render(data);
    for (const label of ['编辑', '重启服务', '设备备注', '关闭开机启动'])
        assert.equal(button(readOnly, label), undefined);
    button(readOnly, '详情').click();
    assert.ok(nodes(modal).some(n => n.children.includes('client.example')));
    button(modal, '关闭').click();
    writable = true;
    const tree = page.render(data);
    button(tree, '重启服务').click();
    button(modal, '取消').click();
    assert.deepEqual(calls, []);
    button(tree, '编辑').click();
    nodes(modal).filter(n => n.tag === 'input')[1].value = '192.0.2.21';
    await button(modal, '保存地址池').click();
    assert.deepEqual(calls, [['pool', 'demo', '192.0.2.10', '192.0.2.21', 'config']]);
    button(tree, '设备备注').click();
    await button(modal, '保存设备备注').click();
    assert.deepEqual(calls.at(-1), ['note', 'alice', '手机', 'users']);
    const stopped = page.render({ ...data, running: false, online: false, enabled: false, poolStats: [] });
    assert.ok(nodes(stopped).some(n => n.children.includes('待启动')));
    button(stopped, '启动服务').click();
    await button(modal, '启动服务').click();
    assert.deepEqual(calls.at(-1), ['service', 'start']);
})().catch(error => { console.error(error); process.exitCode = 1; });
