'use strict';
'require view';
'require rpc';
'require ui';
'require poll';
'require dom';

const status = rpc.declare({ object: 'strongswan.manager', method: 'status' });
const service = rpc.declare({ object: 'strongswan.manager', method: 'service', params: ['action'] });
const pool = rpc.declare({
    object: 'strongswan.manager', method: 'pool', params: ['name', 'start', 'end', 'revision']
});
const note = rpc.declare({
    object: 'strongswan.manager', method: 'note', params: ['user', 'label', 'revision']
});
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

function field(label, input) {
    return E('div', { class: 'cbi-value' }, [
        E('label', { class: 'cbi-value-title' }, [txt(label)]),
        E('div', { class: 'cbi-value-field' }, [input])
    ]);
}

function showDetails(session) {
    const idle = value => value == null ? '—' : value + ' 秒前';
    const rows = [
        ['账号', session.user || '—'], ['对端地址', session.peer],
        ['对端 IKE 身份', session.identity || '—'],
        ['协议', session.ike || '—'], ['用户认证', session.auth || '—'],
        ['IKE 加密套件', session.proposal || '—'],
        ['ESP 封装', session.udp ? 'UDP' : '未报告 UDP 封装'],
        ['子隧道数', session.children],
        ['接收包数', session.rxPackets ?? '—'], ['最近接收', idle(session.rxIdle)],
        ['发送包数', session.txPackets ?? '—'], ['最近发送', idle(session.txIdle)]
    ];
    ui.showModal('连接详情', [
        E('p', {}, [txt(session.name + ' #' + session.id)]),
        table(['连接信息', '当前值'], rows),
        E('div', { class: 'right' }, [button('关闭', () => ui.hideModal())])
    ]);
}

function confirmChange(title, fields, action, refresh, message, destructive) {
    const error = E('p', { class: 'alert-message error', style: 'display:none' });
    const submit = async () => {
        try {
            const result = await action();
            if (!result.ok) {
                error.textContent = result.error || '操作未完成。';
                error.style.display = '';
                return;
            }
        } catch (_) {
            error.textContent = '连接中断或超时，请刷新核对状态。';
            error.style.display = '';
            return;
        }
        ui.hideModal();
        ui.addNotification(null, E('p', {}, [txt(message)]), 'info');
        return refresh();
    };
    ui.showModal(title, fields.concat([error, E('div', { class: 'right' }, [
        button('取消', () => ui.hideModal()), txt(' '),
        button(title, submit, destructive ? 'negative' : 'positive')
    ])]));
}

function serviceControls(data, refresh) {
    const controls = [];
    const add = (action, label, description, destructive) => {
        controls.push(button(label, () => confirmChange(label, [E('p', {}, [txt(description)])],
            () => service(action), refresh, '服务命令已提交，运行状态会自动刷新。', destructive),
            destructive ? 'negative' : 'cbi-button-action'), txt(' '));
    };
    if (data.running) {
        add('restart', '重启服务', '重启将断开所有 IPsec 隧道，并加载已保存的地址池。确认继续？', true);
        add('stop', '停止服务', '停止将断开所有 IPsec 隧道。通过 VPN 管理时会失去连接。', true);
    } else {
        add('start', '启动服务', '使用当前 ipsec.conf 启动原生 IPsec 服务。');
    }
    if (data.enabled)
        add('disable', '关闭开机启动', '下次开机时不再自动启动 IPsec。');
    else
        add('enable', '开启开机启动', '下次开机时自动启动 IPsec。');
    return E('div', { class: 'cbi-section' }, controls);
}

function poolDialog(item, revision, refresh) {
    const start = E('input', { type: 'text', value: item.start, maxlength: 15 });
    const end = E('input', { type: 'text', value: item.end, maxlength: 15 });
    confirmChange('保存地址池', [
        field('连接', txt(item.name)), field('起始 IPv4', start), field('结束 IPv4', end),
        E('p', {}, '请使用 LAN 子网内的空闲地址，避开 DHCP 和手动分配的地址。保存后需启动或重启服务。')
    ], () => pool(item.name, start.value.trim(), end.value.trim(), revision), refresh,
    '地址池已保存。启动或重启服务后，请核对运行中的地址池。');
}

function noteDialog(item, revision, refresh) {
    const input = E('input', { type: 'text', value: item.label || '', maxlength: 64 });
    confirmChange('保存设备备注', [
        field('账号', txt(item.name)), field('设备备注', input),
        E('p', {}, '同一账号的所有连接共用此备注。留空可删除。')
    ], () => note(item.name, input.value.trim(), revision), refresh, '备注已保存。');
}

function dialog(action, item, revision, refresh) {
    const title = { add: '新增账号', reset: '重置密码', delete: '删除账号' }[action];
    const name = E('input', { type: 'text', maxlength: 64, autocomplete: 'off' });
    const kind = E('select', {}, ['XAUTH', 'EAP'].map(k => E('option', { value: k }, [txt(k)])));
    const password = () => E('input', { type: 'password', maxlength: 128, autocomplete: 'new-password' });
    const pass = password(), confirm = password(), error = E('p', { class: 'alert-message error', style: 'display:none' });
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
        let request = 0;
        const refresh = async () => {
            const current = ++request;
            try {
                const result = await status();
                if (current === request) draw(result);
            } catch (_) {
                if (current === request)
                    dom.content(content, E('p', { class: 'alert-message warning' }, '状态获取失败，请重试。'));
            }
        };
        const draw = data => {
            if (data.error) return dom.content(content, E('p', {}, [txt(data.error)]));
            const summary = data.online ? '运行中 · 已建立 ' + data.up + ' · 连接中 ' + data.connecting :
                (data.running === false ? '已停止' : '等待 strongSwan 响应');
            const writable = L.hasViewPermission();
            const managed = writable && !data.serviceWarning && typeof data.running === 'boolean';
            const stats = data.poolStats || [];
            const labels = new Map(data.accounts.map(item => [item.name, item.label]));
            const rows = data.sessions.map(s => [
                s.user || '—', labels.get(s.user) || s.identity || '—',
                s.name + ' #' + s.id, s.peer, s.addresses.join(', ') || '—', s.age,
                s.counters ? bytes(s.rx) : '—', s.counters ? bytes(s.tx) : '—',
                button('详情', () => showDetails(s))
            ]);
            const editable = !data.warning && writable;
            const buttons = item => E('span', {}, [
                button('设备备注', () => noteDialog(item, data.revision, refresh)), txt(' '),
                button('重置密码', () => dialog('reset', item, data.revision, refresh), 'cbi-button-edit'),
                txt(' '), button('删除', () => dialog('delete', item, data.revision, refresh), 'negative')
            ]);
            const nodes = [
                E('h3', {}, 'IPsec 服务'),
                E('p', {}, [txt(summary + ' · 开机启动' + (data.enabled ? '已开启' : '已关闭'))])
            ];
            if (data.serviceWarning)
                nodes.push(E('p', { class: 'alert-message warning' }, [txt(data.serviceWarning)]));
            if (managed) nodes.push(serviceControls(data, refresh));
            nodes.push(
                E('h3', {}, '在线连接'),
                table(['账号', '设备备注 / IKE 身份', '隧道', '对端地址', '远端网段 / 虚拟 IP', '连接时长', '接收', '发送', '操作'],
                    rows, data.up ? '没有可解析的会话详情' : '暂无已建立的连接'),
                E('p', { class: 'cbi-section-descr' }, '优先显示账号备注，未设置时显示对端上报的 IKE 身份。流量按服务器当前子隧道统计。'),
                E('h3', {}, '虚拟 IP 地址池'),
                table(['运行中的地址池', '总容量', '在线租约', '离线租约'],
                    stats.map(p => [p.pool, p.size, p.online, p.offline]), '服务暂未报告地址池')
            );
            if (data.poolWarning) {
                nodes.push(E('p', { class: 'alert-message warning' }, [txt(data.poolWarning)]));
            } else {
                nodes.push(table(['连接', '已保存的起始地址', '结束地址', '状态', '操作'], (data.pools || []).map(p => [
                    p.name, p.start, p.end, stats.some(s => s.pool === p.start + '-' + p.end) ?
                        '已加载' : (data.running ? '运行中未找到此范围' : '待启动'), managed ?
                        button('编辑', () => poolDialog(p, data.poolRevision, refresh)) : '只读'
                ]), '未找到可编辑的 IPv4 地址池'));
            }
            nodes.push(
                E('h3', {}, '本地认证账号'),
                table(['账号', '设备备注', '认证方式', '操作'], data.accounts.map(a =>
                    [a.name, a.label || '—', a.kind, editable ? buttons(a) : '只读']), '没有可识别的本地账号')
            );
            if (data.warning) nodes.push(E('p', { class: 'alert-message warning' }, [txt(data.warning)]));
            if (editable) nodes.push(button('新增账号', () => dialog('add', null, data.revision, refresh), 'positive'));
            dom.content(content, nodes);
        };
        draw(initial);
        poll.add(refresh, 10);
        return E('div', { class: 'cbi-map' }, [
            E('h2', {}, 'StrongSwan 管理'),
            E('div', { class: 'cbi-map-descr' }, [
                txt('原生 ipsec 服务 · 每 10 秒刷新 · (来自 CCC) '),
                E('a', { href: 'https://github.com/CODING-GHOST/luci-ccc/tree/main/luci-app-strongswan-manager#readme',
                    target: '_blank', rel: 'noopener noreferrer' }, '使用说明 ↗'),
                ' · ', E('a', { href: 'https://github.com/CODING-GHOST/luci-ccc',
                    target: '_blank', rel: 'noopener noreferrer' }, 'GitHub 仓库 ↗')
            ]),
            button('立即刷新', refresh), content,
            E('p', { class: 'cbi-section-descr' }, '账号变更立即写入 /etc/ipsec.secrets 并重载认证信息。请使用 HTTPS 管理，避免同时启用 IPsec VPN 服务器插件。')
        ]);
    }
});
