/**
 * yellow-card.js —— 黄牌警告
 *
 * 规则（纯本地模拟）：
 *  · 双方各有 3 次向对方出示黄牌的机会；
 *  · 认错 / 撒娇可以把「已经发给对方」的黄牌消掉一张（有成功率）；
 *  · 对方头上攒到 3 张，你就有权禁 TA 用字卡 30 秒；
 *  · 你头上攒到 3 张，TA 有概率禁你 30 秒，你可以求饶（TA 也可能不答应）。
 */
(function () {
    'use strict';

    const CFG = {
        taThrowBack: 0.5,      // 我出牌后，TA 立刻还一张的概率
        taAutoThrow: 0.06,     // 每次 TA 回完话，主动甩牌的概率
        taBanChance: 0.6,      // TA 头上满 3 张后，主动禁我的概率
        apologizeChance: 0.75, // 认错的成功率（把我头上的牌收回去）
        cuteChance: 0.6,       // 撒娇的成功率（把我头上的牌收回去）
        forgiveChance: 0.6,    // 我求饶，TA 松口的概率
        taBegChance: 0.45,     // TA 头上挂了牌之后，主动求饶的概率
        taSoftenChance: 0.2,   // 我头上的牌，TA 过一阵自己收回去的概率
        banSeconds: 30
    };
    if (window.BindProb) window.BindProb(CFG, {
        taThrowBack: 'ycTaThrowBack',
        taAutoThrow: 'ycTaAutoThrow',
        taBanChance: 'ycTaBan',
        apologizeChance: 'ycApologize',
        cuteChance: 'ycCute',
        forgiveChance: 'ycForgive',
        taBegChance: 'ycTaBeg',
        taSoftenChance: 'ycTaSoften'
    });

    const MAX_CARDS = 3;

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        })[c]);
    }

    function partnerName() { return (window.cxPartnerName ? window.cxPartnerName('对方') : (typeof settings !== 'undefined' && settings.partnerName || '对方')); }

    function sessionReady() {
        try { if (typeof SESSION_ID !== 'undefined' && SESSION_ID) return true; } catch (e) { }
        return false;
    }

    function key() {
        try { return getStorageKey('yellowCard'); }
        catch (e) { return (window.APP_PREFIX || 'CHAT_APP_V3_') + 'yellowCard'; }
    }

    function empty() {
        return {
            meLeft: MAX_CARDS,     // 我还能出几张
            taLeft: MAX_CARDS,     // TA 还能出几张
            onTa: 0,               // TA 头上的黄牌（我发的）
            onMe: 0,               // 我头上的黄牌（TA 发的）
            banTaUntil: 0,         // TA 的字卡被禁到什么时候
            banMeUntil: 0,         // 我的字卡被禁到什么时候
            refillAt: 0,           // 上次补牌结算时间
            softenAt: 0,           // TA 下次考虑自己收牌的时间
            day: ''                // 上次重置是哪一天
        };
    }

    let state = null;

    function todayStr() {
        const d = new Date();
        return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
    }

    function getState() {
        if (state) return state;
        try {
            const raw = localStorage.getItem(key());
            if (raw) {
                state = Object.assign(empty(), JSON.parse(raw) || {});
                settle();
                return state;
            }
        } catch (e) { }
        state = empty();
        state.day = todayStr();
        state.refillAt = now();
        return state;
    }

    /* 补牌：每天 0 点全清（牌数回到 3、头上的牌子归零），平时每 10 分钟补 1 张 */
    const REFILL_MS = 5 * 60 * 1000;

    function settle() {
        const st = state;
        if (!st) return;
        let changed = false;
        const day = todayStr();
        if (st.day !== day) {
            st.day = day;
            st.meLeft = MAX_CARDS;
            st.taLeft = MAX_CARDS;
            st.onTa = 0;
            st.onMe = 0;
            st.refillAt = now();
            changed = true;
        }
        const t = now();
        if (!st.refillAt) { st.refillAt = t; changed = true; }
        if (t - Number(st.refillAt) >= REFILL_MS) {
            const n = Math.floor((t - Number(st.refillAt)) / REFILL_MS);
            st.meLeft = Math.min(MAX_CARDS, Number(st.meLeft || 0) + n);
            st.taLeft = Math.min(MAX_CARDS, Number(st.taLeft || 0) + n);
            st.refillAt = Number(st.refillAt) + n * REFILL_MS;
            changed = true;
        }
        if (changed) save();
    }

    /* 距离下一张补牌还有多少毫秒 */
    function nextRefillMs() {
        const st = getState();
        if (Number(st.meLeft) >= MAX_CARDS && Number(st.taLeft) >= MAX_CARDS) return 0;
        const left = REFILL_MS - (now() - Number(st.refillAt || now()));
        return left > 0 ? left : 0;
    }

    function save() {
        try { localStorage.setItem(key(), JSON.stringify(getState())); } catch (e) { }
    }

    function now() { return Date.now(); }

    /* 他多久之后才考虑自己收牌：75—135 秒 */
    function softenDelay() { return 75000 + Math.random() * 60000; }

    /* 我头上刚多了一张牌，给他排一次「要不要自己收」 */
    function scheduleSoften(st) {
        if (!st) { try { st = getState(); } catch (e) { return; } }
        st.softenAt = now() + softenDelay();
        save();
    }

    /* 他自己把牌收回去：一次收一张 */
    function taSoften() {
        const st = getState();
        if (st.onMe <= 0) { st.softenAt = 0; save(); return; }
        st.onMe = Math.max(0, st.onMe - 1);
        st.softenAt = st.onMe > 0 ? now() + softenDelay() : 0;
        save();
        addSys(`「${partnerName()}」把刚才那张黄牌收了回去（你头上 ${st.onMe}/${MAX_CARDS}）`);
        refresh();
        setTimeout(() => taSay(cardLine()), 700);
    }

    /* ---------- 对外：字卡是否被禁 ---------- */
    function taBlockedMs() {
        const t = getState().banTaUntil - now();
        return t > 0 ? t : 0;
    }

    function meBlockedMs() {
        const t = getState().banMeUntil - now();
        return t > 0 ? t : 0;
    }

    /* ---------- 消息 ---------- */
    function addSys(text) {
        try {
            addMessage({
                id: Date.now() + Math.random(),
                sender: null,
                type: 'system',
                text: text,
                timestamp: new Date(),
                status: 'received'
            });
        } catch (e) { }
    }

    function taSay(text) {
        if (!text) return;
        try {
            addMessage({
                id: Date.now() + Math.random(),
                sender: partnerName(),
                text: text,
                timestamp: new Date(),
                status: 'received',
                favorited: false,
                note: null,
                type: 'normal'
            });
        } catch (e) { }
    }

    function taCard(card) {
        try {
            addMessage({
                id: Date.now() + Math.random(),
                sender: partnerName(),
                text: '',
                type: 'normal',
                special: { kind: 'card', card: card, state: 'pending' },
                timestamp: new Date(),
                status: 'received',
                favorited: false,
                note: null
            });
            if (typeof playSound === 'function') { try { playSound('message'); } catch (e) { } }
        } catch (e) { }
    }

    function refresh() {
        try { if (typeof renderMessages === 'function') renderMessages(true); } catch (e) { }
        try { if (typeof saveData === 'function') saveData(); } catch (e) { }
    }

    function notify(text) {
        if (typeof window.showNotification === 'function') window.showNotification(text, 'info', 2600);
    }

    function cardLine() {
        try {
            if (typeof window.pickCardLine === 'function') {
                const t = window.pickCardLine(40, null);
                if (t) return t;
            }
        } catch (e) { }
        return '';
    }

    /* ---------- 我出黄牌 ---------- */
    function issue(anchor) {
        closeMenu();
        const st = getState();
        if (meLeft(st) <= 0) {
            const mins = Math.max(1, Math.ceil(nextRefillMs() / 60000));
            notify(`你的黄牌用完了，约 ${mins} 分钟后补一张`);
            return;
        }
        st.meLeft = Math.max(0, st.meLeft - 1);
        st.onTa = Math.min(MAX_CARDS, st.onTa + 1);
        save();
        addSys(`你向「${partnerName()}」出示了一张黄牌（TA 头上 ${st.onTa}/${MAX_CARDS}）`);
        refresh();

        if (st.onTa >= MAX_CARDS) {
            setTimeout(() => {
                addSys(`「${partnerName()}」头上三张了，你可以禁 TA 用字卡 30 秒`);
                refresh();
            }, 700);
        }

        // TA 的反应：可能立刻还一张
        setTimeout(() => {
            if (Math.random() < CFG.taThrowBack && taLeft(st) > 0) {
                st.taLeft = Math.max(0, st.taLeft - 1);
                st.onMe = Math.min(MAX_CARDS, st.onMe + 1);
                save();
                scheduleSoften(st);
                addSys(`「${partnerName()}」也甩了一张黄牌给你（你头上 ${st.onMe}/${MAX_CARDS}）`);
                refresh();
                taSay(cardLine());
                if (st.onMe >= MAX_CARDS) setTimeout(taBanMe, 1200 + Math.random() * 1200);
            } else {
                taSay(cardLine());
            }
        }, 900 + Math.random() * 1400);

        // 他头上挂上牌之后，过一会儿可能自己来求
        if (st.onTa > 0 && Math.random() < CFG.taBegChance) {
            setTimeout(taBeg, 3200 + Math.random() * 3600);
        }
    }

    function meLeft(st) { return Number(st.meLeft || 0); }
    function taLeft(st) { return Number(st.taLeft || 0); }

    /* ---------- 认错 / 撒娇：把「我头上」的牌求下来 ---------- */
    function soften(kind) {
        closeMenu();
        const st = getState();
        if (st.onMe <= 0) {
            notify('你头上没有黄牌');
            return;
        }
        const isApology = kind === 'apologize';
        const ok = Math.random() < (isApology ? CFG.apologizeChance : CFG.cuteChance);
        addSys(isApology ? '你认错：刚才是我不对' : '你开始撒娇');
        refresh();
        setTimeout(() => {
            if (ok) {
                st.onMe = Math.max(0, st.onMe - 1);
                st.softenAt = st.onMe > 0 ? now() + softenDelay() : 0;
                save();
                addSys(`「${partnerName()}」把你头上的一张黄牌收回去了（你头上 ${st.onMe}/${MAX_CARDS}）`);
                refresh();
                taSay(cardLine());
            } else {
                addSys(isApology ? '「' + partnerName() + '」没接受你的认错' : '「' + partnerName() + '」不吃你这一套');
                refresh();
                taSay(cardLine());
            }
        }, 800 + Math.random() * 700);
    }

    /* ---------- 撤回：把「我发出去的」那张收回来 ---------- */
    function withdraw() {
        closeMenu();
        const st = getState();
        if (st.onTa <= 0) {
            notify(`${partnerName()}头上没有你发的黄牌`);
            return;
        }
        st.onTa = Math.max(0, st.onTa - 1);
        st.meLeft = Math.min(MAX_CARDS, meLeft(st) + 1);
        save();
        addSys(`你撤回了出示给「${partnerName()}」的一张黄牌（TA 头上 ${st.onTa}/${MAX_CARDS}）`);
        /* 聊天里那张黄牌卡就地变成「撤回了一条消息」，不留一张已经作废的牌在那儿 */
        try {
            const list = (typeof messages !== 'undefined' && Array.isArray(messages)) ? messages : [];
            for (let i = list.length - 1; i >= 0; i--) {
                const m = list[i];
                if (m && m.sender === 'user' && m.special && (m.special.card || m.special.kind === 'card') && !m.recalled) {
                    m.recalled = true;
                    m.recallWho = '我';
                    if (!String(m.text || '').trim()) m.text = '（向你出示了一张黄牌）';
                    m.special.state = 'withdrawn';
                    if (typeof renderMessages === 'function') renderMessages();
                    if (typeof throttledSaveData === 'function') throttledSaveData();
                    break;
                }
            }
        } catch (e) { }
        refresh();
        setTimeout(() => { taSay(cardLine()); }, 700 + Math.random() * 900);
    }

    /* ---------- 我禁 TA 用字卡 ---------- */
    function banTa() {
        closeMenu();
        const st = getState();
        if (st.onTa < MAX_CARDS) {
            notify('TA 头上还没攒够 3 张黄牌');
            return;
        }
        st.banTaUntil = now() + CFG.banSeconds * 1000;
        st.onTa = 0;
        save();
        addSys(`你禁了「${partnerName()}」的字卡，${CFG.banSeconds} 秒内 TA 不能甩字卡`);
        refresh();
        tick();
    }

    /* ---------- TA 头上的牌：TA 主动求饶，让你收回去 ---------- */
    function taBeg() {
        const st = getState();
        if (st.onTa <= 0) return;
        taCard({
            title: '「' + partnerName() + '」求饶',
            head: 'yellow',
            text: `「${partnerName()}」说：那张牌能不能收回去，我下次不这样了。`,
            options: [
                { v: 'yc-forgive', label: '收回去', tone: 'yes' },
                { v: 'yc-keep', label: '不收', tone: 'no' }
            ]
        });
        refresh();
    }

    function resolveTaBeg(msg, act) {
        const st = getState();
        if (act === 'yc-forgive') {
            st.onTa = Math.max(0, st.onTa - 1);
            msg.special.state = 'forgiven';
            msg.special.card.result = `你把牌收回去了（TA 头上 ${st.onTa}/${MAX_CARDS}）`;
            save();
            refresh();
            setTimeout(() => taSay(cardLine()), 700);
        } else {
            msg.special.state = 'refused';
            msg.special.card.result = `你没收，牌还挂在 TA 头上（${st.onTa}/${MAX_CARDS}）`;
            refresh();
            setTimeout(() => taSay(cardLine()), 700);
        }
    }

    /* ---------- TA 禁我用字卡 ---------- */
    function taBanMe() {
        const st = getState();
        if (st.onMe < MAX_CARDS) return;
        if (Math.random() > CFG.taBanChance) return;
        st.banMeUntil = now() + CFG.banSeconds * 1000;
        save();
        taCard({
            title: '黄牌禁言 · 30 秒',
            head: 'yellow',
            text: `三张了。${CFG.banSeconds} 秒内不许你用字卡说话。`,
            options: [
                { v: 'yc-plead', label: '求饶', tone: 'yes' },
                { v: 'yc-hold', label: '硬扛', tone: 'no' }
            ]
        });
        refresh();
        tick();
    }

    /* ---------- 我求 TA 解除 ---------- */
    function pleadBan(msg) {
        const st = getState();
        const ok = Math.random() < CFG.forgiveChance;
        if (msg) {
            msg.special.state = ok ? 'agree' : 'refuse';
            msg.special.card.result = ok ? `「${partnerName()}」松口了，解除了禁言` : `「${partnerName()}」不答应，禁言继续`;
        }
        if (ok) {
            st.banMeUntil = 0;
            st.onMe = 0;
            st.softenAt = 0;
            save();
            refresh();
            setTimeout(() => taSay(cardLine()), 800);
        } else {
            save();
            refresh();
            setTimeout(() => taSay(cardLine()), 800);
        }
    }

    function holdBan(msg) {
        const st = getState();
        if (msg) {
            msg.special.state = 'hold';
            msg.special.card.result = '你选择硬扛，禁言继续';
        }
        st.banMeUntil = now() + CFG.banSeconds * 1000;
        save();
        refresh();
        const line = cardLine();
        if (line) setTimeout(() => taSay(line), 800);
    }

    /* ---------- TA 主动甩牌 ---------- */
    function maybeTaThrow() {
        if (!sessionReady()) return;
        const st = getState();
        if (Number(st.banMeUntil) > now()) return;   // 正在禁言里就别叠加了
        if (Math.random() > CFG.taAutoThrow) return;
        if (taLeft(st) <= 0) return;
        st.taLeft = Math.max(0, st.taLeft - 1);
        st.onMe = Math.min(MAX_CARDS, st.onMe + 1);
        save();
        scheduleSoften(st);
        setTimeout(() => {
            addSys(`「${partnerName()}」甩了一张黄牌给你（你头上 ${st.onMe}/${MAX_CARDS}）`);
            refresh();
            if (st.onMe >= MAX_CARDS) setTimeout(taBanMe, 1400);
        }, 1400 + Math.random() * 1800);
    }

    /* ---------- 菜单 ---------- */
    let menu = null;

    function closeMenu() {
        if (menu) { menu.remove(); menu = null; }
    }

    function openMenu(anchor) {
        closeMenu();
        const st = getState();
        const onTa = st.onTa, onMe = st.onMe;
        const left = meLeft(st);
        const refill = nextRefillMs();
        const empty = left <= 0;
        menu = document.createElement('div');
        menu.className = 'tease-menu yc-menu';
        menu.innerHTML = `
            <div class="tease-menu-title">黄牌警告</div>
            <div class="yc-stat">我能出 ${left} 张 · TA 能出 ${taLeft(st)} 张</div>
            <div class="yc-stat">TA 头上 ${onTa}/${MAX_CARDS} · 我头上 ${onMe}/${MAX_CARDS}</div>
            ${refill > 0 ? `<div class="yc-stat yc-refill">${empty ? '牌用完了 · ' : ''}约 ${Math.max(1, Math.ceil(refill / 60000))} 分钟后补一张</div>` : ''}
            <button class="tease-item" data-yc="throw" ${left <= 0 ? 'disabled' : ''}>
                <span class="tease-emoji">🟨</span><span class="tease-name">出示黄牌</span>
            </button>
            ${onTa > 0 ? `<button class="tease-item" data-yc="withdraw">
                <span class="tease-emoji">↩️</span><span class="tease-name">撤回一张黄牌（收回手里）</span>
            </button>` : ''}
            ${onMe > 0 ? `<button class="tease-item" data-yc="apologize">
                <span class="tease-emoji">🙇</span><span class="tease-name">认错（求他收一张）</span>
            </button>
            <button class="tease-item" data-yc="cute">
                <span class="tease-emoji">🥺</span><span class="tease-name">撒娇（求他收一张）</span>
            </button>` : ''}
            ${onTa >= MAX_CARDS ? `<button class="tease-item" data-yc="ban">
                <span class="tease-emoji">🚫</span><span class="tease-name">禁 TA 用字卡 ${CFG.banSeconds} 秒</span>
            </button>` : ''}
        `;
        document.body.appendChild(menu);
        const r = anchor.getBoundingClientRect();
        const w = menu.offsetWidth || 200;
        let leftPos = r.left + r.width / 2 - w / 2;
        leftPos = Math.max(8, Math.min(leftPos, window.innerWidth - w - 8));
        let top = r.top - (menu.offsetHeight || 260) - 8;
        if (top < 8) top = r.bottom + 8;
        menu.style.left = leftPos + 'px';
        menu.style.top = top + 'px';

        menu.addEventListener('click', (e) => {
            const b = e.target.closest('[data-yc]');
            if (!b || b.disabled) return;
            const act = b.dataset.yc;
            if (act === 'throw') issue(b);
            else if (act === 'withdraw') withdraw();
            else if (act === 'apologize') soften('apologize');
            else if (act === 'cute') soften('cute');
            else if (act === 'ban') banTa();
        });
    }

    /* ---------- 挂按钮 ---------- */
    function mount() {
        if (document.getElementById('yellow-btn')) return true;
        /* 群里也挂上：点的时候先问这次罚谁（utils.js 里统一拦） */
        const host = document.getElementById('input-tools') || document.querySelector('.input-area');
        if (!host) return false;
        const b = document.createElement('button');
        b.id = 'yellow-btn';
        b.className = 'attachment-btn input-btn collapse-hideable';
        b.title = '黄牌警告';
        b.innerHTML = '<i class="fas fa-flag"></i>';
        b.addEventListener('click', (e) => {
            e.preventDefault();
            if (menu) { closeMenu(); return; }
            openMenu(b);
        });
        host.appendChild(b);
        return true;
    }

    document.addEventListener('click', (e) => {
        if (menu && !e.target.closest('.yc-menu') && !e.target.closest('#yellow-btn')) closeMenu();

        const btn = e.target.closest('[data-card-act]');
        if (!btn) return;
        const act = btn.dataset.cardAct;
        if (act !== 'yc-plead' && act !== 'yc-hold' && act !== 'yc-forgive' && act !== 'yc-keep') return;
        e.preventDefault();
        e.stopPropagation();
        let msg = null;
        try {
            msg = (messages || []).find(m => String(m.id) === String(btn.dataset.cardId)) || null;
        } catch (err) { }
        if (!msg || !msg.special || msg.special.state !== 'pending') return;
        if (act === 'yc-plead') pleadBan(msg);
        else if (act === 'yc-hold') holdBan(msg);
        else resolveTaBeg(msg, act);
    }, true);

    /* ---------- 禁言到期提示 ---------- */
    function tick() {
        getState();
        settle();
        const st = getState();
        let dirty = false;
        /* 我头上的牌，过一阵他有可能会自己收回去（禁言期间先不动） */
        if (st.onMe > 0 && !(Number(st.banMeUntil) > now())) {
            if (!Number(st.softenAt)) { st.softenAt = now() + softenDelay(); dirty = true; }
            else if (now() >= Number(st.softenAt)) {
                if (Math.random() < CFG.taSoftenChance) {
                    dirty = true;
                    taSoften();
                } else {
                    st.softenAt = now() + softenDelay();
                    dirty = true;
                }
            }
        } else if (st.onMe <= 0 && Number(st.softenAt)) {
            st.softenAt = 0;
            dirty = true;
        }
        if (Number(st.banTaUntil) > 0 && Number(st.banTaUntil) <= now()) {
            st.banTaUntil = 0;
            dirty = true;
            addSys(`「${partnerName()}」的字卡解禁了`);
            refresh();
        }
        if (Number(st.banMeUntil) > 0 && Number(st.banMeUntil) <= now()) {
            st.banMeUntil = 0;
            dirty = true;
            addSys('你的字卡解禁了');
            refresh();
        }
        if (dirty) save();
    }

    function boot() {
        let tries = 0;
        const timer = setInterval(() => {
            tries++;
            if (sessionReady()) {
                mount();
                clearInterval(timer);
                tick();
            } else if (tries > 100) {
                clearInterval(timer);
            }
        }, 200);
        if (sessionReady()) {
            clearInterval(timer);
            mount();
            tick();
        }
        setInterval(() => {
            if (sessionReady()) {
                mount();
                tick();
            }
        }, 2000);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }

    window.YellowCard = {
        openMenu,
        issue,
        soften,
        withdraw,
        banTa,
        taBeg,
        maybeTaThrow,
        taBlockedMs,
        meBlockedMs,
        isMuted() { return Number(getState().banTaUntil) > now(); },
        get state() { return Object.assign({}, getState()); }
    };
})();
