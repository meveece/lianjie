/**
 * novel-room.js —— 小说（一起看）
 *
 * 书架 + 阅读器：粘贴正文或上传 txt，自动记住读到哪儿；
 * 阅读时对方会按概率飘弹幕过来（内容优先取当前会话的字卡）。
 */
(function () {
    'use strict';

    const MAX_CHARS = 300000;

    let sheet = null;
    let bound = false;
    let loaded = false;
    let timer = null;
    let data = { books: [], currentId: null };
    let view = 'shelf';
    let saveTick = null;

    /* 他只用自己的字卡说话：库里没有就安静看书，不用系统句子凑 */
    const FALLBACK_LINES = [];

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        })[c]);
    }

    function key() {
        try { return getStorageKey('novelShelf'); } catch (e) { return (window.APP_PREFIX || 'CHAT_APP_V3_') + 'novelShelf'; }
    }

    async function persist() {
        try { await localforage.setItem(key(), data); } catch (e) {
            console.warn('[novel] 保存失败', e);
            showNotification('保存失败，可能是本地空间不足', 'warning', 3000);
        }
    }

    async function load() {
        if (loaded) return;
        try {
            const d = await localforage.getItem(key());
            if (d && typeof d === 'object') {
                data.books = Array.isArray(d.books) ? d.books : [];
                data.currentId = d.currentId || null;
            }
        } catch (e) { console.warn('[novel] 读取失败', e); }
        loaded = true;
    }

    function curBook() {
        return data.books.find(b => b.id === data.currentId) || null;
    }

    /* ---------- 结构 ---------- */
    function build() {
        if (sheet) return sheet;
        sheet = document.createElement('div');
        sheet.id = 'novel-sheet';
        sheet.className = 'rs-hidden';
        sheet.innerHTML = `
            <div class="rs-panel">
                <div class="mm-header">
                    <button class="mm-close" id="nv-back" style="display:none"><i class="fas fa-chevron-left"></i></button>
                    <div class="mm-title" id="nv-title">小 说</div>
                    <button class="mm-close" id="nv-close"><i class="fas fa-times"></i></button>
                </div>

                <!-- 书架 -->
                <div id="nv-shelf">
                    <div class="nv-add">
                        <button class="rs-go" id="nv-add-btn"><i class="fas fa-plus"></i> 添加一本</button>
                        <label class="rs-go rs-go-ghost" style="text-align:center;cursor:pointer;">
                            上传 txt<input type="file" id="nv-file" accept=".txt,text/plain" style="display:none">
                        </label>
                    </div>
                    <div class="nv-form" id="nv-form" style="display:none;">
                        <input class="rs-input" id="nv-new-title" type="text" maxlength="30" placeholder="书名，例如：第一章">
                        <textarea class="rs-input nv-new-text" id="nv-new-text" placeholder="把正文粘贴到这里…"></textarea>
                        <div class="nv-form-actions">
                            <button class="rs-go rs-go-ghost" id="nv-new-cancel">取消</button>
                            <button class="rs-go" id="nv-new-save">存进书架</button>
                        </div>
                    </div>
                    <div class="nv-shelf-list" id="nv-list"></div>
                </div>

                <!-- 阅读 -->
                <div id="nv-reader" style="display:none;">
                    <div class="nv-read-head">
                        <span id="nv-read-title"></span>
                        <span class="nv-progress-label" id="nv-progress-label"></span>
                    </div>
                    <div class="nv-read-body" id="nv-read-body">
                        <div class="nv-text" id="nv-text"></div>
                        <div class="rs-danmaku" id="nv-danmaku"></div>
                    </div>
                    <div class="nv-bar">
                        <div class="nv-bar-fill" id="nv-bar-fill"></div>
                    </div>
                    <div class="rs-sendbox">
                        <input class="rs-input" id="nv-say" type="text" maxlength="40" placeholder="发一条弹幕…">
                        <button class="rs-go rs-go-ghost" id="nv-say-btn">发</button>
                    </div>
                </div>
            </div>`;
        document.body.appendChild(sheet);
        return sheet;
    }

    function renderShelf() {
        const list = document.getElementById('nv-list');
        if (!list) return;
        if (!data.books.length) {
            list.innerHTML = `<div class="rs-empty" style="padding:60px 20px;">书架是空的<br><span style="font-size:10.5px;opacity:.75">点上面「添加一本」，粘贴正文或上传 txt</span></div>`;
            return;
        }
        list.innerHTML = data.books.map(b => `
            <div class="nv-item" data-id="${esc(b.id)}">
                <div class="nv-item-main">
                    <div class="nv-item-title">${esc(b.title)}</div>
                    <div class="nv-item-sub">${Math.round((b.progress || 0) * 100)}% · ${esc((b.content || '').length.toLocaleString())} 字</div>
                </div>
                <button class="nv-del" data-del="${esc(b.id)}" title="删除"><i class="fas fa-trash-can"></i></button>
            </div>`).join('');
    }

    function showShelf() {
        view = 'shelf';
        stopAuto();
        document.getElementById('nv-shelf').style.display = 'block';
        document.getElementById('nv-reader').style.display = 'none';
        document.getElementById('nv-back').style.display = 'none';
        document.getElementById('nv-title').textContent = '小 说';
        renderShelf();
    }

    function showReader(id) {
        const book = data.books.find(b => b.id === id);
        if (!book) return;
        data.currentId = id;
        view = 'read';

        document.getElementById('nv-shelf').style.display = 'none';
        document.getElementById('nv-reader').style.display = 'flex';
        document.getElementById('nv-back').style.display = 'flex';
        document.getElementById('nv-title').textContent = '一起看';
        document.getElementById('nv-read-title').textContent = book.title;

        const textEl = document.getElementById('nv-text');
        textEl.textContent = book.content || '';
        const body = document.getElementById('nv-read-body');

        requestAnimationFrame(() => {
            const max = body.scrollHeight - body.clientHeight;
            body.scrollTop = max > 0 ? max * (book.progress || 0) : 0;
            updateProgressUI(book.progress || 0);
        });

        startAuto();
    }

    function updateProgressUI(p) {
        const fill = document.getElementById('nv-bar-fill');
        const label = document.getElementById('nv-progress-label');
        if (fill) fill.style.width = Math.min(100, Math.max(0, p * 100)) + '%';
        if (label) label.textContent = Math.round(p * 100) + '%';
    }

    /* ---------- 弹幕 ---------- */
    function pickLine() {
        // 优先从当前梦角自己的字卡库里抽（主字卡 + 分组），库空才用兜底句子
        if (typeof window.pickCardLine === 'function') {
            const t = window.pickCardLine(42, FALLBACK_LINES);
            if (t) return t;
        }
        return '';
    }

    function spawn(text, who) {
        const layer = document.getElementById('nv-danmaku');
        if (!layer || !text) return;
        const el = document.createElement('span');
        el.className = 'rs-dm ' + (who === 'me' ? 'rs-dm-me' : 'rs-dm-ta');
        el.textContent = text;
        const dur = 10 + Math.random() * 6;
        el.style.top = (4 + Math.random() * 82) + '%';
        el.style.animationDuration = dur + 's';
        layer.appendChild(el);
        setTimeout(() => { try { el.remove(); } catch (e) { } }, dur * 1000 + 200);
    }

    function startAuto() {
        stopAuto();
        timer = setInterval(() => {
            if (view !== 'read') return;
            if (Math.random() < (typeof window.prob === 'function' ? window.prob('novelTaLine', 0.55) : 0.55)) spawn(pickLine(), 'ta');
        }, 5200);
    }

    function stopAuto() {
        if (timer) { clearInterval(timer); timer = null; }
    }

    /* ---------- 增删 ---------- */
    function openAdd() {
        document.getElementById('nv-form').style.display = 'flex';
        document.getElementById('nv-add-btn').parentElement.style.display = 'none';
        document.getElementById('nv-list').style.display = 'none';
        setTimeout(() => {
            try { document.getElementById('nv-new-text').focus(); } catch (e) { }
        }, 160);
    }

    function closeAdd() {
        const form = document.getElementById('nv-form');
        if (!form) return;
        form.style.display = 'none';
        const addRow = document.getElementById('nv-add-btn').parentElement;
        if (addRow) addRow.style.display = 'flex';
        document.getElementById('nv-list').style.display = 'block';
        document.getElementById('nv-new-title').value = '';
        document.getElementById('nv-new-text').value = '';
    }

    function saveAdd() {
        const title = (document.getElementById('nv-new-title').value || '').trim();
        const content = document.getElementById('nv-new-text').value || '';
        if (!content.trim()) {
            showNotification('正文还是空的', 'warning', 2000);
            return;
        }
        closeAdd();
        addBook(title || '未命名', content);
    }

    function addBook(title, content) {
        let text = String(content).replace(/\r\n/g, '\n');
        if (text.length > MAX_CHARS) {
            text = text.slice(0, MAX_CHARS);
            showNotification(`内容较长，只保留前 ${MAX_CHARS / 10000} 万字`, 'warning', 3500);
        }
        const book = {
            id: 'n' + Date.now().toString(36),
            title: title || '未命名',
            content: text,
            progress: 0,
            ts: Date.now()
        };
        data.books.unshift(book);
        persist();
        renderShelf();
        showReader(book.id);
    }

    async function delBook(id) {
        if (!window.confirm('删除这本书？进度也会一起删掉。')) return;
        data.books = data.books.filter(b => b.id !== id);
        if (data.currentId === id) data.currentId = null;
        await persist();
        renderShelf();
    }

    /* ---------- 事件 ---------- */
    function bind() {
        if (bound) return;
        bound = true;

        document.getElementById('nv-close').addEventListener('click', close);
        sheet.addEventListener('click', (e) => { if (e.target === sheet) close(); });
        document.getElementById('nv-back').addEventListener('click', () => {
            saveProgress();
            showShelf();
        });

        document.getElementById('nv-add-btn').addEventListener('click', openAdd);
        document.getElementById('nv-new-cancel').addEventListener('click', closeAdd);
        document.getElementById('nv-new-save').addEventListener('click', saveAdd);

        document.getElementById('nv-file').addEventListener('change', (e) => {
            const file = e.target.files && e.target.files[0];
            e.target.value = '';
            if (!file) return;
            const reader = new FileReader();
            reader.onload = () => {
                const name = file.name.replace(/\.txt$/i, '');
                addBook(name, reader.result);
            };
            reader.onerror = () => showNotification('文件读取失败', 'error', 2500);
            reader.readAsText(file, 'utf-8');
        });

        document.getElementById('nv-list').addEventListener('click', (e) => {
            const del = e.target.closest('[data-del]');
            if (del) { e.stopPropagation(); delBook(del.dataset.del); return; }
            const item = e.target.closest('[data-id]');
            if (item) showReader(item.dataset.id);
        });

        const body = document.getElementById('nv-read-body');
        body.addEventListener('scroll', () => {
            const max = body.scrollHeight - body.clientHeight;
            const p = max > 0 ? body.scrollTop / max : 0;
            updateProgressUI(p);
            if (saveTick) return;
            saveTick = setTimeout(() => { saveTick = null; saveProgress(p); }, 1200);
        });

        const say = () => {
            const input = document.getElementById('nv-say');
            const v = (input.value || '').trim();
            if (!v) return;
            spawn(v, 'me');
            input.value = '';
        };
        document.getElementById('nv-say-btn').addEventListener('click', say);
        document.getElementById('nv-say').addEventListener('keydown', (e) => { if (e.key === 'Enter') say(); });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && sheet && !sheet.classList.contains('rs-hidden')) close();
        });
    }

    function saveProgress(p) {
        const book = curBook();
        if (!book) return;
        if (typeof p === 'number') {
            book.progress = Math.min(1, Math.max(0, p));
        } else {
            const body = document.getElementById('nv-read-body');
            const max = body.scrollHeight - body.clientHeight;
            if (max > 0) book.progress = Math.min(1, Math.max(0, body.scrollTop / max));
        }
        persist();
    }

    /* ---------- 开关 ---------- */
    async function open() {
        build();
        bind();
        await load();
        sheet.classList.remove('rs-hidden');
        if (data.currentId && data.books.some(b => b.id === data.currentId)) {
            showReader(data.currentId);
        } else {
            showShelf();
        }
    }

    function close() {
        if (!sheet) return;
        if (view === 'read') saveProgress();
        sheet.classList.add('rs-hidden');
        stopAuto();
    }

    window.openNovelRoom = open;
    window.closeNovelRoom = close;
    window.NovelRoom = {
        open, close,
        reload: async () => { loaded = false; data = { books: [], currentId: null }; await load(); showShelf(); }
    };
})();
