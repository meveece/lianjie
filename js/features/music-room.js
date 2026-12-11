/**
 * music-room.js —— 音乐（一起听）
 *
 * 玩法：贴一个链接就能听（网易云单曲 / 歌单、B站视频、直链音频），
 * 舞台上方会飘「对方」的弹幕，内容优先从当前会话的字卡池里抽，
 * 相当于 TA 一边听一边跟你说话。也可以自己发弹幕。
 */
(function () {
    'use strict';

    let sheet = null;
    let bound = false;
    let loaded = false;
    let timer = null;
    let suppressClick = false;
    let data = { current: null, history: [] };

    /* 他只用自己的字卡说话：库里没有就安静听歌，不用系统句子凑 */
    const FALLBACK_LINES = [];

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        })[c]);
    }

    function key() {
        try { return getStorageKey('musicRoom'); } catch (e) { return (window.APP_PREFIX || 'CHAT_APP_V3_') + 'musicRoom'; }
    }

    async function persist() {
        try { await localforage.setItem(key(), data); } catch (e) { console.warn('[music] 保存失败', e); }
    }

    async function load() {
        if (loaded) return;
        try {
            const d = await localforage.getItem(key());
            if (d && typeof d === 'object') {
                data.current = d.current || null;
                data.history = Array.isArray(d.history) ? d.history : [];
            }
        } catch (e) { console.warn('[music] 读取失败', e); }
        loaded = true;
    }

    /* ---------- 链接解析 ---------- */
    function parseLink(raw) {
        let text = (raw || '').trim();
        if (!text) return null;

        // 支持「歌名 链接」的写法
        let title = '';
        const parts = text.split(/\s+/);
        const urlToken = parts.find(p => /^https?:\/\//i.test(p) || /^\/\//.test(p) || /\.(mp3|m4a|aac|ogg|wav|flac)(\?|#|$)/i.test(p));
        if (urlToken) {
            text = urlToken;
            title = parts.filter(p => p !== urlToken).join(' ');
        }
        if (!/^https?:\/\//i.test(text) && text.indexOf('//') !== 0) {
            if (/\.(mp3|m4a|aac|ogg|wav|flac)(\?|#|$)/i.test(text)) {
                text = 'https://' + text.replace(/^\/+/, '');
            }
        }

        // 网易云
        let m = text.match(/music\.163\.com.*?[?&#]id=(\d+)/i);
        if (m) {
            const isPlaylist = /playlist|discover\/toplist|my\/music/i.test(text);
            return {
                kind: 'netease',
                id: m[1],
                embed: `https://music.163.com/outchain/player?type=${isPlaylist ? 0 : 2}&id=${m[1]}&auto=1&height=86`,
                title: title || (isPlaylist ? `网易云 · 歌单 ${m[1]}` : `网易云 · 单曲 ${m[1]}`)
            };
        }

        // B站
        m = text.match(/(BV[0-9A-Za-z]{8,})/);
        if (m) {
            return {
                kind: 'bilibili',
                id: m[1],
                embed: `https://player.bilibili.com/player.html?bvid=${m[1]}&autoplay=1&danmaku=0`,
                title: title || `B站 · ${m[1]}`
            };
        }

        // QQ音乐
        m = text.match(/y\.qq\.com.*songDetail\/([0-9A-Za-z]+)/i);
        if (m) {
            return {
                kind: 'qq',
                id: m[1],
                embed: '',
                title: title || `QQ音乐 · ${m[1]}`
            };
        }

        // 直链音频
        if (/\.(mp3|m4a|aac|ogg|wav|flac)(\?|#|$)/i.test(text)) {
            return { kind: 'audio', id: '', embed: text, title: title || '本地音频链接' };
        }

        // 其它：当作可嵌入页面
        return { kind: 'other', id: '', embed: text, title: title || '外链' };
    }

    /* ---------- 结构 ---------- */
    function build() {
        if (sheet) return sheet;
        sheet = document.createElement('div');
        sheet.id = 'music-sheet';
        sheet.className = 'rs-hidden';
        sheet.innerHTML = `
            <div class="rs-panel">
                <div class="mm-header">
                    <div class="mm-title">音 乐</div>
                    <button class="mm-close" id="mr-close"><i class="fas fa-times"></i></button>
                </div>

                <div class="rs-linkbox">
                    <input class="rs-input" id="mr-url" type="text" placeholder="贴链接，例如 网易云歌曲 / B站视频 / mp3 直链">
                    <button class="rs-go" id="mr-go">一起听</button>
                </div>
                <div class="rs-hint">支持网易云、B站、直链音频；也可以写成「歌名 链接」</div>

                <div class="rs-stage" id="mr-stage">
                    <div class="rs-player" id="mr-player">
                        <div class="rs-idle"><i class="fas fa-headphones"></i><span>还没有一起听什么</span></div>
                    </div>
                    <div class="rs-danmaku" id="mr-danmaku"></div>
                </div>

                <div class="rs-now" id="mr-now"></div>

                <div class="rs-sendbox">
                    <input class="rs-input" id="mr-say" type="text" maxlength="40" placeholder="发一条弹幕…">
                    <button class="rs-go rs-go-ghost" id="mr-say-btn">发</button>
                </div>

                <div class="rs-history-title">一起听过的 <span style="opacity:.5">· 长按可移除</span></div>
                <div class="rs-history" id="mr-history"></div>
            </div>`;
        document.body.appendChild(sheet);
        return sheet;
    }

    function renderPlayer() {
        const player = document.getElementById('mr-player');
        if (!player) return;
        const cur = data.current;
        if (!cur) {
            player.innerHTML = `<div class="rs-idle"><i class="fas fa-headphones"></i><span>还没有一起听什么</span></div>`;
            document.getElementById('mr-now').textContent = '';
            return;
        }

        if (cur.kind === 'audio') {
            player.innerHTML = `<audio controls autoplay src="${esc(cur.embed)}" style="width:100%;"></audio>`;
        } else if (cur.kind === 'qq') {
            player.innerHTML = `<div class="rs-idle"><i class="fas fa-link"></i><span>QQ音乐不支持内嵌播放</span><em>换个网易云或 B站链接吧</em></div>`;
        } else if (cur.kind === 'other') {
            player.innerHTML = `<iframe src="${esc(cur.embed)}" allow="autoplay" style="width:100%;height:100%;border:0;"></iframe>`;
        } else {
            const h = cur.kind === 'netease' ? 110 : 210;
            player.innerHTML = `<iframe src="${esc(cur.embed)}" allow="autoplay; encrypted-media" style="width:100%;height:${h}px;border:0;" scrolling="no"></iframe>`;
        }
        document.getElementById('mr-now').innerHTML = `<i class="fas fa-music"></i> 正在一起听 · ${esc(cur.title)}`;
    }

    function renderHistory() {
        const box = document.getElementById('mr-history');
        if (!box) return;
        if (!data.history.length) {
            box.innerHTML = `<div class="rs-empty">还没有记录</div>`;
            return;
        }
        box.innerHTML = data.history.slice(0, 8).map((h, i) => `
            <button class="rs-his-item" data-idx="${i}">
                <i class="fas fa-play"></i><span>${esc(h.title)}</span>
            </button>`).join('');
    }

    async function removeHistory(idx) {
        const h = data.history[idx];
        if (!h) return;
        const yes = window.confirm(`从「一起听过的」里移除\n「${h.title}」？`);
        if (!yes) return;
        data.history.splice(idx, 1);
        await persist();
        renderHistory();
        showNotification('已移除', 'success', 1600);
    }

    /* ---------- 弹幕 ---------- */
    function pickPartnerLine() {
        // 只用当前梦角自己的字卡库；库空就不发弹幕，不用系统句子凑
        if (typeof window.pickCardLine === 'function') {
            const t = window.pickCardLine(42, FALLBACK_LINES);
            if (t) return t;
        }
        return '';
    }

    function spawn(text, who) {
        const layer = document.getElementById('mr-danmaku');
        if (!layer || !text) return;
        const el = document.createElement('span');
        el.className = 'rs-dm ' + (who === 'me' ? 'rs-dm-me' : 'rs-dm-ta');
        el.textContent = text;
        const top = 6 + Math.random() * 62;
        const dur = 9 + Math.random() * 5;
        el.style.top = top + '%';
        el.style.animationDuration = dur + 's';
        layer.appendChild(el);
        setTimeout(() => { try { el.remove(); } catch (e) { } }, dur * 1000 + 200);
    }

    function startAuto() {
        stopAuto();
        timer = setInterval(() => {
            if (Math.random() < (typeof window.prob === 'function' ? window.prob('musicTaLine', 0.6) : 0.6)) spawn(pickPartnerLine(), 'ta');
        }, 4200);
    }

    function stopAuto() {
        if (timer) { clearInterval(timer); timer = null; }
    }

    /* ---------- 动作 ---------- */
    async function play(raw) {
        const parsed = parseLink(raw);
        if (!parsed) {
            showNotification('先贴个链接吧', 'warning', 2000);
            return;
        }
        data.current = parsed;
        data.history = [{ ...parsed, ts: Date.now() }].concat(
            data.history.filter(h => h.embed !== parsed.embed)
        ).slice(0, 20);
        await persist();
        renderPlayer();
        renderHistory();
        document.getElementById('mr-url').value = '';
        startAuto();
        spawn('我来了。', 'ta');
    }

    function bind() {
        if (bound) return;
        bound = true;

        document.getElementById('mr-close').addEventListener('click', close);
        sheet.addEventListener('click', (e) => { if (e.target === sheet) close(); });

        const go = () => play(document.getElementById('mr-url').value);
        document.getElementById('mr-go').addEventListener('click', go);
        document.getElementById('mr-url').addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });

        const say = () => {
            const input = document.getElementById('mr-say');
            const v = (input.value || '').trim();
            if (!v) return;
            spawn(v, 'me');
            input.value = '';
        };
        document.getElementById('mr-say-btn').addEventListener('click', say);
        document.getElementById('mr-say').addEventListener('keydown', (e) => { if (e.key === 'Enter') say(); });

        document.getElementById('mr-history').addEventListener('click', (e) => {
            const btn = e.target.closest('[data-idx]');
            if (!btn) return;
            if (suppressClick) { suppressClick = false; return; }
            const h = data.history[Number(btn.dataset.idx)];
            if (h) play(h.embed);
        });

        // 长按记录 → 移除
        let pressTimer = null;
        let pressedIdx = null;
        const histBox = document.getElementById('mr-history');
        const cancelPress = () => { if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; } };
        histBox.addEventListener('pointerdown', (e) => {
            const btn = e.target.closest('[data-idx]');
            if (!btn) return;
            pressedIdx = Number(btn.dataset.idx);
            cancelPress();
            suppressClick = false;
            pressTimer = setTimeout(() => {
                pressTimer = null;
                suppressClick = true;
                removeHistory(pressedIdx);
            }, 620);
        });
        ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev =>
            histBox.addEventListener(ev, cancelPress));

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && sheet && !sheet.classList.contains('rs-hidden')) close();
        });
    }

    async function open() {
        build();
        bind();
        await load();
        renderPlayer();
        renderHistory();
        sheet.classList.remove('rs-hidden');
        startAuto();
    }

    function close() {
        if (!sheet) return;
        sheet.classList.add('rs-hidden');
        stopAuto();
    }

    window.openMusicRoom = open;
    window.closeMusicRoom = close;
    window.MusicRoom = { open, close, reload: async () => { loaded = false; data = { current: null, history: [] }; await load(); renderPlayer(); renderHistory(); } };
})();
