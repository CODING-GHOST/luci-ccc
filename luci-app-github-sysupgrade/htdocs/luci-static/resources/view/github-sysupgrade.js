'use strict';
'require view';
'require rpc';
'require ui';
'require dom';

const board = rpc.declare({ object: 'system', method: 'board' });
const method = (method, params) => rpc.declare({ object: 'github.sysupgrade', method, params: params || [] });
const status = method('status');
const credential = method('credential', ['token', 'clear']);
const lookup = method('releases', ['repository', 'asset', 'query', 'tag']);
const configure = method('configure', ['repository', 'asset', 'automatic']);
const download = method('download', ['repository', 'asset', 'tag', 'size', 'digest']);
const discard = method('discard');
const text = value => document.createTextNode(String(value));
const link = (url, label) => E('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, [text(label + ' ↗')]);
const button = (label, fn, style) => E('button', {
    type: 'button', class: 'btn cbi-button ' + (style || ''), click: ui.createHandlerFn(null, fn)
}, label);
const mib = n => (n / 1048576).toFixed(1) + ' MiB';
function buildTime(installed) {
    if (installed.built_at) return installed.built_at;
    // Older ImageBuilder releases use YYYY.MM.DD-HHMM-runID in UTC.
    const match = /^(\d{4})\.(\d\d)\.(\d\d)-(\d\d)(\d\d)-\d+$/.exec(installed.tag || '');
    if (!match || installed.repository !== 'CODING-GHOST/ImmortalWrt-x86-ImageBuilder') return null;
    const date = new Date(Date.UTC(+match[1], +match[2]-1, +match[3], +match[4], +match[5]));
    return date.toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' }).slice(0, 16) + ' UTC+8（根据构建标签）';
}
const releases = repo => 'https://github.com/' + repo + '/releases';
const page = (repo, tag) => releases(repo) + '/tag/' + encodeURIComponent(tag);
const row = (label, value) => E('div', { class: 'cbi-value' }, [
    E('label', { class: 'cbi-value-title' }, label), E('div', { class: 'cbi-value-field' }, value)
]);
const notify = message => ui.addNotification(null, E('p', {}, [text(message)]), 'error');

// Render the common Release Markdown subset without inserting remote HTML.
function notes(body) {
    const lines = (body || '本次发布未填写发行说明。').replace(/\r/g, '').split('\n');
    const nodes = [];
    let table, code;
    const inline = s => s.replace(/<\/?code>|\*\*|`/g, '').replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g, '$1');
    for (const line of lines) {
        if (line.startsWith('```')) {
            if (code) code = null;
            else nodes.push(code = E('pre'));
            table = null;
        } else if (code) code.appendChild(text(line + '\n'));
        else if (line.trim().startsWith('|')) {
            if (/^[| :\t-]+$/.test(line)) continue;
            if (!table) nodes.push(table = E('table', { class: 'table' }));
            table.appendChild(E('tr', { class: 'tr' }, line.trim().replace(/^\||\|$/g, '').split('|')
                .map(s => E('td', { class: 'td' }, [text(inline(s.trim()))]))));
        } else {
            table = null;
            if (line.trim()) nodes.push(E(/^#+ /.test(line) ? 'h4' : 'p', {}, [text(inline(line.replace(/^#+ /, '')))]));
        }
    }
    return E('div', { class: 'ccc-release-notes' }, nodes);
}

async function browserQuery(repo, path) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
        const r = await fetch('https://api.github.com/repos/' + repo + '/releases' + path, {
            cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: controller.signal
        });
        if (!r.ok) throw new Error(r.status === 403 || r.status === 429 ? 'GitHub API 访问受限，请稍后重试。' :
            r.status === 404 ? '未找到公开仓库或正式发行版。' : 'GitHub HTTP ' + r.status);
        return await r.json();
    } finally { clearTimeout(timer); }
}

return view.extend({
    handleSave: null, handleSaveApply: null, handleReset: null,
    load() { return Promise.all([board(), status()]); },
    render([info, cfg]) {
        if (cfg.error || !cfg.job) return E('p', {}, [text(cfg.error || '无法读取更新服务，请检查 rpcd。')]);
        const repo = cfg.repository, asset = cfg.asset, installed = cfg.installed || {};
        const current = installed.tag && installed.repository;
        const built = buildTime(installed);
        let resume;
        try {
            const saved = JSON.parse(sessionStorage.getItem('router.upgrade.plan'));
            if (window.location.hash === '#resume-upgrade' && saved?.token && Date.now()-saved.created < 86400000 &&
                saved.github?.repository === repo && saved.github.asset === asset && /^[a-f0-9]{64}$/.test(saved.github.digest))
                resume = saved.github;
        } catch {}
        const writable = L.hasViewPermission();
        const secret = E('input', { type: 'password', class: 'cbi-input-text', autocomplete: 'new-password',
            placeholder: '留空保留原值', maxlength: 255, spellcheck: 'false' });
        const tokenState = E('span', { 'aria-live': 'polite' });
        function showToken(value) {
            tokenState.textContent = value === null ? '文件或权限异常，当前匿名查询' : value ? '已配置' : '未配置';
        }
        showToken(cfg.configured);
        async function updateToken(clear) {
            const value = clear ? '' : secret.value.trim();
            if (!clear && !value) return notify('请先输入 Token，原值未修改。');
            if (clear && !window.confirm('清除所有 luci-ccc 插件共享的 GitHub Token？')) return;
            secret.value = '';
            try {
                const result = await credential(value, clear);
                if (!result.ok) return notify(result.error || '保存失败');
                cfg.configured = result.configured;
                showToken(result.configured);
                ui.addNotification(null, E('p', {}, clear ? '共享 Token 已清除。' : '共享 Token 已保存，请检查更新以验证。'), 'info');
            } catch { notify('操作失败，请刷新并检查 Token 状态。'); }
        }
        const source = E('input', { type: 'text', class: 'cbi-input-text', placeholder: 'owner/repo', value: repo });
        const filename = E('input', { type: 'text', class: 'cbi-input-text', placeholder: 'firmware.img.gz', value: asset });
        const auto = E('input', { type: 'checkbox' });
        auto.checked = cfg.automatic;
        const save = button('保存设置', async () => {
            const r = await configure(source.value.trim().replace(/^https:\/\/github\.com\//i, '').replace(/\/$/, ''),
                filename.value.trim(), auto.checked);
            if (r.ok) window.location.reload();
            else notify(r.error || '保存失败');
        }, 'cbi-button-apply');
        const settings = E('details', { class: 'cbi-section', style: 'padding:1em' }, [
            E('summary', { style: 'cursor:pointer;font-weight:600' }, '更新设置'),
            row('GitHub 公开仓库', [source]), row('镜像文件名', [filename]),
            row('自动检查', [E('label', {}, [auto, ' 打开本页时查询最新正式版'])]),
            E('p', {}, '仅使用信任的仓库。镜像需配套同名 .sha256 文件。保存设置不会刷写固件。'), save,
            E('h4', {}, 'luci-ccc 共享凭据'),
            row('GitHub Token', writable ? [secret, '　', tokenState] : [tokenState]),
            E('p', {}, '可选，用于缓解 API 限流。请通过 HTTPS 输入仅可读取公开仓库的 Token。单独保存到路由器后不回显。'),
            ...(writable ? [button('保存 Token', () => updateToken(false)), '　',
                button('清除 Token', () => updateToken(true), 'cbi-button-negative')] : [])
        ]);
        settings.open = !repo || !asset;
        save.disabled = !writable;
        const panel = E('div', { 'aria-live': 'polite' });
        const task = E('div');
        const selector = E('select', { class: 'cbi-input-select', 'aria-label': '选择发行版本' });
        let versions = [], job = cfg.job, downloadButton;
        async function refresh() {
            try {
                const next = await status();
                if (!next.job) throw new Error(next.error);
                job = next.job;
                showTask();
            } catch { notify('获取下载状态失败，请刷新页面。'); }
        }
        function showTask() {
            const busy = job.phase === 'downloading';
            if (downloadButton) downloadButton.disabled = !writable || busy || job.phase === 'ready';
            const children = [];
            if (busy) {
                const received = Math.max(0, job.received || 0);
                const total = job.size;
                // 下载满额只表示收到全部字节，校验结果仍以路由器返回的状态为准。
                const complete = received >= total;
                const percent = complete ? '100%' : Math.min(99.9, received * 100 / total).toFixed(1) + '%';
                children.push(E('div', { class: 'ccc-download' }, [
                    E('div', { class: 'spinning' }, [text((complete ? '正在校验 ' : '正在下载 ') + job.tag)]),
                    E('div', { class: 'ccc-transfer' }, [
                        E('span', {}, [text(mib(received) + ' / ' + mib(total))]),
                        E('strong', {}, [text(percent)])
                    ]),
                    E('progress', { 'aria-label': '固件下载进度', max: total, value: Math.min(received, total) })
                ]));
                setTimeout(refresh, 2000);
            }
            if (job.phase === 'failed') children.push(E('p', { class: 'alert-message danger' }, [text(job.error)]));
            if (job.phase === 'ready') {
                children.push(E('p', {}, [text(job.tag + '　' + job.asset + '　SHA-256 校验通过')]),
                    E('code', { style: 'overflow-wrap:anywhere' }, [text(job.sha256)]));
                if (cfg.protected && writable) children.push(E('p', {}, [
                    E('a', { class: 'btn cbi-button cbi-button-action',
                        href: L.url('admin/system/flash') + '#github-' + job.sha256 }, '进入分区检查与升级确认')
                ]));
            }
            if (writable && !busy && job.phase !== 'idle') children.push(button('清理临时文件', async () => {
                const r = await discard();
                if (!r.ok) notify(r.error);
                await refresh();
            }));
            dom.content(task, children);
        }
        function showVersion() {
            const v = versions[+selector.value];
            if (!v) return;
            const file = v.assets.find(a => a.name === asset);
            const sum = v.assets.find(a => a.name === asset + '.sha256');
            const base = releases(repo) + '/download/' + encodeURIComponent(v.tag_name) + '/';
            const actions = [];
            if (file) actions.push(link(base + asset, '下载镜像'), '　');
            if (sum) actions.push(link(base + asset + '.sha256', '校验文件'));
            if (file && sum && cfg.protected && writable) {
                const original = resume?.tag === v.tag_name;
                downloadButton = button(original ? '重新下载原版本并校验' : '下载到路由器并校验', async () => {
                    const r = await download(repo, asset, v.tag_name, file.size, original ? 'sha256:' + resume.digest : file.digest || '');
                    if (!r.ok) notify(r.error);
                    await refresh();
                }, 'cbi-button-action');
                downloadButton.disabled = ['ready','downloading'].includes(job.phase);
                actions.unshift(downloadButton, '　');
            }
            dom.content(panel, [
                E('h3', {}, [text(v.name || v.tag_name), '　', link(page(repo, v.tag_name), '查看 Release')]),
                E('p', {}, [text(new Date(v.published_at).toLocaleString() + '　' + asset + (file ? '　' + mib(file.size) : ''))]),
                E('p', {}, actions),
                file && sum ? null : E('p', { class: 'alert-message warning' }, '此版本缺少指定镜像或同名 .sha256 文件。'),
                E('h4', {}, '发行说明'), notes(v.body)
            ].filter(Boolean));
        }
        selector.addEventListener('change', showVersion);
        const message = E('p', { 'aria-live': 'polite' });
        const check = button('检查更新', async () => {
            const sources = new Set();
            let cachedLatest = false;
            async function query(kind, tag = '') {
                let result;
                if (writable) {
                    try { result = await lookup(repo, asset, kind, tag); } catch {}
                }
                if (result?.data && result.source !== 'cache') {
                    sources.add(result.source === 'token' ? '路由器（Token）' :
                        result.source === 'ipv4' ? '路由器（IPv4 匿名重试）' : '路由器（匿名）');
                    return result.data;
                }
                try {
                    const path = kind === 'latest' ? '/latest' : kind === 'history' ? '?per_page=30' : '/tags/' + encodeURIComponent(tag);
                    const data = await browserQuery(repo, path);
                    sources.add('浏览器（匿名）');
                    return data;
                } catch (e) {
                    if (result?.source !== 'cache') throw e;
                    if (kind === 'latest') cachedLatest = true;
                    sources.add((kind === 'latest' ? '版本' : '历史') + '缓存 ' + new Date(result.timestamp * 1000).toLocaleString());
                    return result.data;
                }
            }
            message.textContent = '正在查询 GitHub…';
            dom.content(panel, []);
            dom.content(selector, []);
            try {
                const latest = await query('latest');
                versions = [latest];
                let warning = '';
                try {
                    const history = await query('history');
                    versions.push(...history.filter(v => !v.draft && !v.prerelease && v.tag_name !== latest.tag_name));
                } catch { warning = '　历史版本暂不可用。'; }
                if (resume && !versions.some(v => v.tag_name === resume.tag)) {
                    const prior = await query('tag', resume.tag);
                    if (prior.tag_name !== resume.tag || prior.draft || prior.prerelease)
                        throw new Error('原版本不再是正式发行版。');
                    versions.push(prior);
                }
                versions.forEach((v, i) => selector.appendChild(E('option', { value: String(i) },
                    [text(v.tag_name + (i === 0 ? (cachedLatest ? '（缓存）' : '（最新）') : '') + (current === repo && installed.tag === v.tag_name ? '（当前）' : ''))])));
                message.textContent = (cachedLatest ? '实时查询失败，无法确认最新版本。' : !current ? '当前固件未记录发布标签，无法自动比较。' :
                    current !== repo ? '当前固件与更新源来自不同仓库。' :
                    installed.tag === latest.tag_name ? '当前固件已是最新正式版。' :
                    '最新正式版与当前版本不同，请核对发布日期和分区布局。') + warning;
                selector.value = resume ? String(versions.findIndex(v => v.tag_name === resume.tag)) : '0';
                if (resume) message.textContent = '已选中调整前的版本 ' + resume.tag + '。请重新下载并校验，之后仍需确认刷写。';
                message.textContent += '　来源：' + [...sources].join('、');
                if (cfg.configured && !sources.has('路由器（Token）') && writable)
                    message.textContent += '。带 Token 查询未成功，请检查网络、令牌有效期与限额。';
                showVersion();
            } catch (e) {
                message.textContent = '查询失败。' + e.message + ' 可直接访问发布页或使用下方直链，请手动核对版本与 SHA-256。';
                const path = resume ? '/download/' + encodeURIComponent(resume.tag) + '/' : '/latest/download/';
                const direct = releases(repo) + path + encodeURIComponent(asset);
                dom.content(panel, [link(direct, resume ? '原版本镜像 ' + resume.tag : '最新镜像'), '　',
                    link(direct + '.sha256', '校验文件'), ...(resume ? [E('p', {}, [text('原 SHA-256：' + resume.digest)])] : [])]);
            }
        }, 'cbi-button-action');
        check.disabled = !repo || !asset;
        showTask();
        if ((resume || cfg.automatic) && repo && asset) setTimeout(() => check.click(), 0);
        const docs = 'https://github.com/CODING-GHOST/luci-ccc';
        const map = E('div', { class: 'cbi-map ccc-ota' }, [
            E('h2', {}, 'GitHub 固件更新'),
            E('p', { class: 'cbi-map-descr' }, ['查询正式发行版，核对镜像后由你确认升级。升级前请备份配置和数据。 ',
                '(来自 CCC) ', link(docs + '/tree/main/luci-app-github-sysupgrade#readme', '使用说明'), ' · ', link(docs, 'GitHub 仓库')]),
            E('div', { class: 'cbi-section' }, [
                E('h3', {}, '当前固件'),
                row('系统版本', [text([info.release.distribution, info.release.version, info.release.revision, info.release.target].join(' '))]),
                ...(built ? [row('固件构建时间', [text(built)])] : []),
                row('当前 Release', current ? [link(page(current, installed.tag), installed.tag)] : '未记录发布标签'),
                row('更新来源', repo ? [link(releases(repo), repo), '　', link(releases(repo) + '/latest', '最新发布页')] : '请先配置更新源')
            ]),
            settings,
            E('style', {}, [text(`
                .ccc-ota { overflow-wrap:anywhere }
                .ccc-ota select { max-width:100%; min-width:0 }
                .ccc-ota .ccc-download { max-width:42rem; margin:1em 0; display:grid; gap:.45em; font-variant-numeric:tabular-nums }
                .ccc-ota .ccc-transfer { display:flex; justify-content:space-between; gap:.5em; flex-wrap:wrap }
                .ccc-ota .ccc-download progress { display:block; width:100%; min-width:0; height:.85rem; accent-color:#159879 }
                .ccc-ota .ccc-release-notes { min-height:26em; min-height:max(26em,calc(100dvh - var(--notes-top, 100dvh) - 5rem)); line-height:1.65 }
                .ccc-release-notes pre { white-space:pre-wrap; overflow-wrap:anywhere; max-height:none; overflow:visible }
                .ccc-release-notes .table { width:100%; max-width:100%; min-width:0; overflow:visible }
                .ccc-release-notes .td { min-width:0; white-space:normal; overflow-wrap:anywhere }
            `)]),
            E('div', { class: 'cbi-section' }, [
                E('h3', {}, '可用版本'), E('p', {}, [check, '　', selector]), message,
                cfg.protected ? E('p', {}, '下载完成后仍需进入系统升级页，检查分区并确认刷写。') :
                    E('p', { class: 'alert-message warning' }, '当前固件未接入分区保护，仅提供浏览器下载。请勿在未核对分区布局时刷写。'),
                task, panel
            ])
        ]);
        // Recalculate after a version change or when the settings above the notes expand.
        if (typeof ResizeObserver !== 'undefined') {
            new ResizeObserver(() => requestAnimationFrame(() => {
                const body = panel.querySelector('.ccc-release-notes');
                if (body) body.style.setProperty('--notes-top', Math.round(body.getBoundingClientRect().top + window.scrollY) + 'px');
            })).observe(map);
        }
        return map;
    }
});
