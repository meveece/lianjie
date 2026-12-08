/* 调查问卷：自己做问卷库，发给他做；他也有概率发问卷给我 */
(function () {
    'use strict';

    var CFG = {
        bootChance: 0.18,       // 进站后他会不会发问卷
        bootDelay: [40000, 90000],
        tickMs: 25 * 60 * 1000, // 之后每 25 分钟掷一次
        tickChance: 0.07,
        cooldown: 110 * 60 * 1000
    };
    if (window.BindProb) window.BindProb(CFG, {
        bootChance: 'surveyBoot',
        tickChance: 'surveyTick'
    });

    var DEFAULT_LIB = [
        {
            id: 's1',
            title: '日常小调查',
            qs: [
                { q: '今天心情怎么样？', opts: ['很好', '还行', '有点累', '不太好'] },
                { q: '最近睡得够吗？', opts: ['够', '不够', '看情况'] },
                { q: '有没有想我？', opts: ['想了', '还好', '没想'] }
            ]
        },
        {
            id: 's2',
            title: '恋爱问卷',
            qs: [
                { q: '你最喜欢我哪一点？', opts: ['笑起来', '脾气', '待在我身边', '说不上来'] },
                { q: '吵架之后你一般？', opts: ['先低头', '等我说', '一起冷静', '装作没事'] },
                { q: '最想和我一起做什么？', opts: ['去旅行', '在家躺着', '吃饭', '什么都不做'] }
            ]
        }
    ];

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    function key() {
        try { return getStorageKey('surveyLib') || null; } catch (e) { return null; }
    }

    /* 内存里的那一份：启动时从 IndexedDB / localStorage 里挑出来的 */
    var LIB = null;
    var LIB_DIRTY = false;   // 用户在本次打开里存过东西，内存这份才算最新的
    var LIB_KEY = null;      // 这份属于哪个会话

    function cloneList(x) { return JSON.parse(JSON.stringify(x)); }

    function readLocal() {
        var raw = null;
        try { raw = key() ? localStorage.getItem(key()) : null; } catch (e) { }
        if (raw === null) return null;
        var list = null;
        try { list = JSON.parse(raw); } catch (e) { }
        return Array.isArray(list) ? list : null;
    }

    function idbStore() {
        try { return (typeof localforage !== 'undefined') ? localforage : null; } catch (e) { return null; }
    }

    function idbKey() {
        var k = key();
        return (k || 'surveyLib') + '__idb';
    }

    /* 启动时对齐存储：IndexedDB 优先，第一次把老 localStorage 里的搬过去。
       会话没就绪时 key() 是空的，先等一会儿再来，别拿默认库把真数据盖掉 */
    function bootStore(tries) {
        tries = tries || 0;
        if (!key()) {
            if (tries < 80) setTimeout(function () { bootStore(tries + 1); }, 250);
            return;
        }
        var store = idbStore();
        var local = readLocal();
        if (!store) { if (local && !LIB) LIB = local; return; }
        store.getItem(idbKey()).then(function (v) {
            /* 读盘期间用户已经存过东西，那就以内存这份为准，别再盖回去 */
            if (LIB_DIRTY) {
                try { store.setItem(idbKey(), LIB); } catch (e) { }
                return;
            }
            if (Array.isArray(v)) {
                LIB = v;
                LIB_KEY = key();
                /* localStorage 那份写不进去时，顺手用它给同步读兜个底 */
                var k = key();
                if (k) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } }
            } else if (local) {
                LIB = local;
                try { store.setItem(idbKey(), local); } catch (e) { }
            } else {
                var seed = loadLib();
                try { store.setItem(idbKey(), seed); } catch (e) { }
            }
        }).catch(function () { if (local && !LIB) LIB = local; });
    }
    /* 冷却时间戳跟着问卷库走，库没有键时也别写到奇怪的兜底键上 */
    function atKey() {
        var k = key();
        return k ? k + '_at' : null;
    }

    function loadLib() {
        var k = key();
        /* 换会话了就丢掉上一份，别把别人的问卷库带过来 */
        if (LIB && LIB_KEY !== k) { LIB = null; LIB_DIRTY = false; }
        if (LIB) return cloneList(LIB);
        var local = readLocal();
        if (local) { LIB = local; LIB_KEY = k; return cloneList(local); }
        /* 会话没就绪时别把默认库记进内存，否则会盖掉真存档 */
        if (!k) return cloneList(DEFAULT_LIB);
        LIB = cloneList(DEFAULT_LIB);
        LIB_KEY = k;
        return cloneList(DEFAULT_LIB);
    }

    /* 存完立刻回读核对：本地空间满了是写不进去的，别让它静默失败。
       localStorage 塞满时（图片多、聊天长）自动落到 IndexedDB，长的问卷也存得住 */
    function saveLib(list) {
        var data = cloneList(list);
        LIB = data;
        LIB_DIRTY = true;
        var k = key();
        LIB_KEY = k;
        var localOk = false;
        if (k) {
            var text = JSON.stringify(data);
            try {
                localStorage.setItem(k, text);
                localOk = localStorage.getItem(k) === text;
            } catch (e) { localOk = false; }
        }
        var store = idbStore();
        if (store) {
            try {
                store.setItem(idbKey(), data);
                return true;
            } catch (e) { }
        }
        return localOk;
    }

    function partnerName() {
        try {
            if (typeof settings !== 'undefined' && settings.partnerName) return settings.partnerName;
        } catch (e) { }
        return '对方';
    }

    function notify(t) {
        try {
            if (typeof showNotification === 'function') showNotification(t, 'info', 2200);
            else if (window.showNotification) window.showNotification(t, 'info', 2200);
        } catch (e) { }
    }

    function rand(a, b) { return a + Math.random() * (b - a); }

    function refresh() {
        try { if (typeof renderMessages === 'function') renderMessages(true); } catch (e) { }
        try { if (typeof saveData === 'function') saveData(); } catch (e) { }
    }

    function findMsg(id) {
        try {
            return (messages || []).filter(function (m) { return String(m.id) === String(id); })[0] || null;
        } catch (e) { return null; }
    }

    /* ================= 问卷库面板 ================= */
    var mask = null;

    function close() {
        if (mask && mask.parentNode) mask.remove();
        mask = null;
    }

    function itemHTML(it) {
        var n = (it.qs || []).length;
        return '<div class="sv-item" data-id="' + esc(it.id) + '">' +
            '<div class="sv-item-main"><b>' + esc(it.title) + '</b><em>' + n + ' 题</em></div>' +
            '<div class="sv-item-acts">' +
            '<button class="sv-mini" data-sv-send="' + esc(it.id) + '">发给他</button>' +
            '<button class="sv-mini ghost" data-sv-edit="' + esc(it.id) + '">编辑</button>' +
            '<button class="sv-mini ghost sv-x" data-sv-del="' + esc(it.id) + '" title="删除"><i class="fas fa-times"></i></button>' +
            '</div></div>';
    }

    function open() {
        close();
        var lib = loadLib();
        mask = document.createElement('div');
        mask.className = 'sv-mask';
        mask.innerHTML =
            '<div class="sv-card">' +
            '<div class="sv-head"><span class="sv-title">问卷库</span>' +
            '<button class="tools-sheet-close" data-sv="close"><i class="fas fa-times"></i></button></div>' +
            '<div class="sv-sub">点「发给他」把问卷发过去，他会自己填完</div>' +
            '<div class="sv-list">' +
            (lib.length ? lib.map(itemHTML).join('') : '<div class="sv-empty">库里还是空的，新建一份</div>') +
            '</div>' +
            '<button class="sv-add" data-sv="new"><i class="fas fa-plus"></i> 新建问卷</button>' +
            '</div>';
        document.body.appendChild(mask);

        mask.addEventListener('click', function (e) {
            if (e.target === mask) { close(); return; }
            var b = e.target.closest('[data-sv]');
            if (b) {
                var act = b.dataset.sv;
                if (act === 'close') { close(); return; }
                if (act === 'new') { openEditor(null); return; }
            }
            var del = e.target.closest('[data-sv-del]');
            if (del) { askDel(del.dataset.svDel); return; }
            var send = e.target.closest('[data-sv-send]');
            if (send) { sendToTa(send.dataset.svSend); return; }
            var edit = e.target.closest('[data-sv-edit]');
            if (edit) { openEditor(edit.dataset.svEdit); return; }
        });
    }

    /* ================= 删一份问卷 ================= */
    var delMask = null;

    function closeDelPanel() {
        if (delMask && delMask.parentNode) delMask.remove();
        delMask = null;
    }

    function askDel(id) {
        var it = loadLib().filter(function (x) { return x.id === id; })[0];
        if (!it) return;
        closeDelPanel();
        delMask = document.createElement('div');
        delMask.className = 'sv-mask';
        delMask.innerHTML =
            '<div class="sv-card sv-card-sm">' +
            '<div class="sv-head"><span class="sv-title">删掉这份问卷？</span></div>' +
            '<div class="sv-sub">「' + esc(it.title) + '」· ' + (it.qs || []).length + ' 题，删了就找不回来了</div>' +
            '<div class="sv-row">' +
            '<button class="pe-btn ghost" data-svd="cancel">算了</button>' +
            '<button class="pe-btn danger" data-svd="del">删掉</button>' +
            '</div></div>';
        document.body.appendChild(delMask);
        delMask.addEventListener('click', function (e) {
            if (e.target === delMask) { closeDelPanel(); return; }
            var b = e.target.closest('[data-svd]');
            if (!b) return;
            if (b.dataset.svd === 'cancel') { closeDelPanel(); return; }
            var all = loadLib().filter(function (x) { return x.id !== id; });
            if (!saveLib(all)) { notify('没删掉：本地缓存写不进去，先备份一下再试'); return; }
            closeDelPanel();
            open();
            notify('问卷删掉了');
        });
    }

    /* ================= 编辑问卷 ================= */
    var editMask = null;

    function closeEditor() {
        if (editMask && editMask.parentNode) editMask.remove();
        editMask = null;
    }

    function openEditor(id) {
        closeEditor();
        var lib = loadLib();
        var it = id ? lib.filter(function (x) { return x.id === id; })[0] : null;
        var body = it ? it.qs.map(function (q) {
            return q.q + '｜' + (q.opts || []).join('｜');
        }).join('\n') : '';

        editMask = document.createElement('div');
        editMask.className = 'sv-mask';
        editMask.innerHTML =
            '<div class="sv-card">' +
            '<div class="sv-head"><span class="sv-title">' + (it ? '编辑问卷' : '新建问卷') + '</span>' +
            '<button class="tools-sheet-close" data-sve="close"><i class="fas fa-times"></i></button></div>' +
            '<input class="sv-input" id="sv-title-in" placeholder="问卷标题" value="' + esc(it ? it.title : '') + '">' +
            '<div class="sv-sub">一行一题，用竖线分隔选项：题目｜选项1｜选项2</div>' +
            '<textarea class="sv-ta" id="sv-body-in" spellcheck="false" placeholder="今天心情怎么样？｜很好｜还行｜有点累">' + esc(body) + '</textarea>' +
            '<div class="sv-row">' +
            '<button class="pe-btn ghost" data-sve="cancel">取消</button>' +
            '<button class="pe-btn main" data-sve="save">保存</button>' +
            '</div></div>';
        document.body.appendChild(editMask);

        /* 正文框跟着行数长高，写完能看全，不用在小框里滚动 */
        var ta = editMask.querySelector('#sv-body-in');
        function growTa() {
            ta.style.height = 'auto';
            var cap = Math.round((window.innerHeight || 640) * 0.48);
            ta.style.height = Math.min(Math.max(ta.scrollHeight + 2, 150), cap) + 'px';
        }
        ta.addEventListener('input', growTa);
        growTa();

        editMask.addEventListener('click', function (e) {
            if (e.target === editMask) { closeEditor(); return; }
            var b = e.target.closest('[data-sve]');
            if (!b) return;
            var act = b.dataset.sve;
            if (act === 'close' || act === 'cancel') { closeEditor(); return; }
            var title = String(editMask.querySelector('#sv-title-in').value || '').trim() || '未命名问卷';
            var lines = String(editMask.querySelector('#sv-body-in').value || '').split('\n');
            var qs = [];
            var bad = [];
            lines.forEach(function (line, n) {
                var raw = String(line).trim();
                if (!raw) return;
                var parts = raw.split(/[｜|]/).map(function (s) { return s.trim(); }).filter(Boolean);
                if (parts.length < 2) {
                    var alt = raw.split(/[，,：:]/).map(function (s) { return s.trim(); }).filter(Boolean);
                    if (alt.length >= 2) parts = alt;
                }
                if (parts.length < 2) { bad.push(n + 1); return; }
                var q = parts.shift();
                qs.push({ q: q, opts: parts.slice(0, 5) });
            });
            if (!qs.length) { notify('至少写一题：题目｜选项1｜选项2'); return; }
            var all = loadLib();
            /* 编辑要落在同一个数组里的那一项，否则改完存不进去 */
            var idx = -1;
            if (it) {
                for (var i = 0; i < all.length; i++) {
                    if (all[i].id === it.id) { idx = i; break; }
                }
            }
            var savedId = it ? it.id : 's' + Date.now();
            if (idx >= 0) {
                all[idx].title = title;
                all[idx].qs = qs;
            } else {
                all.push({ id: savedId, title: title, qs: qs });
            }
            if (!saveLib(all)) {
                notify('没存上：本地缓存写不进去，先备份一下再试');
                return;
            }
            closeEditor();
            open();
            var row = document.querySelector('.sv-list [data-sv-edit="' + savedId + '"]');
            var item = row && row.closest('.sv-item');
            if (item) {
                item.classList.add('is-just');
                item.scrollIntoView({ block: 'nearest' });
            }
            notify('已保存 · ' + qs.length + ' 题' + (bad.length ? '，第 ' + bad.join('、') + ' 行没有选项已跳过' : ''));
        });
    }

    /* ================= 发试卷（我 → 他） ================= */
    function sendToTa(id) {
        var it = loadLib().filter(function (x) { return x.id === id; })[0];
        if (!it) return;
        close();
        var msg = {
            id: Date.now() + Math.random(),
            sender: 'user',
            text: '',
            timestamp: new Date(),
            status: 'sent',
            type: 'normal',
            favorited: false,
            note: null,
            special: {
                state: 'pending',
                survey: {
                    title: it.title,
                    qs: JSON.parse(JSON.stringify(it.qs)),
                    to: 'ta',
                    answers: null,
                    result: ''
                }
            }
        };
        addMsg(msg);
        notify('问卷已发给他，去聊天里看');
        setTimeout(function () {
            var m = findMsg(msg.id);
            if (!m || !m.special || m.special.state !== 'pending') return;
            /* 群里每个梦角都能答这份问卷，一人一份，结果按人列出来 */
            var members = [];
            try {
                if (window.cxIsGroup && window.cxIsGroup() && typeof groupChatSettings !== 'undefined' && groupChatSettings && Array.isArray(groupChatSettings.members)) {
                    members = groupChatSettings.members.filter(function (x) { return x && x.name; });
                }
            } catch (e) { }
            var lines = [];
            if (members.length) {
                var by = {};
                members.forEach(function (mem) {
                    var a = m.special.survey.qs.map(function (q) { return Math.floor(Math.random() * (q.opts || []).length); });
                    by[mem.name] = a;
                    lines.push('「' + mem.name + '」做完了 · 共 ' + a.length + ' 题');
                });
                m.special.survey.answersBy = by;
                m.special.survey.answers = by[members[0].name];
            } else {
                var ans = m.special.survey.qs.map(function (q) { return Math.floor(Math.random() * (q.opts || []).length); });
                m.special.survey.answers = ans;
                lines.push('「' + partnerName() + '」做完了 · 共 ' + ans.length + ' 题');
            }
            m.special.state = 'done';
            m.special.survey.result = lines.join(' ｜ ');
            refresh();
        }, (function () {
            /* 答问卷的时长可以在「他的手机 → 概率 → 时长」里改，默认 8 秒 */
            var sec = 8;
            try {
                if (window.ExtraLib && typeof window.ExtraLib.prob === 'function') {
                    var v = Number(window.ExtraLib.prob('surveyAnswerSec', 8));
                    if (v > 0) sec = v;
                }
            } catch (e) { }
            return Math.round(Math.max(1, sec) * 1000 * (0.7 + Math.random() * 0.6));
        })());
    }

    /* ================= 他发问卷给我 ================= */
    function taSend() {
        var lib = loadLib();
        if (!lib.length) return;
        var it = lib[Math.floor(Math.random() * lib.length)];
        var msg = {
            id: Date.now() + Math.random(),
            sender: partnerName(),
            text: '',
            timestamp: new Date(),
            status: 'received',
            type: 'normal',
            special: {
                state: 'pending',
                survey: {
                    title: it.title,
                    qs: JSON.parse(JSON.stringify(it.qs)),
                    to: 'me',
                    answers: null,
                    result: ''
                }
            }
        };
        addMsg(msg);
        var ak = atKey();
        if (ak) { try { localStorage.setItem(ak, String(Date.now())); } catch (e) { } }
        return msg;
    }

    function addMsg(msg) {
        try {
            if (typeof addMessage === 'function') addMessage(msg);
            else if (typeof window.addMessage === 'function') window.addMessage(msg);
        } catch (e) { }
    }

    /* ================= 填写（我答） ================= */
    var fillMask = null;

    function closeFill() {
        if (fillMask && fillMask.parentNode) fillMask.remove();
        fillMask = null;
    }

    function openFill(msgId) {
        var m = findMsg(msgId);
        if (!m || !m.special || !m.special.survey) return;
        if (m.special.state !== 'pending') { notify('这份问卷已经填过了'); return; }
        closeFill();
        var sv = m.special.survey;
        var qHTML = sv.qs.map(function (q, i) {
            var opts = (q.opts || []).map(function (o, j) {
                return '<label class="sv-radio"><input type="radio" name="svq' + i + '" value="' + j + '"><span>' +
                    String.fromCharCode(65 + j) + ' ' + esc(o) + '</span></label>';
            }).join('');
            return '<div class="sv-fq"><div class="sv-qt"><i class="sv-n">' + (i + 1) + '</i>' + esc(q.q) + '</div>' +
                '<div class="sv-radios">' + opts + '</div></div>';
        }).join('');

        fillMask = document.createElement('div');
        fillMask.className = 'sv-mask';
        fillMask.innerHTML =
            '<div class="sv-card">' +
            '<div class="sv-head"><span class="sv-title">问卷 · ' + esc(sv.title) + '</span>' +
            '<button class="tools-sheet-close" data-svf="close"><i class="fas fa-times"></i></button></div>' +
            '<div class="sv-sub">「' + esc(partnerName()) + '」发来的，选完提交</div>' +
            '<div class="sv-fill-body">' + qHTML + '</div>' +
            '<div class="sv-row">' +
            '<button class="pe-btn ghost" data-svf="cancel">取消</button>' +
            '<button class="pe-btn main" data-svf="submit">提交</button>' +
            '</div></div>';
        document.body.appendChild(fillMask);

        fillMask.addEventListener('click', function (e) {
            if (e.target === fillMask) { closeFill(); return; }
            var b = e.target.closest('[data-svf]');
            if (!b) return;
            var act = b.dataset.svf;
            if (act === 'close' || act === 'cancel') { closeFill(); return; }
            var ans = [];
            for (var i = 0; i < sv.qs.length; i++) {
                var picked = fillMask.querySelector('input[name="svq' + i + '"]:checked');
                if (!picked) { notify('第 ' + (i + 1) + ' 题还没选'); return; }
                ans.push(Number(picked.value));
            }
            m.special.state = 'done';
            sv.answers = ans;
            sv.result = '你填完了这 ' + ans.length + ' 题';
            refresh();
            closeFill();
        });
    }

    document.addEventListener('click', function (e) {
        var b = e.target.closest ? e.target.closest('[data-sv-fill]') : null;
        if (!b) return;
        e.preventDefault();
        openFill(b.dataset.svFill);
    }, true);

    /* ================= 启动 ================= */
    function boot() {
        bootStore();
        setTimeout(function () {
            var ak = atKey();
            var at = ak ? (Number(localStorage.getItem(ak)) || 0) : 0;
            if (Date.now() - at < CFG.cooldown) return;
            if (Math.random() < CFG.bootChance) {
                setTimeout(function () {
                    if (Math.random() < CFG.bootChance) taSend();
                }, rand(CFG.bootDelay[0], CFG.bootDelay[1]));
            }
        }, 6000);

        setInterval(function () {
            var ak = atKey();
            var at = ak ? (Number(localStorage.getItem(ak)) || 0) : 0;
            if (Date.now() - at < CFG.cooldown) return;
            if (Math.random() > CFG.tickChance) return;
            taSend();
        }, CFG.tickMs);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }

    window.Survey = { open: open, taSend: taSend, openFill: openFill, lib: loadLib, cfg: CFG };
})();
