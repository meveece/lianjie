/**
 * card-pool.js —— 当前会话「字卡库」统一取用
 *
 * 音乐弹幕、小说弹幕、朋友圈、游戏气泡都从这里随机抽一句话，
 * 抽的就是当前梦角自己的字卡库（主字卡 + 所有字卡分组），
 * 这样 TA 在任何界面说话，语气都是 TA 自己的。
 */
(function () {
    'use strict';

    let cache = null;
    let cacheAt = 0;
    const TTL = 4000;   // 4 秒内复用，避免每 5 秒重算一遍

    function pushAll(out, arr) {
        if (!Array.isArray(arr)) return;
        for (const x of arr) {
            if (typeof x === 'string') {
                const t = x.trim();
                if (t) out.push(t);
            } else if (x && typeof x === 'object' && typeof x.text === 'string') {
                const t = x.text.trim();
                if (t) out.push(t);
            }
        }
    }

    function collect() {
        const out = [];
        /* 回复库里屏蔽掉的字卡、整组屏蔽的分组，这里也必须跟着屏蔽，
           否则朋友圈 / 游戏气泡 / 弹幕里 TA 照样把禁用的卡说出来 */
        let disabled = new Set();
        try {
            const raw = localStorage.getItem('disabledReplyItems');
            if (raw) {
                JSON.parse(raw).forEach(t => {
                    if (typeof t === 'string' && t.trim()) disabled.add(t.trim());
                });
            }
        } catch (e) { }

        try {
            if (typeof customReplies !== 'undefined') pushAll(out, customReplies);
        } catch (e) { }
        try { pushAll(out, window._customReplies); } catch (e) { }

        // 字卡分组：{ name, items: [...] }
        try {
            const groups = (typeof customReplyGroups !== 'undefined' && customReplyGroups)
                || window.customReplyGroups || [];
            if (Array.isArray(groups)) {
                groups.forEach(g => {
                    if (!g || g.disabled) return;   // 整组屏蔽：一条都不许用
                    pushAll(out, g.items);
                });
            }
        } catch (e) { }

        // 去重 + 剔除被单条屏蔽的卡
        const seen = new Set();
        const uniq = [];
        for (const t of out) {
            if (disabled.has(t)) continue;
            if (seen.has(t)) continue;
            seen.add(t);
            uniq.push(t);
        }
        return uniq;
    }

    function pool() {
        const now = Date.now();
        if (cache && now - cacheAt < TTL) return cache;
        cache = collect();
        cacheAt = now;
        return cache;
    }

    /**
     * 随机取一条字卡
     * @param {number} maxLen 最长字符数，超出截断（弹幕用 42 左右）
     * @param {string[]} fallback 字卡库为空时的兜底句子
     */
    function pickCardLine(maxLen, fallback) {
        const fb = Array.isArray(fallback) ? fallback : [];
        // TA 被黄牌禁言时，不许甩字卡，只能用兜底句
        try {
            if (window.YellowCard && typeof window.YellowCard.taBlockedMs === 'function' && window.YellowCard.taBlockedMs() > 0) {
                if (fb.length) return fb[Math.floor(Math.random() * fb.length)];
                return '';
            }
        } catch (e) { }
        const list = pool();
        if (list.length) {
            const t = list[Math.floor(Math.random() * list.length)];
            // 记一次使用：回复库里每张字卡右下角的次数就是这里累加的
            try { if (window.CardUse) window.CardUse.add(t); } catch (e) { }
            /* maxLen 传 0 = 不截断，正文类（邮件/信/朋友圈）要整句 */
            const lim = (maxLen == null) ? 60 : Number(maxLen);
            if (lim > 0 && t.length > lim) return t.slice(0, lim) + '…';
            return t;
        }
        if (!fb.length) return '';
        return fb[Math.floor(Math.random() * fb.length)];
    }

    /* 某个梦角自己的字卡库：谁的库都能取，不限群成员 */
    function poolFor(sid) {
        try {
            if (sid && window.GroupRoles && typeof window.GroupRoles.poolFor === 'function') {
                return window.GroupRoles.poolFor(sid).then(function (list) {
                    return Array.isArray(list) ? list : [];
                }).catch(function () { return []; });
            }
        } catch (e) { }
        return Promise.resolve([]);
    }

    /**
     * 以某个梦角的身份随机说一句：只从他自己那份字卡库里抽
     * 库是空的就直接走兜底句，不借用任何人的卡
     */
    async function pickForSid(sid, maxLen, fallback) {
        const fb = Array.isArray(fallback) ? fallback : [];
        try {
            if (window.YellowCard && typeof window.YellowCard.taBlockedMs === 'function' && window.YellowCard.taBlockedMs() > 0) {
                if (fb.length) return fb[Math.floor(Math.random() * fb.length)];
                return '';
            }
        } catch (e) { }
        let list = [];
        try {
            const curSid = (typeof SESSION_ID !== 'undefined') ? SESSION_ID : '';
            if (!sid || sid === curSid) list = pool();        // 当前梦角：直接用内存里的最新库
            else list = await poolFor(sid);                    // 别人：读各自存的那一份
        } catch (e) { list = pool(); }
        if (list.length) {
            const t = list[Math.floor(Math.random() * list.length)];
            try { if (window.CardUse) window.CardUse.add(t); } catch (e) { }
            const lim = (maxLen == null) ? 60 : Number(maxLen);
            if (lim > 0 && t.length > lim) return t.slice(0, lim) + '…';
            return t;
        }
        if (!fb.length) return '';
        return fb[Math.floor(Math.random() * fb.length)];
    }

    window.CardPool = {
        all: pool,
        count: () => pool().length,
        pick: pickCardLine,
        poolFor: poolFor,
        pickFor: pickForSid,
        clearCache: () => { cache = null; cacheAt = 0; }
    };
    window.pickCardLine = pickCardLine;
})();
