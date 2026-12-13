'use strict';
'require view';
'require rpc';
'require ui';
'require poll';

const fields = ['efi', 'root', 'gap', 'size'];
function method(name, params) {
    return rpc.declare({object: 'partition.manager', method: name, params: params || []});
}
const inspect = method('inspect'), statusCall = method('status');
const preview = method('preview', fields);
const start = method('start', fields.concat(['token','confirm','password']));
const mib = n => (n / 1048576).toFixed(1) + ' MiB';
const sector = n => mib(n * 512);
const button = (caption, fn, style) => E('button', {
    type: 'button', class: 'btn cbi-button ' + (style || ''), click: fn
}, caption);

function mapDisk(i, p) {
    const lengths = [i.rootStart-i.efiStart, i.systemEnd-i.rootStart,
        p.start-i.systemEnd, p.end-p.start, i.last-p.end];
    const labels = ['EFI','当前系统','前方空闲','ext4 数据','尾部空闲'];
    const colors = ['#486cb5','#177b81','#a7b6c2','#5b48aa','#a7b6c2'];
    const bars = [], notes = [];
    lengths.forEach((n,k) => {
        if (!n) return;
        const text = labels[k] + ' ' + sector(n);
        bars.push(E('div', {title:text, style:'min-width:4px;flex:'+n+';background:'+colors[k]}));
        notes.push(E('span', {style:'margin-right:1em;display:inline-block'}, [
            E('span',{style:'color:'+colors[k]},'■ '),text
        ]));
    });
    return E('div',{},[E('div',{style:'display:flex;height:20px;overflow:hidden;border-radius:5px;margin:.7em 0;gap:2px'},bars),E('p',{},notes)]);
}

return view.extend({
    load: function() { return Promise.all([inspect(),statusCall()]); },
    render: function(data) {
        const i=data[0], details=E('div'), report=E('div'), controls=[];
        const box=E('div', {class:'cbi-map'}, [
            E('h2',{},'分区管理'), report,
            E('p',{},'调整系统盘第三分区，为后续固件升级留出连续空间。此操作不会安装固件或修改 EFI、根分区的大小。')
        ]);
        const update=s => {
            const active=!['idle','done','failed'].includes(s.phase);
            controls.forEach(el => el.disabled = active);
            const lines=[E('strong',{},s.message || s.error || '尚未执行任务')];
            if (s.phase==='move' && s.total)
                lines.push(E('p',{},'已搬移 '+mib(s.done)+' / '+mib(s.total)+' · '+Math.floor(100*s.done/s.total)+'%'));
            if (s.phase==='blocked') lines.push(E('p',{},'请停止写入并通过 SSH 检查任务记录。禁止直接恢复旧 GPT。'));
            if (s.phase==='reboot') lines.push(E('p',{},'设备重启后请刷新页面，核对分区和挂载结果。'));
            report.className='alert-message '+(['failed','blocked'].includes(s.phase)?'danger':'notice');
            report.replaceChildren(...lines);
        };
        const notify = e => ui.addNotification(null,E('p',{},e.message || '请求失败'));
        if (i.error) box.appendChild(E('p',{class:'alert-message warning'},i.error));
        else {
            box.appendChild(E('h3',{},'/dev/'+i.disk+' · /dev/'+i.part+' · '+(i.mount || '未挂载')));
            box.appendChild(mapDisk(i,i));
            box.appendChild(E('p',{},'ext4 已使用约 '+mib(i.used)+'，分区起始扇区 '+i.start+'。'));
            const inputs=[
                ['计划 EFI 大小',32,1024,128],
                ['计划根分区大小',512,32768,4096],
                ['升级后额外预留空间',0,1048576,4096],
                ['数据分区容量（0 表示占满剩余空间）',0,2147483647,0]
            ].map(([title,min,max,value]) => {
                const input=E('input',{type:'number', min:min, max:max, step:1, required:true,
                    value:value, class:'cbi-input-text', input:() => details.replaceChildren()});
                box.appendChild(E('div',{class:'cbi-value'},[
                    E('label',{class:'cbi-value-title'},title),
                    E('div',{class:'cbi-value-field'},[input,' MiB'])
                ]));
                controls.push(input);
                return input;
            });
            const show=async () => {
                try {
                    if (!inputs.every(el=>el.reportValidity())) return;
                    const values=inputs.map(el=>Number(el.value));
                    const result=await preview(...values);
                    if (result.error) throw new Error(result.error);
                    const p=result.spec, device=result.info;
                    const review=() => {
                        const pass=E('input',{type:'password',autocomplete:'off',placeholder:'本机 root 密码'});
                        const ack=E('input',{type:'checkbox'});
                        const cancel=button('取消',()=>{pass.value='';ui.hideModal();});
                        const submit=button('确认调整并自动重启',async () => {
                            if (!ack.checked || !pass.value) return notify(new Error('请确认已备份数据并输入 root 密码。'));
                            try {
                                submit.disabled=cancel.disabled=true;
                                const req=start(...values,p.token,true,pass.value);
                                pass.value='';
                                const res=await req;
                                if (!res.ok) throw new Error(res.error || '请求被拒绝');
                                ui.hideModal();
                                details.replaceChildren();
                                update({phase:'queued',message:'任务已提交，请勿断电或升级固件。'});
                            } catch(e) { notify(e); }
                            finally { pass.value=''; submit.disabled=cancel.disabled=false; }
                        },'cbi-button-negative');
                        ui.showModal('确认调整 /dev/'+device.part,[
                            E('p',{},'起始扇区 '+device.start+' → '+p.start+'，目标容量 '+mib(p.capacity)+'。'),
                            E('p',{class:'alert-message danger'},'将暂停存储服务并卸载数据分区。断电或磁盘错误可能导致数据丢失。完成后自动重启，网络会暂时中断。请使用可信 HTTPS 连接。'),
                            E('label',{},[ack,' 我已验证独立备份并接受数据丢失风险']),
                            E('p',{},pass), E('div',{class:'right'},[cancel,' ',submit])
                        ]);
                    };
                    const confirm=button('检查风险并确认',review,'cbi-button-action');
                    confirm.disabled=!L.hasViewPermission();
                    details.replaceChildren(E('h3',{},'调整后，刷写新固件前'),mapDisk(device,p),
                        E('p',{},'起点 '+p.start+'，末扇区 '+(p.end-1)+'。'+(p.shift ? (p.shift>0?'向后':'向前')+'移动 '+sector(Math.abs(p.shift)):'起点不变')+'。'),confirm);
                } catch(e) {details.replaceChildren(); notify(e);}
            };
            const planButton=button('预览调整',show,'cbi-button-action');
            controls.push(planButton);
            box.appendChild(planButton);
            box.appendChild(details);
        }
        update(data[1]);
        poll.add(()=>statusCall().then(update).catch(()=>{report.textContent='连接暂时中断，恢复后请核对任务状态。';}),5);
        return box;
    },
    handleSave:null, handleSaveApply:null, handleReset:null
});
