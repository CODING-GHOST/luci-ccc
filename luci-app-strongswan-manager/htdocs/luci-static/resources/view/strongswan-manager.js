'use strict';
'require view';
'require rpc';
'require ui';
'require poll';
'require dom';

const status = rpc.declare({ object: 'strongswan.manager', method: 'status' });
const account = rpc.declare({
    object: 'strongswan.manager', method: 'account',
    params: ['action', 'name', 'kind', 'password', 'revision']
});
const txt = v => document.createTextNode(String(v));
const button = (label, handler, style) => E('button', {
    type: 'button', class: 'btn cbi-button ' + (style || ''),
    click: ui.createHandlerFn(null, handler)
}, [txt(label)]);

function bytes(value) {
    let unit = 0;
    while (value >= 1024 && unit < 4) { value /= 1024; unit++; }
    return value.toFixed(unit ? 1 : 0) + ' ' + ['B', 'KiB', 'MiB', 'GiB', 'TiB'][unit];
}

function table(headers, rows, empty) {
    const body = rows.map(row => E('tr', { class: 'tr' }, row.map((cell, i) =>
        E('td', { class: 'td', 'data-title': headers[i] }, [typeof cell === 'object' ? cell : txt(cell)]))));
    if (!body.length)
        body.push(E('tr', { class: 'tr' }, E('td', { class: 'td', colspan: headers.length }, [txt(empty)])));
    return E('div', { style: 'overflow-x:auto' }, E('table', { class: 'table' }, [
        E('thead', {}, E('tr', { class: 'tr' }, headers.map(h => E('th', { class: 'th' }, [txt(h)])))),
        E('tbody', {}, body)
    ]));
}

function dialog(action, item, revision, refresh) {
    const title = { add: '新增账号', reset: '重置密码', delete: '删除账号' }[action];
    const name = E('input', { type: 'text', maxlength: 64, autocomplete: 'off' });
    const kind = E('select', {}, ['XAUTH', 'EAP'].map(k => E('option', { value: k }, [txt(k)])));
    const password = () => E('input', { type: 'password', maxlength: 128, autocomplete: 'new-password' });
    const pass = password(), confirm = password(), error = E('p', { class: 'alert-message error', style: 'display:none' });
    const field = (label, input) => E('div', { class: 'cbi-value' }, [
        E('label', { class: 'cbi-value-title' }, [txt(label)]), E('div', { class: 'cbi-value-field' }, [input])
    ]);
    const close = () => { pass.value = confirm.value = ''; ui.hideModal(); };
    const fail = message => { error.textContent = message; error.style.display = ''; };
    const submit = async () => {
        if (action !== 'delete' && (!pass.value || pass.value !== confirm.value))
            return fail('请填写新密码并确保两次输入一致。');
        try {
            const result = await account(action, item ? item.name : name.value.trim(),
                item ? item.kind : kind.value, pass.value, revision);
            if (!result.ok) return fail(result.error || '未能保存账号。');
        } catch (_) {
            return fail('请求失败，请刷新核对账号状态。');
        }
        close();
        ui.addNotification(null, E('p', {}, '认证文件已更新，现有隧道不会被主动断开。'), 'info');
        return refresh();
    };
    const content = item ? [E('p', {}, [txt(item.kind + ' · ' + item.name)])] :
        [field('账号', name), field('认证方式', kind), E('p', {}, '请选择服务器已配置的认证方式。此处不会更改隧道配置。')];
    if (action === 'delete')
        content.push(E('p', {}, '确定删除该账号？下次连接将无法使用这条记录，当前会话可能继续保持。'));
    else
        content.push(field('新密码', pass), field('确认密码', confirm),
            E('p', {}, '12–128 位，支持英文字母、数字和 !@$%&*+.,_=?~-'));
    ui.showModal(title, content.concat([error, E('div', { class: 'right' }, [
        button('取消', close), txt(' '), button(title, submit, action === 'delete' ? 'negative' : 'positive')
    ])]));
}

return view.extend({
    handleSave: null, handleSaveApply: null, handleReset: null,
    load: () => status(),
    render: function(initial) {
        const content = E('div');
        const refresh = async () => {
            try { draw(await status()); }
            catch (_) { dom.content(content, E('p', { class: 'alert-message warning' }, '状态获取失败，请重试。')); }
        };
        const draw = data => {
            if (data.error) return dom.content(content, E('p', {}, [txt(data.error)]));
            const summary = data.online ? '运行中 · ' + data.up + ' 个已建立隧道 · ' + data.connecting + ' 个正在连接' :
                '未获取到 StrongSwan 状态';
            const rows = data.sessions.map(s => [
                s.user || '—', s.name + ' #' + s.id, s.peer, s.addresses.join(', ') || '—', s.age,
                s.counters ? bytes(s.rx) : '—', s.counters ? bytes(s.tx) : '—'
            ]);
            const editable = !data.warning && L.hasViewPermission();
            const buttons = item => E('span', {}, [
                button('重置密码', () => dialog('reset', item, data.revision, refresh), 'cbi-button-edit'),
                txt(' '), button('删除', () => dialog('delete', item, data.revision, refresh), 'negative')
            ]);
            const nodes = [
                E('p', { class: 'alert-message ' + (data.online ? 'success' : 'warning') }, [txt(summary)]),
                E('h3', {}, '在线连接'),
                table(['账号', '隧道', '对端地址', '远端网段 / 虚拟 IP', '连接时长', '接收', '发送'],
                    rows, data.up ? '没有可解析的会话详情' : '暂无已建立的连接'),
                E('p', { class: 'cbi-section-descr' }, '收发流量以服务器为准，统计当前子隧道。未报告的身份或计数显示为 —。'),
                E('h3', {}, '本地认证账号'),
                table(['账号', '认证方式', '操作'], data.accounts.map(a =>
                    [a.name, a.kind, editable ? buttons(a) : '只读']), '没有可识别的本地账号')
            ];
            if (data.warning) nodes.push(E('p', { class: 'alert-message warning' }, [txt(data.warning)]));
            if (editable) nodes.push(button('新增账号', () => dialog('add', null, data.revision, refresh), 'positive'));
            dom.content(content, nodes);
        };
        draw(initial);
        poll.add(refresh, 10);
        return E('div', { class: 'cbi-map' }, [
            E('h2', {}, 'StrongSwan 管理'),
            E('div', { class: 'cbi-map-descr' }, [
                txt('原生 ipsec 服务 · 每 10 秒刷新 · '),
                E('a', { href: 'https://github.com/CODING-GHOST/luci-ccc/tree/main/luci-app-strongswan-manager',
                    target: '_blank', rel: 'noopener noreferrer' }, '使用说明 ↗')
            ]),
            button('立即刷新', refresh), content,
            E('p', { class: 'cbi-section-descr' }, '账号变更立即写入 /etc/ipsec.secrets 并重载认证信息。请使用 HTTPS 管理，避免同时启用 IPsec VPN 服务器插件。')
        ]);
    }
});
