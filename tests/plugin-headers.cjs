const fs = require('node:fs');
const assert = require('node:assert/strict');
for (const dir of fs.readdirSync('.').filter(name => name.startsWith('luci-app-'))) {
    assert.ok(fs.existsSync(dir+'/README.md'),dir);
    const menuDir = dir+'/root/usr/share/luci/menu.d';
    const menus = fs.readdirSync(menuDir).filter(file=>file.endsWith('.json'));
    assert.ok(menus.length,dir+' 缺少菜单定义');
    for (const file of menus) {
        const menu = JSON.parse(fs.readFileSync(menuDir+'/'+file,'utf8'));
        for (const [path,item] of Object.entries(menu)) {
            if (item.title == null) continue;
            assert.match(item.title,/^\[[^\[\]]+\]$/,path+' 菜单名称应使用一对半角中括号');
            assert.ok(item.title.slice(1,-1).trim(),path+' 菜单名称不能为空');
        }
    }
    const view = dir+'/htdocs/luci-static/resources/view/'+dir.slice(9)+'.js';
    const source = fs.readFileSync(view,'utf8');
    const title = source.indexOf("E('h2'");
    const description = source.indexOf('cbi-map-descr',title);
    const credit = source.indexOf('(来自 CCC)',description);
    const help = source.indexOf('使用说明',credit);
    assert.ok(title >= 0 && description > title && credit > description && help > credit &&
        source.indexOf('GitHub 仓库',help)>help,dir+' 标题、署名或链接不完整');
    for (const part of ['https://github.com/CODING-GHOST/luci-ccc','/tree/main/'+dir+'#readme',
                        '_blank','noopener noreferrer','↗',' · '])
        assert.ok(source.includes(part),dir+' 缺少 '+part);
}
