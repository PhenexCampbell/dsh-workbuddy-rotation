/**
 * WorkBuddy 账号轮换 —— 客户端卡片
 *
 * 必须是 window.__ModuleLoader__.load 格式：DSH 的客户端插件在浏览器里
 * 通过这个 loader 注册，普通 ESM 的 `export` 不会被识别（会静默不生效）。
 */
window.__ModuleLoader__.load({
  id: 'dsh-workbuddy-rotation',
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });

    let react = require('react');

    const STATUS_URL = '/plugins/dsh-workbuddy-rotation/status';
    const CONFIG_URL = '/plugins/dsh-workbuddy-rotation/config';

    /** Plugins 页按 package name 精确匹配；别处引用时前缀会变成 include:。 */
    const CARD_KEYS = [
      'dsh-workbuddy-rotation',
      'include:dsh-workbuddy-rotation',
      'workbuddy-rotation',
    ];

    const h = react.createElement;

    function Card(props) {
      const view = props && props.view;
      const [snap, setSnap] = react.useState(null);
      const [error, setError] = react.useState('');
      const [busy, setBusy] = react.useState(false);
      const [draft, setDraft] = react.useState({
        maxRequestsPerAccount: '',
        maxMinutesPerAccount: '',
        youngAccountMinCredits: '',
        maxCreditsPerAccount: '',
        maxCreditPctPerAccount: '',
        affinityMaxRequests: '',
        affinityMaxCredits: '',
        affinityMinBalance: '',
        affinityIdleMinutes: '',
      });
      const [checkinTime, setCheckinTime] = react.useState('09:00');

      const load = react.useCallback(function () {
        return fetch(STATUS_URL, { headers: { accept: 'application/json' } })
          .then(function (r) { return r.json(); })
          .then(function (j) {
            setSnap(j);
            setDraft({
              maxRequestsPerAccount: String(j.config.maxRequestsPerAccount),
              maxMinutesPerAccount: String(j.config.maxMinutesPerAccount),
              youngAccountMinCredits: String(j.config.youngAccountMinCredits == null ? 0 : j.config.youngAccountMinCredits),
              maxCreditsPerAccount: String(j.config.maxCreditsPerAccount == null ? 0 : j.config.maxCreditsPerAccount),
              maxCreditPctPerAccount: String(j.config.maxCreditPctPerAccount == null ? 0 : j.config.maxCreditPctPerAccount),
              affinityMaxRequests: String(j.config.affinityMaxRequests == null ? 300 : j.config.affinityMaxRequests),
              affinityMaxCredits: String(j.config.affinityMaxCredits == null ? 300 : j.config.affinityMaxCredits),
              affinityMinBalance: String(j.config.affinityMinBalance == null ? 0 : j.config.affinityMinBalance),
              affinityIdleMinutes: String(j.config.affinityIdleMinutes == null ? 120 : j.config.affinityIdleMinutes),
            });
            const hh = String(j.config.checkinHour == null ? 9 : j.config.checkinHour).padStart(2, '0');
            const mm = String(j.config.checkinMinute == null ? 0 : j.config.checkinMinute).padStart(2, '0');
            setCheckinTime(hh + ':' + mm);
            setError('');
          })
          .catch(function (e) {
            setError(String(e && e.message ? e.message : e));
          });
      }, []);

      react.useEffect(function () {
        load();
        const t = setInterval(load, 15000);
        return function () { clearInterval(t); };
      }, [load]);

      function save(patch) {
        setBusy(true);
        fetch(CONFIG_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(patch),
        })
          .then(function (r) {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return load();
          })
          .catch(function (e) {
            setError(String(e && e.message ? e.message : e));
          })
          .then(function () { setBusy(false); });
      }

      const cfg = (snap && snap.config) || {};
      const st = (snap && snap.state) || {};

      if (view === 'summary') {
        if (!snap) return h('span', { style: { opacity: 0.6 } }, '读取中…');
        return h(
          'span',
          null,
          (cfg.enabled ? '已启用' : '未启用') +
            '　' +
            (st.activeAccountId ? String(st.activeAccountId).slice(0, 8) : '—') +
            '　' +
            (function () {
              // 多选锁定：显示队列长度与第一个尾号（兼容旧单值字段）
              const pins = Array.isArray(cfg.pinAccountIds)
                ? cfg.pinAccountIds
                : cfg.pinAccountId
                  ? [cfg.pinAccountId]
                  : [];
              if (!pins.length) return '';
              const first = pins[0];
              const row = ((snap && snap.panel && snap.panel.rows) || []).find(function (x) {
                return x.accountId === first;
              });
              const name = row ? '尾号 ' + row.tail4 : String(first).slice(0, 8);
              return '📌 锁定 ' + name + (pins.length > 1 ? ' 等' + pins.length + '个' : '') + '　';
            })() +
            st.count +
            '/' +
            cfg.maxRequestsPerAccount +
            ' 次'
        );
      }

      if (!snap && !error) return h('div', { style: { padding: 12, opacity: 0.6 } }, '读取中…');

      const pct =
        cfg.maxRequestsPerAccount > 0
          ? Math.min(100, Math.round((st.count / cfg.maxRequestsPerAccount) * 100))
          : 0;

      function row(label, node) {
        return h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0' } },
          h('div', { style: { width: 160, opacity: 0.75 } }, label),
          node
        );
      }

      return h(
        'div',
        {
          // 宽度 + 高度（2026-11-17 用户两次要求：「宽度限制一下」「上下不能滚动」）。
          //
          // 这个面板现在挂在侧边栏 `main` 槽位上，宿主给的容器是**满高、overflow 由
          // 宿主控制**。表有 13 列、21 行，一屏根本放不下：
          //   · 不限宽 → 铺满 1900px，列与列之间空得对不上行，右边「到期」还被切掉
          //   · 不限高 → 内容比容器高，而容器不滚，底部那些号（3751 以下）永远看不到
          //
          // 所以这里自己撑满高度并自己滚：height:100% + overflowY:auto。
          // 宿主若给的是「高 auto」，100% 退化成内容高度，页面外层照旧滚 —— 两种
          // 容器都不会坏。minHeight:0 是 flex 子项能真正滚起来的必要条件。
          style: {
            padding: '4px 0 12px',
            maxWidth: 1180,
            margin: '0 auto',
            height: '100%',
            minHeight: 0,
            boxSizing: 'border-box',
            overflowY: 'auto',
            overflowX: 'hidden',
          },
        },
        h(
          'div',
          { style: { opacity: 0.7, marginBottom: 10, fontSize: 12 } },
          '按实际请求次数切换账号；闲置时段不消耗配额。执行由外部计划任务每分钟驱动。'
        ),
        error ? h('div', { style: { color: '#e5484d', marginBottom: 8 } }, error) : null,

        /* ---------- 分组一：本地会话轮换 ----------
         * 2026-11-17 加这个标题：下面有两个数字（请求数上限、消耗上限）在
         * 「网关 Key 粘性」里各有一个同名兄弟，不分组的话看起来像重复设置。
         * 实际作用域完全不同，两边都不能删：
         *   本地轮换 = 你自己在这个 DSH 里跑会话用的那个号（stats.json 记账）
         *   网关粘性 = 别人拿 API Key 打 8787 时钉住的那个号（affinity.json 记账）
         */
        h(
          'div',
          { style: { opacity: 0.7, marginBottom: 6, fontSize: 12 } },
          '本地会话轮换：你自己跑会话时用的那个号，按下面三个上限之一切换。'
        ),
        row(
          '启用轮换',
          h('input', {
            type: 'checkbox',
            checked: !!cfg.enabled,
            disabled: busy,
            onChange: function (e) { save({ enabled: e.target.checked }); },
          })
        ),
        row(
          '每号请求数上限',
          h('input', {
            type: 'number',
            min: 1,
            value: draft.maxRequestsPerAccount,
            disabled: busy,
            style: { width: 100 },
            onChange: function (e) {
              const v = e.target.value;
              setDraft(function (d) { return { ...d, maxRequestsPerAccount: v }; });
            },
            onBlur: function () {
              const n = Number(draft.maxRequestsPerAccount);
              if (isFinite(n) && n > 0 && n !== cfg.maxRequestsPerAccount) save({ maxRequestsPerAccount: n });
            },
          })
        ),
        row(
          '连续服务上限（分钟）',
          h('input', {
            type: 'number',
            min: 1,
            value: draft.maxMinutesPerAccount,
            disabled: busy,
            style: { width: 100 },
            onChange: function (e) {
              const v = e.target.value;
              setDraft(function (d) { return { ...d, maxMinutesPerAccount: v }; });
            },
            onBlur: function () {
              const n = Number(draft.maxMinutesPerAccount);
              if (isFinite(n) && n > 0 && n !== cfg.maxMinutesPerAccount) save({ maxMinutesPerAccount: n });
            },
          })
        ),
        row(
          '排除限流账号',
          h('input', {
            type: 'checkbox',
            checked: cfg.excludeRateLimited !== false,
            disabled: busy,
            onChange: function (e) { save({ excludeRateLimited: e.target.checked }); },
          })
        ),

        /* ---------- 养号门槛 ---------- */
        row(
          '养号门槛（余额低于则不参与轮换）',
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: 8 } },
            h('input', {
              type: 'number',
              min: 0,
              step: 100,
              value: draft.youngAccountMinCredits,
              disabled: busy,
              style: { width: 100 },
              onChange: function (e) {
                const v = e.target.value;
                setDraft(function (d) { return { ...d, youngAccountMinCredits: v }; });
              },
              onBlur: function () {
                const n = Number(draft.youngAccountMinCredits);
                if (!isFinite(n) || n < 0) return;
                if (n === cfg.youngAccountMinCredits) return;
                save({ youngAccountMinCredits: Math.floor(n) });
              },
            }),
            h(
              'span',
              { style: { fontSize: 12, opacity: 0.6 } },
              (Number(cfg.youngAccountMinCredits) > 0
                ? '余额低于该值的号暂不轮换，靠签到涨过线自动回归'
                : '当前已关闭（填 0 = 全部号都参与轮换）')
            )
          ),
        ),
        // 消耗阈值：只限次数管不住「单次很贵」的请求（实测单次成本差 280 倍）。
        // 2026-11-17 起改成固定分值（本轮累计），不再用「余额百分比」：
        //   ① 百分比要先读余额，余额读不到（凭证 401 的号）时判定会静默失效 ——
        //      实测 3745 因此一路烧到 1368 分才被 500 次上限拦下，本可 289 分就换；
        //   ② 百分比预算随余额漂移，同一个号每天允许烧的量都不一样，日志数字没法对账；
        //   ③ 固定值与网关侧 affinityMaxCredits 同口径，两个池子的「多少分换」终于一致。
        row(
          '每号消耗上限（分/本轮）',
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: 8 } },
            h('input', {
              type: 'number',
              min: 0,
              step: 100,
              value: draft.maxCreditsPerAccount,
              disabled: busy,
              style: { width: 100 },
              onChange: function (e) {
                const v = e.target.value;
                setDraft(function (d) { return { ...d, maxCreditsPerAccount: v }; });
              },
              onBlur: function () {
                const n = Number(draft.maxCreditsPerAccount);
                if (!isFinite(n) || n < 0) return;
                if (n === cfg.maxCreditsPerAccount) return;
                save({ maxCreditsPerAccount: Math.floor(n) });
              },
            }),
            h(
              'span',
              { style: { fontSize: 12, opacity: 0.6 } },
              (Number(cfg.maxCreditsPerAccount) > 0
                ? '轮到它之后累计烧掉 ' + cfg.maxCreditsPerAccount + ' 分就换下一个（不需要读余额，401 的号也管得住）'
                : '当前已关闭（填 0 = 只看请求次数和时长）')
            )
          )
        ),

        /* ---------- 网关 Key 粘性 ----------
         * 一段说明 + 4 个数字。为什么放在这张卡而不是网关卡片：
         * 这些值由 gateway.cjs 读取，但和轮换设置共用同一份 config.json，
         * 放一起用户才能一眼看到"本地池"和"网关池"是怎么分的。 */
        h(
          'div',
          { style: { borderTop: '1px solid rgba(128,128,128,.25)', margin: '12px 0 8px' } }
        ),
        h(
          'div',
          { style: { opacity: 0.7, marginBottom: 6, fontSize: 12 } },
          '网关 Key 粘性：别人拿 API Key 打 8787 时钉住的那个号，达到任一阈值才换绑（和上面的本地轮换是两套账，互不影响）。'
        ),
        row(
          '绑定请求上限（次）',
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: 8 } },
            h('input', {
              type: 'number',
              min: 0,
              step: 50,
              value: draft.affinityMaxRequests,
              disabled: busy,
              style: { width: 100 },
              onChange: function (e) {
                const v = e.target.value;
                setDraft(function (d) { return { ...d, affinityMaxRequests: v }; });
              },
              onBlur: function () {
                const n = Number(draft.affinityMaxRequests);
                if (!isFinite(n) || n < 0) return;
                if (n === cfg.affinityMaxRequests) return;
                save({ affinityMaxRequests: Math.floor(n) });
              },
            }),
            h(
              'span',
              { style: { fontSize: 12, opacity: 0.6 } },
              Number(cfg.affinityMaxRequests) > 0
                ? '钉住的号累计服务 ' + cfg.affinityMaxRequests + ' 次就换绑'
                : '已关闭（填 0 = 不按次数换绑）'
            )
          )
        ),
        row(
          '绑定积分上限（分）',
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: 8 } },
            h('input', {
              type: 'number',
              min: 0,
              step: 50,
              value: draft.affinityMaxCredits,
              disabled: busy,
              style: { width: 100 },
              onChange: function (e) {
                const v = e.target.value;
                setDraft(function (d) { return { ...d, affinityMaxCredits: v }; });
              },
              onBlur: function () {
                const n = Number(draft.affinityMaxCredits);
                if (!isFinite(n) || n < 0) return;
                if (n === cfg.affinityMaxCredits) return;
                save({ affinityMaxCredits: Math.floor(n) });
              },
            }),
            h(
              'span',
              { style: { fontSize: 12, opacity: 0.6 } },
              Number(cfg.affinityMaxCredits) > 0
                ? '钉住的号累计消耗 ' + cfg.affinityMaxCredits + ' 分就换绑'
                : '已关闭（填 0 = 不按积分换绑）'
            )
          )
        ),
        row(
          '绑定余额下限（分）',
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: 8 } },
            h('input', {
              type: 'number',
              min: 0,
              step: 100,
              value: draft.affinityMinBalance,
              disabled: busy,
              style: { width: 100 },
              onChange: function (e) {
                const v = e.target.value;
                setDraft(function (d) { return { ...d, affinityMinBalance: v }; });
              },
              onBlur: function () {
                const n = Number(draft.affinityMinBalance);
                if (!isFinite(n) || n < 0) return;
                if (n === cfg.affinityMinBalance) return;
                save({ affinityMinBalance: Math.floor(n) });
              },
            }),
            h(
              'span',
              { style: { fontSize: 12, opacity: 0.6 } },
              Number(cfg.affinityMinBalance) > 0
                ? '钉住的号余额跌到 ' + cfg.affinityMinBalance + ' 分以下就立刻换绑（每次请求都复查）'
                : '填 0 = 沿用上面的养号门槛（' + (Number(cfg.youngAccountMinCredits) || 0) + ' 分）'
            )
          )
        ),
        row(
          '空闲解绑（分钟）',
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: 8 } },
            h('input', {
              type: 'number',
              min: 0,
              step: 30,
              value: draft.affinityIdleMinutes,
              disabled: busy,
              style: { width: 100 },
              onChange: function (e) {
                const v = e.target.value;
                setDraft(function (d) { return { ...d, affinityIdleMinutes: v }; });
              },
              onBlur: function () {
                const n = Number(draft.affinityIdleMinutes);
                if (!isFinite(n) || n < 0) return;
                if (n === cfg.affinityIdleMinutes) return;
                save({ affinityIdleMinutes: Math.floor(n) });
              },
            }),
            h(
              'span',
              { style: { fontSize: 12, opacity: 0.6 } },
              Number(cfg.affinityIdleMinutes) > 0
                ? 'Key 闲置超过 ' + cfg.affinityIdleMinutes + ' 分钟自动解绑，号还给本地轮换'
                : '已关闭（填 0 = 永远不自动解绑）'
            )
          )
        ),

        row(
          '每日自动签到',
          h('input', {
            type: 'checkbox',
            checked: cfg.checkinEnabled !== false,
            disabled: busy,
            onChange: function (e) { save({ checkinEnabled: e.target.checked }); },
          })
        ),
        row(
          '签到时间',
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: 8 } },
            h('input', {
              type: 'time',
              value: checkinTime,
              disabled: busy || cfg.checkinEnabled === false,
              style: { width: 110 },
              onChange: function (e) { setCheckinTime(e.target.value); },
              onBlur: function () {
                const parts = String(checkinTime).split(':');
                const hh = Number(parts[0]);
                const mm = Number(parts[1]);
                if (!isFinite(hh) || !isFinite(mm)) return;
                if (hh === cfg.checkinHour && mm === cfg.checkinMinute) return;
                save({ checkinHour: hh, checkinMinute: mm });
              },
            }),
            h(
              'span',
              { style: { fontSize: 12, opacity: 0.6 } },
              '到点后当天第一次轮询时签到，只签一次'
            )
          )
        ),

        /* ---------- 手动锁定：在下方账号表的「锁定」列勾选即可（可多选） ---------- */
        (function () {
          // 多选锁定队列（兼容旧单值字段）。**数组序 = 优先级**：先勾的先用。
          const pins = Array.isArray(cfg.pinAccountIds)
            ? cfg.pinAccountIds
            : cfg.pinAccountId
              ? [cfg.pinAccountId]
              : [];
          const pinName = function (id) {
            const row = ((snap && snap.panel && snap.panel.rows) || []).find(function (x) {
              return x.accountId === id;
            });
            return row ? '尾号 ' + row.tail4 : String(id).slice(0, 12);
          };
          return row(
            '📌 手动锁定账号',
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
              pins.length
                ? h(
                    'span',
                    { style: { fontSize: 12, color: '#8e4ec6', fontWeight: 600 } },
                    '已锁定 ' + pins.length + ' 个（按勾选顺序）：' + pins.map(pinName).join(' → ')
                )
                : h('span', { style: { fontSize: 12, opacity: 0.6 } }, '未锁定'),
              pins.length
                ? h(
                    'button',
                    {
                      type: 'button',
                      disabled: busy,
                      onClick: function () { save({ pinAccountIds: [] }); },
                      style: { fontSize: 12, padding: '2px 10px', cursor: 'pointer' },
                    },
                    '全部解除'
                  )
                : null,
              h(
                'span',
                { style: { fontSize: 12, opacity: 0.6, width: '100%' } },
                '在下方账号表的「锁定」列勾选即可，可多选；勾选顺序 = 使用优先级（建议异常号先勾）。锁定号跳过次数/时长/消耗阈值与养号门槛，用到限流或余额<100 才临时跳到下一个；限流解除或积分回 100 以上自动恢复，不会自动清空锁定'
              )
            )
          );
        })(),

        h('hr', { style: { margin: '10px 0', opacity: 0.15 } }),

        /* ---------- 账号明细表：剩多少、服务多久、发了多少请求、烧了多少、切了几次 ---------- */
        (function () {
          const panel = snap && snap.panel;
          const rows = (panel && panel.rows) || [];
          if (!rows.length) {
            return h('div', { style: { fontSize: 12, opacity: 0.6, padding: '4px 0' } }, '账号明细：暂无数据（等外部脚本跑一轮）');
          }

          const th = (text, align) =>
            h(
              'th',
              {
                style: {
                  textAlign: align || 'left',
                  padding: '6px 8px',
                  fontWeight: 500,
                  opacity: 0.65,
                  fontSize: 11,
                  whiteSpace: 'nowrap',
                  borderBottom: '1px solid rgba(128,128,128,.25)',
                  // 表头吸顶：21 行滚起来以后还能知道哪一列是什么。
                  // 背景色用宿主的图层变量，取不到时退回不透明深色 —— 吸顶必须要
                  // 有不透明背景，否则行内容会从表头底下透出来。
                  position: 'sticky',
                  top: 0,
                  zIndex: 1,
                  background: 'var(--dsw-alias-bg-layer-2, #1f2026)',
                },
              },
              text
            );

          // td(content, align, style, attrs)：attrs 走真正的 HTML 属性（title 等）。
          // 不能把 title 塞进 style —— 那是 CSS 属性，浏览器不认，鼠标悬停没提示。
          const td = (content, align, style, attrs) =>
            h(
              'td',
              Object.assign(
                {
                  style: Object.assign(
                    {
                      textAlign: align || 'left',
                      padding: '6px 8px',
                      fontSize: 12,
                      whiteSpace: 'nowrap',
                      borderBottom: '1px solid rgba(128,128,128,.1)',
                    },
                    style || {}
                  ),
                },
                attrs || {}
              ),
              content
            );

          // 锁定判据：**只认 cfg.pinAccountIds**（/status 返回的实时配置）。
          //
          // 不能写成 `r.pinned || ...` —— panel.json 由 rotate.cjs 每分钟才重建
          // 一次，里面会残留上一分钟的 pinned 标记。两者取 OR 会导致「刚改锁定，
          // 旧号和锁定号同时显示 📌」。config 里的 pinAccountIds 数组才是唯一真相
          // （旧单值 pinAccountId 兼容读出为单元素队列）。
          const pinnedIds = Array.isArray(cfg.pinAccountIds)
            ? cfg.pinAccountIds
            : cfg.pinAccountId
              ? [cfg.pinAccountId]
              : [];
          const isPinnedRow = (r) => pinnedIds.indexOf(r.accountId) !== -1;

          const statusText = (r) => {
            const pinned = isPinnedRow(r);
            // 状态图标统一：每种状态都有一个前缀符号，扫表时能一眼分类。
            // 限流/凭证失效优先于锁定显示 —— 它们是真实故障，不该被 📌 盖住。
            if (r.status === 'rate-limited') return '⏳ 限流中';
            if (r.status === 'rejected') return '🔑 凭证失效';
            // 停权 ≠ 限流：限流等几小时自己好，停权要等上游解除+人工重新登录。
            if (r.status === 'restricted') return '🚫 已被停权';
            // 2026-11-07 用户五次调整：状态列不再显示「（已锁定）」字样 —— 锁定
            // 与否看最左列勾选框（勾了就是锁定），状态列只反映运行状态本身。
            if (r.current) return '● 当前使用';
            if (pinned) return '📌 已锁定';
            // 养号：余额没到门槛，暂不参与轮换（不是故障，是故意的）
            const min = Number(cfg.youngAccountMinCredits) || 0;
            if (min > 0 && typeof r.credits === 'number' && r.credits < min) return '🌱 养号中';
            return '✅ 可用';
          };

          const statusColor = (r) => {
            // 限流/凭证失效优先于锁定显示 —— 它们是真实故障，不该被 📌 盖住
            if (r.status === 'rate-limited' || r.status === 'rejected' || r.status === 'restricted') return '#e5484d';
            if (isPinnedRow(r)) return '#8e4ec6';
            if (r.current) return '#30a46c';
            const min2 = Number(cfg.youngAccountMinCredits) || 0;
            if (min2 > 0 && typeof r.credits === 'number' && r.credits < min2) return '#f5d90a';
            return 'inherit';
          };

          const fmtRetry = (ms) => {
            if (!ms) return '—';
            const d = new Date(ms);
            const diffMin = Math.round((ms - Date.now()) / 60000);
            // 只显示相对时间（「8 小时后」），日期藏在悬停提示里 —— 列太窄，全写进去会把整行挤宽
            const left = diffMin > 60 ? `${Math.floor(diffMin / 60)} 小时后` : `${diffMin} 分钟后`;
            const when = d.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
            return diffMin > 0 ? left : when;
          };

          // 「本轮」列（2026-11-17 用户要求「加本轮」）：
          // 前面三列（今日请求 / 服务时长 / 今日消耗）都是**当日累计**，
          // 而切换判据（500 次 / 120 分活跃 / 400 分）用的是**本轮**口径。
          // 两个口径并排摆着不标注，就会出现「这号今天跑了一千多次、快五小时
          // 还没换，是不是没生效」的误判（2026-11-17 用户当场质疑过）。
          // 这一列把本轮三个值一起摆出来，比值到达上限时标红。
          // 「本轮」列已于 2026-12-11 按用户要求移除（m10916：「本轮这边改一下
          // 这列就不用显示了」）：rotate 已降为纯统计、不再按次数切号，本轮进度
          // 没有判据意义，只会在表里制造「17/250」这种看了要问的噪声。
          // 码道的「本轮」列保留 —— 码道池仍 enabled=true，那一列还是真判据。
          const headers = ['锁定', '账号', '剩余积分', '今日请求', '服务时长', '今日消耗', '异常', '切换', '网关', '状态', '解封时间', '到期', '质保'];
          const aligns = ['center', 'left', 'right', 'right', 'right', 'right', 'right', 'right', 'left', 'left', 'left', 'left', 'left'];

          // 服务时长（2026-12-11 改）：与「今日请求」同源 —— 取 gateway.log 里
          // 这个号今天**有请求落地的分钟数**。为什么不再用 stats.json 的 servedMs：
          // 那是本地会话账，本机流量全走 8787 之后它只剩停摆期的虚数
          // （实测某号 4 次请求 / 1486 分钟）。
          // 为什么不用 affinity 的 servedMs：那个按「绑定起始」累计、跨天不清零，
          // 而且只有当前被网关绑定的那一个号有值，其余全是 0，列看起来像坏了。
          // 代价：跨分钟连续性被抹平（20:00:59 与 20:01:01 记 2 分钟），
          // 只作展示，绝不参与计费或切号判据。
          const fmtServed = (r) => {
            const m = Number(r.servedMin) || 0;
            if (m <= 0) return '—';
            return m >= 60 ? Math.floor(m / 60) + ' 时 ' + (m % 60) + ' 分' : m + ' 分';
          };

          // 本轮进度（只有现任号有值）：`次数/上限 · 活跃分/上限 · 消耗/上限`。
          // 与上面三列的当日累计口径不同，这里三项就是切换判据本身。
          const fmtRound = (r) => {
            const rd = r && r.round;
            if (!rd) return '—';
            const cMax = Number(cfg.maxRequestsPerAccount) || 0;
            const mMax = Number(cfg.maxMinutesPerAccount) || 0;
            const kMax = Number(cfg.maxCreditsPerAccount) || 0;
            const parts = [];
            parts.push(String(Number(rd.count) || 0) + (cMax > 0 ? '/' + cMax : ''));
            if (mMax > 0) parts.push((Number(rd.activeMin) || 0) + '/' + mMax + '分');
            if (kMax > 0) parts.push((Number(rd.credits) || 0).toFixed(0) + '/' + kMax + '分');
            // 🌐 = 这个号的「本轮」里含网关/API Key 的请求（不只是本地会话）
            return (rd.gw ? '🌐 ' : '') + parts.join(' · ');
          };

          // 本轮任一指标到上限就标红 —— 那个号下一秒就该被切走了。
          const roundStyle = (r) => {
            const rd = r && r.round;
            if (!rd) return { opacity: 0.3 };
            const cMax = Number(cfg.maxRequestsPerAccount) || 0;
            const mMax = Number(cfg.maxMinutesPerAccount) || 0;
            const kMax = Number(cfg.maxCreditsPerAccount) || 0;
            const hot =
              (cMax > 0 && (Number(rd.count) || 0) >= cMax) ||
              (mMax > 0 && (Number(rd.activeMin) || 0) >= mMax) ||
              (kMax > 0 && (Number(rd.credits) || 0) >= kMax);
            return hot
              ? { color: '#e5484d', fontWeight: 700 }
              : { fontSize: 12, opacity: 0.85 };
          };

          // 网关占用的墙钟时长（按绑定起始累计）。不足 1 分钟显示秒，
          // 否则刚绑上、刚开始用的号一直显示 0 分，看不出有没有在走。
          const fmtGwMinutes = (ms) => {
            const v = Number(ms) || 0;
            if (v <= 0) return '0 秒';
            const m = Math.round(v / 60000);
            return m < 1 ? Math.round(v / 1000) + ' 秒' : m + ' 分';
          };

          // 网关列：这个号是不是被某个 Key 长期占着（Key 粘性绑定）。
          // 用户原话「次数和时间也不用显示了，节省空间」——只显示 Key 名，
          // 次数与时长挪到悬停提示里。
          const fmtGw = (r) => {
            if (!r.gw) return '—';
            return '🔗 ' + r.gw.keyName;
          };
          const fmtGwTitle = (r) => {
            if (!r.gw) return undefined;
            const parts = [];
            if (r.gw.requests) parts.push(r.gw.requests + ' 次');
            const dur = fmtGwMinutes(r.gw.servedMs);
            if (dur !== '0 秒') parts.push(dur);
            return parts.length ? parts.join(' · ') : undefined;
          };

          // 到期列：最近到期积分包的时间（panel.json 的 nearestExpiryMs，
          // 来自 /usage 的 credits.nearestExpiryMs）。显示 MM-DD（当年）或 YYYY-MM-DD（跨年），
          // 距今天数附在后面；≤10 天红字提醒，>10 天正常灰。
          // 2026-11-07 追加：rotate 现在每 30 分钟从上游账单接口拉每包明细
          // （expiringPacks = ≤10 天内到期的非月度包 [{remain,size,expireMs}]），
          // 剩余量>0 时把「剩 remain/size」并进日期里 —— 用户原话「比如 1300/2000，
          // 这样还知道需要用掉多少」。多包时只显示最先到期那个（和 nearestExpiryMs 同一包）。
          const fmtExpiry = (r) => {
            const ms = Number(r.nearestExpiryMs);
            if (!Number.isFinite(ms) || ms <= 0) return null;
            const d = new Date(ms);
            const y = d.getFullYear();
            const nowY = new Date().getFullYear();
            const date = (y === nowY ? '' : y + '-') +
              String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
            const days = Math.ceil((ms - Date.now()) / 86400e3);
            // 找 expireMs 与 nearestExpiryMs 同天（±12h）的包，拿它的剩余量
            const packs = Array.isArray(r.expiringPacks) ? r.expiringPacks : [];
            const hit = packs.find((p) => Math.abs(Number(p.expireMs) - ms) < 12 * 3600e3);
            const remain = hit && Number(hit.size) > 0
              ? Math.round(Number(hit.remain)) + '/' + Math.round(Number(hit.size))
              : null;
            return { date, days, remain };
          };

          // 质保列（2026-12-11 用户要求）：只对卖家承诺「401 质保」的那批号显示。
          // panel.json rows[].warranty = {sinceMs, untilMs, daysLeft, expired, note}，
          // 没登记质保的号是 null → 显示 —。
          // 显示规则：剩余天数 ≤3 天橙字提醒；已过保红字「已过保」；其余灰字「N 天」。
          const fmtWarranty = (r) => {
            const w = r && r.warranty;
            if (!w) return null;
            const days = Number(w.daysLeft);
            if (!Number.isFinite(days)) return null;
            const d = new Date(Number(w.untilMs));
            const untilText = d.toLocaleDateString('zh-CN');
            const note = w.note ? '（' + w.note + '）' : '';
            if (w.expired === true || days <= 0) {
              return { text: '已过保', title: '质保已到期：' + untilText + ' 起卖家不再负责 401' + note, color: '#e5484d', weight: 700 };
            }
            // 2026-12-11 用户要求（m10916）：「只要显示剩余天数就行了」——
            // 去掉原来的「共N天 · 」前缀，格子里只留「N 天」。
            return {
              text: days + ' 天',
              title: '质保至 ' + untilText + '，还剩 ' + days + ' 天' + (w.days ? '（共 ' + w.days + ' 天）' : '') + note,
              color: days <= 3 ? '#f76b15' : 'inherit',
              weight: days <= 3 ? 600 : 400,
            };
          };

          // 今日请求：统一用网关口径（2026-12-11）。
          // WB 本地网关调用与 API Key 调用都经 8787 网关，gateway.log 的
          // 「请求完成 … acct=<号>」对两条路是同一份记录 —— 请求次数与
          // 「今日消耗」（同一份日志的 credit 合计）因此同源，不会出现
          // 「4 次请求 / 消耗 6.73 分」这种对不上的行。
          // 悬停标题里保留本地 / 网关的拆分，方便排查「这个号今天到底跑了多少」。
          const fmtLocalReq = (r) => {
            const n = Number(r.requests);
            if (Number.isFinite(n)) return String(n);
            // 老版本 panel.json 没有这个字段时的兜底
            return String(Math.max(0, (Number(r.requestsLocal) || 0) + ((r.gw && Number(r.gw.requests)) || 0)));
          };
          const localReqTitle = (r) => {
            const gw = (r.gw && Number(r.gw.requests)) || 0;
            const local = (Number(r.requestsLocal) || 0) + (Number(r.requestsSession) || 0) - gw;
            return '今日请求（网关口径）：共 ' + (Number(r.requests) || 0) + ' 次\n本地会话：' + Math.max(0, local) + ' 次\n网关（含 API Key 调用）：' + Math.max(0, gw) + ' 次';
          };

          return h(
            'div',
            { style: { marginTop: 10 } },
            h(
              'div',
              { style: { fontSize: 12, opacity: 0.7, marginBottom: 6 } },
              '账号明细（确认异常在最上，然后可用，养号沉底；组内按剩余积分从高到低）'
            ),
            // 换号判据自证（2026-11-27）：面板必须能回答「为什么这时候切了」。
            // 阈值类判据看「本轮」列；临期抢占是新加的一条——有号临期燃烧门槛
            // 超过现任 N 倍时，不等阈值打满就先切过去烧它的临期分。
            (function () {
              const th2 = (panel && panel.threshold) || {};
              const minBurn = Number(th2.expiryTakeoverMinBurn) || 0;
              const ratio = Number(th2.expiryTakeoverRatio) || 0;
              const minServed = Number(th2.expiryTakeoverMinServed) || 0;
              const cMax2 = Number(th2.maxRequestsPerAccount) || 0;
              const mMax2 = Number(th2.maxMinutesPerAccount) || 0;
              const kMax2 = Number(th2.maxCreditsPerAccount) || 0;
              const parts = [];
              // 2026-12-11：rotate 已降为纯统计（config.enabled=false，换号交给
              // 8787 网关的 key 粘性），这里必须明说，否则表格上方的判据阈值会让
              // 人误以为「到 250 次就会切」。
              const rotOff = th2.enabled === false || cfg.enabled === false;
              if (rotOff) {
                parts.push('自动换号已关闭（只统计，不切号；换号交给 8787 网关的 Key 粘性）');
              } else if (cMax2 > 0 || mMax2 > 0 || kMax2 > 0) {
                parts.push('阈值 ' + cMax2 + ' 次 / ' + mMax2 + ' 分 / ' + kMax2 + ' 分');
              }
              if (!rotOff) {
                if (minBurn > 0 && ratio > 0) {
                  parts.push('临期抢占 ≥' + minBurn + ' 分/天 且 ≥现任 ' + ratio + ' 倍、现任已服务 ≥' + minServed + ' 次');
                } else {
                  parts.push('临期抢占已关闭');
                }
              }
              parts.push('月度包不计入（月结重置不是作废）');
              return h(
                'div',
                { style: { fontSize: 11, opacity: 0.55, marginBottom: 6, lineHeight: 1.7 } },
                (rotOff ? '当前状态：' : '换号判据：') + parts.join('；')
              );
            })(),
            h(
              'div',
              { style: { overflowX: 'auto' } },
              h(
                'table',
                { style: { width: '100%', borderCollapse: 'collapse' } },
                h('thead', null, h('tr', null, headers.map((t, i) => th(t, aligns[i])))),
                h(
                  'tbody',
                  null,
                  rows.map((r) =>
                    h(
                      'tr',
                      { key: r.accountId },
                      // 锁定勾选框：勾上=加入锁定队列（跳过所有切换判据）。
                      // 多选语义 —— 勾选顺序 = 使用优先级（先勾的先用，建议异常号先勾）；
                      // 取消勾选只把该号移出队列，其他锁定号不受影响。
                      (function () {
                        const isPinned = isPinnedRow(r);
                        const order = isPinned ? pinnedIds.indexOf(r.accountId) + 1 : null;
                        return td(
                          h('input', {
                            type: 'checkbox',
                            checked: isPinned,
                            disabled: busy,
                            title: isPinned
                              ? '已锁定（第 ' + order + ' 优先）：不按次数/时长/消耗切号，也不受养号门槛限制；限流或余额<100 时临时跳过，恢复后自动回来'
                              : '勾选即加入锁定队列（勾选顺序=优先级）：用到限流或余额<100 才跳到下一个',
                            onChange: function (e) {
                              const next = e.target.checked
                                ? pinnedIds.concat([r.accountId])
                                : pinnedIds.filter(function (x) { return x !== r.accountId; });
                              save({ pinAccountIds: next });
                            },
                            style: { cursor: 'pointer', width: 15, height: 15 },
                          }),
                          'center'
                        );
                      })(),
                      td(
                        h(
                          'span',
                          { style: { display: 'inline-flex', alignItems: 'center', gap: 6 } },
                          h('span', { style: { fontWeight: 600 } }, '尾号 ' + r.tail4),
                          // 2026-11-07 用户四次调整：状态列已有「📌 已锁定」，账号列不再
                          // 重复显示 📌N 顺序徽标；异常标识恢复用之前的**警告图标 ⚠️**
                          // （仅确认异常 >10 分/天，abnormalDaily 才显示，才排最上）。
                          r.abnormalDaily
                            ? h(
                                'span',
                                {
                                  style: {
                                    fontSize: 11,
                                    color: '#ff6369',
                                    fontWeight: 600,
                                    marginRight: 4,
                                  },
                                  title:
                                    '异常账号：余额在掉但本机没有它的请求，判定为别人在用。' +
                                    '这部分积分不计入今日消耗（异常扣除 ' +
                                    Number(r.creditsIgnored || 0).toFixed(2) +
                                    ' 分）',
                                },
                                '⚠️'
                              )
                            : null,
                          // ⏰ 时钟标识（2026-11-07 用户要求）：最近到期积分包 ≤10 天的号
                          // 在账号后加个时钟，提醒「这个号的积分要开始缩水了，先烧它的」。
                          // 数据源与「到期」列同字段（nearestExpiryMs），这里只做不打扰的提示。
                          (function () {
                            const ms = Number(r.nearestExpiryMs);
                            if (!Number.isFinite(ms) || ms <= 0) return null;
                            const days = (ms - Date.now()) / 86400e3;
                            if (days > 10) return null;
                            const d = new Date(ms);
                            return h(
                              'span',
                              {
                                style: { fontSize: 11, marginRight: 4 },
                                title: '最近到期积分包：' + d.toLocaleDateString('zh-CN') +
                                  '（还剩 ' + Math.max(0, Math.ceil(days)) + ' 天）',
                              },
                              '⏰'
                            );
                          })(),
                          r.member ? null : h('span', { style: { fontSize: 10, opacity: 0.5 } }, '未勾选')
                        )
                      ),
                      td(r.credits == null ? '—' : r.credits.toFixed(2), 'right'),
                      td(
                        fmtLocalReq(r),
                        'right',
                        (function () {
                          // 一天跑了多少次：100 白、200 绿、300 黄、400 橙、400 以上红
                          // 2026-12-11 起按网关口径（本地 + API Key 同源），与「今日消耗」列一致。
                          const v = Number(r.requests);
                          const n = Number.isFinite(v) ? v : Number(r.requestsLocal) || 0;
                          if (n >= 400) return { color: '#e5484d', fontWeight: 700 };
                          if (n >= 300) return { color: '#f76b15', fontWeight: 700 };
                          if (n >= 200) return { color: '#f5d90a', fontWeight: 600 };
                          if (n >= 100) return { color: '#30a46c', fontWeight: 600 };
                          return null;
                        })(),
                        { title: localReqTitle(r) }
                      ),
                      td(fmtServed(r), 'right'),
                      // 今日消耗：只显示本机消耗。机外扣分移到独立的「异常」列
                      // （2026-11-07 用户要求），这一列不再混排，宽度也省出来了。
                      td(
                        r.creditsSpent > 0 ? '−' + r.creditsSpent.toFixed(2) : '—',
                        'right',
                        (function () {
                          // 今日消耗积分：<100 白 / <200 绿 / <300 黄 / 300~500 橙 / ≥500 红
                          const v = Number(r.creditsSpent) || 0;
                          const base = { opacity: v > 0 ? 1 : 0.4 };
                          if (v >= 500) return Object.assign(base, { color: '#e5484d', fontWeight: 700 });
                          if (v >= 300) return Object.assign(base, { color: '#f76b15', fontWeight: 700 });
                          if (v >= 200) return Object.assign(base, { color: '#f5d90a', fontWeight: 600 });
                          if (v >= 100) return Object.assign(base, { color: '#30a46c', fontWeight: 600 });
                          return base;
                        })()
                      ),
                      // 「本轮」单元格已于 2026-12-11 移除（列已删），见表头注释。
                      // 异常列：机外扣分（余额掉了但本机没有请求）。有扣分就显示
                      // 数量——2026-11-07 四次调整：**≤10 分黄色、>10 分红色**，
                      // 数字前不再带 ▲/⚠️ 图标（用户原话「这列的感叹号去掉」）。
                      td(
                        (function () {
                          const ig = Number(r.creditsIgnored) || 0;
                          if (!(ig > 0)) return h('span', { style: { opacity: 0.3 } }, '—');
                          const confirmed = r.abnormalDaily === true;
                          return h(
                            'span',
                            {
                              style: {
                                fontSize: 12,
                                color: confirmed ? '#ff6369' : '#f5d90a',
                                fontWeight: 700,
                              },
                              title:
                                '异常扣分：余额在掉但本机没有它的请求，判定为别人在用。' +
                                '这部分积分不计入今日消耗。今天已扣 ' +
                                ig.toFixed(2) +
                                ' 分（超过 10 分/天算确认异常）',
                            },
                            '−' + ig.toFixed(2)
                          );
                        })(),
                        'right',
                        { opacity: (Number(r.creditsIgnored) || 0) > 0 ? 1 : 0.5 }
                      ),
                      td(String(r.switches), 'right'),
                      // 网关占用标识：被 Key 粘性绑定占着的号，本地轮换会避开它
                      td(
                        fmtGw(r),
                        'left',
                        {
                          opacity: r.gw ? 1 : 0.35,
                          color: r.gw ? '#8e4ec6' : 'inherit',
                          fontSize: 12,
                        },
                        {
                          title: r.gw
                            ? '网关绑定：' +
                              r.gw.keyName +
                              '｜累计 ' +
                              (r.gw.requests || 0) +
                              ' 次 / ' +
                              (r.gw.credits || 0) +
                              ' 分｜网关用时 ' +
                              fmtGwMinutes(r.gw.servedMs) +
                              '｜最近 ' +
                              (r.gw.lastUsedAtMs ? new Date(r.gw.lastUsedAtMs).toLocaleString('zh-CN') : '—')
                            : '',
                        }
                      ),
                      // 状态列旁边的禁用号说明（「自已用、郭春洪」等）——原样保留
                      td(statusText(r), 'left', { color: statusColor(r), fontWeight: r.current ? 600 : 400 }),
                      td(
                        fmtRetry(r.retryAtMs),
                        'left',
                        { opacity: r.retryAtMs ? 1 : 0.4 },
                        r.retryAtMs ? { title: '解封时刻：' + new Date(r.retryAtMs).toLocaleString('zh-CN') } : undefined
                      ),
                      // 到期列（2026-11-07 用户要求）：最近到期积分包的日期 + 剩余天数
                      // + 该包剩余量「remain/size」（rotate 每 30 分钟从上游拉一次明细）。
                      // ≤10 天红字（和账号列 ⏰ 同口径），其余正常灰；读不到显示 —。
                      td(
                        (function () {
                          const e = fmtExpiry(r);
                          // 2026-12-01 用户要求：把 500 月度包的到期也显示出来（方案 A，只显示不改排序）。
                          // 月度包月结（每月 1 号 00:00，expireMs=CycleEndTime）不会成为「最近到期」，
                          // 原到期列永远只显示日包，导致月度包余量到期看不见（今天 2,013 分就这么无声作废）。
                          const ps = Array.isArray(r.expiringPacks) ? r.expiringPacks : [];
                          const mp = ps
                            .filter((p) => p.monthly && Number(p.remain) > 0)
                            .sort((a, b) => (Number(a.expireMs) || Infinity) - (Number(b.expireMs) || Infinity))[0];
                          const nodes = [];
                          if (!e) {
                            nodes.push(h('span', { style: { opacity: 0.3 } }, '—'));
                          } else {
                            const soon = e.days <= 10;
                            // 用户原话「21天 (100/2000) 这样就行了」——紧凑格式：
                            // 「11-30（23 天）　剩 706/1500」太长显示不全，改成「23天 (707/1500)」
                            const text = Math.max(0, Math.ceil(e.days)) + '天' +
                              (e.remain ? ' (' + e.remain + ')' : '');
                            nodes.push(
                              h(
                                'span',
                                {
                                  style: {
                                    color: soon ? '#ff6369' : 'inherit',
                                    fontWeight: soon ? 600 : 400,
                                  },
                                  title: soon
                                    ? new Date(Number(r.nearestExpiryMs)).toLocaleDateString('zh-CN') + ' 到期，优先用这个号把临期积分烧掉' + (e.remain ? '（该包剩 ' + e.remain + ' 分）' : '')
                                    : new Date(Number(r.nearestExpiryMs)).toLocaleDateString('zh-CN') + ' 到期' + (e.remain ? '（该包剩 ' + e.remain + ' 分）' : ''),
                                },
                                text
                              )
                            );
                          }
                          if (mp) {
                            const md = new Date(Number(mp.expireMs));
                            const mstr = (md.getFullYear() === new Date().getFullYear() ? '' : md.getFullYear() + '-') +
                              String(md.getMonth() + 1).padStart(2, '0') + '-' + String(md.getDate()).padStart(2, '0');
                            nodes.push(
                              h(
                                'div',
                                { style: { fontSize: 11, color: '#7b61ff', opacity: 0.75 }, title: '500 积分月度包：剩 ' + Math.round(Number(mp.remain)) + '/' + Math.round(Number(mp.size)) + ' 分，' + new Date(Number(mp.expireMs)).toLocaleString('zh-CN') + ' 月结清零' },
                                '500→' + mstr
                              )
                            );
                          }
                          return h('div', null, ...nodes);
                        })(),
                        'left',
                        { fontSize: 12, opacity: fmtExpiry(r) ? (fmtExpiry(r).days <= 10 ? 1 : 0.7) : 0.5 }
                      ),
                      // 质保列（2026-12-11）：只对登记过质保的批次显示，其余 —。
                      td(
                        (function () {
                          const w = fmtWarranty(r);
                          if (!w) return h('span', { style: { opacity: 0.3 } }, '—');
                          return h(
                            'span',
                            { style: { color: w.color, fontWeight: w.weight }, title: w.title },
                            w.text
                          );
                        })(),
                        'left',
                        { fontSize: 12, opacity: fmtWarranty(r) ? (fmtWarranty(r).color === '#e5484d' ? 1 : 0.85) : 0.4 }
                      )
                    )
                  )
                )
              )
            ),
            panel && panel.atMs
              ? h(
                  'div',
                  { style: { fontSize: 11, opacity: 0.45, marginTop: 6 } },
                  '统计时间：' + new Date(panel.atMs).toLocaleString('zh-CN') + '　每日 0 点重置' +
                    (function () {
                      // 异常扣分合计：这些分不计入「今日消耗」，但要让人看见总共被扣了多少
                      const ig = rows.reduce((s, r) => s + (Number(r.creditsIgnored) || 0), 0);
                      if (ig < 0.01) return '';
                      const n = rows.filter((r) => Number(r.creditsIgnored) >= 2).length;
                      return '　⚠️ 异常账号 ' + n + ' 个，另扣 ' + ig.toFixed(2) + ' 分（未计入统计）';
                    })() +
                    (function () {
                      // 质保汇总（2026-12-11）：只对登记过质保的批次显示。
                      const wt = Number(panel.totals && panel.totals.warrantyTotal) || 0;
                      if (wt <= 0) return '';
                      const we = Number(panel.totals.warrantyExpired) || 0;
                      const wx = Number(panel.totals.warrantyExpiring) || 0;
                      const parts = ['质保 ' + wt + ' 个'];
                      if (we > 0) parts.push(we + ' 个已过保');
                      if (wx > 0) parts.push(wx + ' 个 ≤3 天到期');
                      return '　🔒 ' + parts.join('，');
                    })()
                )
              : null
          );
        })(),

        h('hr', { style: { margin: '10px 0', opacity: 0.15 } }),

        /* ---------- 码道 CodeArts · 独立池（2026-11-26 用户要求）----------
         * 用户原话：「账号轮换加上 codearts 的账号，不和workbuddy账号混用
         * 单独处理，列表上加个隔离，不进入网关只本地使用」。
         *
         * 所以这里是**独立一块**，不是混进上面那张表加一列 —— 两池的账号体系
         * 来源就不同（WorkBuddy 是 workbuddy-vault 的 22 个号；码道是
         * CodeArts 网关的 6 个号：3 个永久 AK/SK + 3 个 OAuth），阈值也不同
         * （200 次 vs 500 次），混排会让「今日消耗」这种合计变成没有意义的两池相加。
         *
         * 数据源：/status 的 panelCodearts（rotate.cjs 旁路跑的
         * codearts-pool.cjs 写的 panel-codearts.json）。它整块 null 说明
         * 还没跑过一轮或码道池被关了。
         */
        (function () {
          const cp = snap && snap.panelCodearts;
          const badge = h(
            'span',
            {
              style: {
                fontSize: 10,
                padding: '1px 5px',
                borderRadius: 3,
                background: 'rgba(79,142,247,.18)',
                color: '#4f8ef7',
                border: '1px solid rgba(79,142,247,.45)',
                marginLeft: 6,
                verticalAlign: 'middle',
              },
              title: '独立池：与 WorkBuddy 账号互不共用，也不参与 8787 网关选号 —— 只服务本机 DSH 会话',
            },
            '隔离 · 不进网关'
          );

          if (!cp || !Array.isArray(cp.rows) || !cp.rows.length) {
            return h(
              'div',
              { style: { marginTop: 10 } },
              h('div', { style: { fontSize: 12, opacity: 0.7, marginBottom: 4 } }, '码道 CodeArts 独立池 ', badge),
              h(
                'div',
                { style: { fontSize: 12, opacity: 0.55, padding: '4px 0' } },
                cp === null || cp === undefined
                  ? '暂无数据（等 rotate.cjs 跑一轮；码道池可在 config.codearts.enabled 里关闭）'
                  : '池内暂无账号'
              )
            );
          }

          const th2 = (text, align) =>
            h(
              'th',
              {
                style: {
                  textAlign: align || 'left',
                  padding: '6px 8px',
                  fontWeight: 500,
                  opacity: 0.65,
                  fontSize: 11,
                  whiteSpace: 'nowrap',
                  borderBottom: '1px solid rgba(128,128,128,.25)',
                  position: 'sticky',
                  top: 0,
                  zIndex: 1,
                  background: 'var(--dsw-alias-bg-layer-2, #1f2026)',
                },
              },
              text
            );

          const td2 = (content, align, style, attrs) =>
            h(
              'td',
              Object.assign(
                {
                  style: Object.assign(
                    {
                      textAlign: align || 'left',
                      padding: '6px 8px',
                      fontSize: 12,
                      whiteSpace: 'nowrap',
                      borderBottom: '1px solid rgba(128,128,128,.1)',
                    },
                    style || {}
                  ),
                },
                attrs || {}
              ),
              content
            );

          const t = cp.threshold || {};
          const cMax = Number(t.maxRequestsPerAccount) || 0;
          const mMax = Number(t.maxMinutesPerAccount) || 0;
          const kMax = Number(t.maxCreditsPerAccount) || 0;

          // 「本轮」：与 WorkBuddy 同款三合一，但上限取码道自己那套（200/120/400）
          const fmtCrawRound = (r) => {
            const rd = r && r.round;
            if (!rd) return '—';
            const parts = [String(Number(rd.count) || 0) + (cMax > 0 ? '/' + cMax : '')];
            if (mMax > 0) parts.push((Number(rd.activeMin) || 0) + '/' + mMax + '分');
            if (kMax > 0) parts.push((Number(rd.credits) || 0).toFixed(0) + '/' + kMax + '分');
            return parts.join(' · ');
          };
          const crawRoundStyle = (r) => {
            const rd = r && r.round;
            if (!rd) return { opacity: 0.3 };
            const hot =
              (cMax > 0 && (Number(rd.count) || 0) >= cMax) ||
              (mMax > 0 && (Number(rd.activeMin) || 0) >= mMax) ||
              (kMax > 0 && (Number(rd.credits) || 0) >= kMax);
            return hot ? { color: '#e5484d', fontWeight: 700 } : { fontSize: 12, opacity: 0.85 };
          };
          const fmtServed2 = (r) => {
            const m = Number(r.servedMin) || 0;
            if (m <= 0) return '—';
            return m >= 60 ? Math.floor(m / 60) + ' 时 ' + (m % 60) + ' 分' : m + ' 分';
          };
          const statusColor2 = (r) => {
            if (r.current) return '#30a46c';
            if (r.healthState && r.healthState !== 'available' && r.healthState !== 'unknown') return '#e5484d';
            return 'inherit';
          };

          // 「网关」列：8788 CodeArts 网关把这个号钉在哪个 Key 上（null = 网关没用它）。
          // 被网关占着的号轮换器不会抽走，所以这一列也是「为什么这个号没被换」的解释。
          const headers2 = ['账号', '计划', '剩余积分', '临期积分', '今日请求', '服务时长', '今日消耗', '本轮', '切换', '签到', '网关', '状态'];
          const aligns2 = ['left', 'left', 'right', 'right', 'right', 'right', 'right', 'right', 'right', 'center', 'left', 'left'];

          return h(
            'div',
            { style: { marginTop: 10 } },
            h(
              'div',
              { style: { fontSize: 12, opacity: 0.75, marginBottom: 2 } },
              '码道 CodeArts 独立池 ',
              badge,
              h('span', { style: { opacity: 0.5, fontSize: 11, marginLeft: 6 } }, cp.note || '')
            ),
            h(
              'div',
              { style: { fontSize: 11, opacity: 0.45, marginBottom: 6 } },
              '切号走 CodeArts 网关的 /admin/accounts/activate（写 active-account.json 钉号）；阈值独立：' +
                cMax + ' 次 / ' + mMax + ' 分 / ' + kMax + ' 分' +
                (t.minRemain ? '，余额 <' + t.minRemain + ' 换' : '') +
                '；签到分优先：' +
                (t.checkinTakeover === false
                  ? '已关闭'
                  : '今天的 ' +
                    (Number(t.checkinDailyPerAccount) || 0) +
                    ' 分签到额度烧完且现任已服务 ≥' +
                    (Number(t.checkinTakeoverMinServed) || 0) +
                    ' 次，就切到还有签到分的号（当天有效，不烧作废）')
            ),
            h(
              'div',
              { style: { overflowX: 'auto' } },
              h(
                'table',
                { style: { width: '100%', borderCollapse: 'collapse' } },
                h('thead', null, h('tr', null, headers2.map((x, i) => th2(x, aligns2[i])))),
                h(
                  'tbody',
                  null,
                  cp.rows.map((r) =>
                    h(
                      'tr',
                      { key: r.accountId },
                      td2(
                        h(
                          'span',
                          { style: { display: 'inline-flex', alignItems: 'center', gap: 6 } },
                          h('span', { style: { fontWeight: 600 } }, r.name || String(r.accountId).slice(0, 8)),
                          // 码道号没有「尾号」概念，用 label 的最后 4 位辅助辨认
                          r.tail4 && r.name && String(r.name).indexOf(r.tail4) === -1
                            ? h('span', { style: { fontSize: 10, opacity: 0.45 } }, r.tail4)
                            : null
                        )
                      ),
                      td2(r.plan || '—', 'left', { opacity: r.plan ? 0.75 : 0.3, fontSize: 11 }),
                      td2(
                        r.credits == null ? '—' : Number(r.credits).toFixed(2),
                        'right',
                        (function () {
                          const v = Number(r.credits);
                          if (!Number.isFinite(v)) return { opacity: 0.3 };
                          if (v <= 0) return { color: '#e5484d', fontWeight: 700 };
                          if (v < 200) return { color: '#f76b15', fontWeight: 600 };
                          return null;
                        })()
                      ),
                      // 临期积分（2026-11-27）：当天不用就作废的那笔（签到分优先被扣）。
                      // 用橙色提示「今天不烧就没了」，0 就淡显 —，避免整列噪音。
                      td2(
                        Number(r.expiring) > 0 ? Number(r.expiring).toFixed(2) : '—',
                        'right',
                        Number(r.expiring) > 0
                          ? { color: '#f76b15', fontWeight: 600 }
                          : { opacity: 0.25 },
                        Number(r.expiring) > 0
                          ? { title: '今日临期：当天不用就作废（签到分优先被扣）' }
                          : undefined
                      ),
                      td2(String(Number(r.requests) || 0), 'right'),
                      td2(fmtServed2(r), 'right'),
                      td2(
                        Number(r.creditsSpent) > 0 ? '−' + Number(r.creditsSpent).toFixed(2) : '—',
                        'right',
                        { opacity: Number(r.creditsSpent) > 0 ? 1 : 0.4 }
                      ),
                      td2(fmtCrawRound(r), 'right', crawRoundStyle(r), {
                        title: r.round
                          ? '本轮（现任号自上次切换起）：' + fmtCrawRound(r) + '\n左侧三列是当日累计，这一列才是切换判据'
                          : undefined,
                      }),
                      td2(String(Number(r.switches) || 0), 'right'),
                      td2(String(r.checkin || '—'), 'center', {
                        opacity: r.checkin === '已签' ? 0.6 : r.checkin === '可签' ? 1 : 0.35,
                        fontSize: 11,
                        color: r.checkin === '可签' ? '#4f8ef7' : 'inherit',
                      }),
                      td2(r.gw ? r.gw : '—', 'left', {
                        opacity: r.gw ? 0.95 : 0.3,
                        fontSize: 11,
                        title: r.gw ? '8788 网关把这个号钉在 Key「' + r.gw + '」上，轮换器不会抽走它' : undefined,
                      }),
                      td2(String(r.status || '—'), 'left', {
                        color: statusColor2(r),
                        fontWeight: r.current ? 600 : 400,
                      })
                    )
                  )
                )
              )
            ),
            cp.totals
              ? h(
                  'div',
                  { style: { fontSize: 11, opacity: 0.5, marginTop: 6 } },
                  (function () {
                    const tt = cp.totals;
                    return (
                      '池内 ' + (Number(tt.accounts) || 0) + ' 个号　合计剩余 ' +
                      (Number(tt.creditsTotal) || 0).toFixed(2) + ' 分　今日 ' +
                      (Number(tt.requests) || 0) + ' 次　消耗 ' +
                      (Number(tt.creditsSpent) || 0).toFixed(2) + ' 分　服务 ' +
                      (Number(tt.servedMin) || 0) + ' 分　累计切换 ' +
                      (Number(tt.switches) || 0) + ' 次' +
                      (cp.atMs ? '　统计时间：' + new Date(cp.atMs).toLocaleString('zh-CN') : '') +
                      (cp.reason ? '　上次换号原因：' + cp.reason : '')
                    );
                  })()
                )
              : null
          );
        })(),

        // ── Loomy 网关用量（2026-12-11 用户要求：轮换器也加下 Loomy 账号，
        // 但只记录每天使用情况，不轮换）──────────────────────────────
        // 数据源：/status 的 panelLoomy（rotate.cjs 旁路跑的 loomy-usage.cjs
        // 写的 panel-loomy.json）。与码道池一样是独立一块：只读，不参与选号换号。
        (function () {
          const lp = snap && snap.panelLoomy;
          const badge = h(
            'span',
            {
              style: {
                fontSize: 10,
                padding: '1px 5px',
                borderRadius: 3,
                background: 'rgba(48,164,108,.18)',
                color: '#30a46c',
                border: '1px solid rgba(48,164,108,.45)',
                marginLeft: 6,
                verticalAlign: 'middle',
              },
              title: '纯账本：只统计 Loomy 网关（8789）每天的用量，不参与任何换号逻辑',
            },
            '只记账 · 不轮换'
          );

          const th2 = (text, align) =>
            h(
              'th',
              {
                style: {
                  textAlign: align || 'left',
                  padding: '6px 8px',
                  fontWeight: 500,
                  opacity: 0.65,
                  fontSize: 11,
                  whiteSpace: 'nowrap',
                  borderBottom: '1px solid rgba(128,128,128,.25)',
                  position: 'sticky',
                  top: 0,
                  zIndex: 1,
                  background: 'var(--dsw-alias-bg-layer-2, #1f2026)',
                },
              },
              text
            );

          const td2 = (content, align, style, attrs) =>
            h(
              'td',
              Object.assign(
                {
                  style: Object.assign(
                    {
                      textAlign: align || 'left',
                      padding: '6px 8px',
                      fontSize: 12,
                      whiteSpace: 'nowrap',
                      borderBottom: '1px solid rgba(128,128,128,.1)',
                    },
                    style || {}
                  ),
                },
                attrs || {}
              ),
              content
            );

          const fmtNum = (v) => String(Number(v) || 0);
          const fmtTokens = (v) => {
            const n = Number(v) || 0;
            return n >= 1e4 ? (n / 1e4).toFixed(1) + ' 万' : String(n);
          };
          const fmtTime = (ms) => {
            if (!ms) return '—';
            const d = new Date(Number(ms));
            const now = new Date();
            const sameDay =
              d.getFullYear() === now.getFullYear() &&
              d.getMonth() === now.getMonth() &&
              d.getDate() === now.getDate();
            const hh = String(d.getHours()).padStart(2, '0');
            const mm = String(d.getMinutes()).padStart(2, '0');
            return sameDay
              ? hh + ':' + mm
              : String(d.getMonth() + 1) + '-' + String(d.getDate()).padStart(2, '0') + ' ' + hh + ':' + mm;
          };

          if (!lp || !lp.today) {
            return h(
              'div',
              { style: { marginTop: 10 } },
              h('div', { style: { fontSize: 12, opacity: 0.7, marginBottom: 4 } }, 'Loomy 网关用量 ', badge),
              h(
                'div',
                { style: { fontSize: 12, opacity: 0.55, padding: '4px 0' } },
                lp === null || lp === undefined
                  ? '暂无数据（等 rotate.cjs 跑一轮；也可在 config.json 的 loomy.enabled=false 关闭记账）'
                  : '今天没有快照（网关 stats.json 还没产出）'
              )
            );
          }

          const t = lp.today;
          const rows = Array.isArray(t.accountRows) ? t.accountRows : [];
          const recent = Array.isArray(lp.recent) ? lp.recent : [];
          const nowMs = Date.now();

          const head = [
            h(
              'div',
              { style: { fontSize: 12, opacity: 0.75, marginBottom: 2 } },
              'Loomy 网关用量 ',
              badge,
              h('span', { style: { opacity: 0.5, fontSize: 11, marginLeft: 6 } },
                t.upstream ? '上游 ' + String(t.upstream).replace(/^https?:\/\//, '') : '',
                t.defaultModel ? ' · 默认模型 ' + t.defaultModel : '')
            ),
            h(
              'div',
              { style: { fontSize: 11, opacity: 0.45, marginBottom: 6 } },
              '换号由网关按号池自己做，本卡只统计：今天 ' + fmtNum(t.requests) + ' 次 / ' +
                fmtTokens(t.tokens) + ' token / ' + fmtNum(t.points) + ' 分' +
                '；池内 ' + fmtNum(t.poolSize) + ' 号、在岗 ' + fmtNum(t.poolServing) + ' 号' +
                '；模型 ' + fmtNum(t.modelCount) + ' 个' +
                (t.errors ? '；错误 ' + fmtNum(t.errors) : '') +
                (lp.totalDays ? '；已记 ' + fmtNum(lp.totalDays) + ' 天' : '') +
                (t.atMs ? '　统计时间：' + new Date(t.atMs).toLocaleString('zh-CN', { hour12: false }) : '')
            ),
          ];

          const accountTable =
            rows.length > 0
              ? h(
                  'div',
                  { style: { overflowX: 'auto' } },
                  h(
                    'table',
                    { style: { width: '100%', borderCollapse: 'collapse' } },
                    h('thead', null, h('tr', null, ['账号', '槽位', '今日请求', '今日 Token', '今日积分', '最近使用', '状态'].map((x, i) => th2(x, i === 0 || i === 1 || i === 5 || i === 6 ? 'left' : 'right')))),
                    h(
                      'tbody',
                      null,
                      rows.map((r) =>
                        h(
                          'tr',
                          { key: r.id },
                          td2(
                            h(
                              'span',
                              { style: { display: 'inline-flex', alignItems: 'center', gap: 6 } },
                              h('span', { style: { fontWeight: 600 } }, r.phone || String(r.id)),
                              r.tail4 && r.phone && String(r.phone).indexOf(r.tail4) === -1
                                ? h('span', { style: { fontSize: 10, opacity: 0.45 } }, r.tail4)
                                : null
                            )
                          ),
                          td2(r.slot != null ? '槽' + r.slot : '—', 'left', { opacity: r.slot != null ? 0.7 : 0.3, fontSize: 11 }),
                          td2(fmtNum(r.requests), 'right'),
                          td2(fmtTokens(r.tokens), 'right'),
                          td2(r.points > 0 ? String(r.points) : '—', 'right', { opacity: r.points > 0 ? 1 : 0.3 }),
                          td2(fmtTime(r.lastUsedAt), 'left', {
                            title: r.lastUsedAt ? '最近一次被网关使用：' + new Date(Number(r.lastUsedAt)).toLocaleString('zh-CN', { hour12: false }) : undefined,
                          }),
                          td2(
                            h(
                              'span',
                              { style: { display: 'inline-flex', alignItems: 'center', gap: 6 } },
                              h('span', { style: { color: r.serving ? '#30a46c' : '#e5484d', fontWeight: r.serving ? 600 : 400 } }, r.serving ? '在线' : '离线'),
                              r.cooldownUntil && Number(r.cooldownUntil) > nowMs
                                ? h('span', { style: { fontSize: 10, opacity: 0.55, color: '#f76b15' } }, '冷却中')
                                : null
                            ),
                            'left',
                            { title: r.lastError ? '最近错误：' + r.lastError : undefined }
                          )
                        )
                      )
                    )
                  )
                )
              : null;

          const historyTable =
            recent.length > 0
              ? h(
                  'div',
                  { style: { marginTop: 10, overflowX: 'auto' } },
                  h(
                    'table',
                    { style: { width: '100%', borderCollapse: 'collapse' } },
                    h('thead', null, h('tr', null, ['日期', '请求', 'Token', '积分', '用到的号数'].map((x, i) => th2(x, i === 0 ? 'left' : 'right')))),
                    h(
                      'tbody',
                      null,
                      recent.map((d) =>
                        h(
                          'tr',
                          { key: d.day },
                          td2(d.day || '—', 'left'),
                          td2(fmtNum(d.requests), 'right'),
                          td2(fmtTokens(d.tokens), 'right'),
                          td2(fmtNum(d.points), 'right'),
                          td2(fmtNum(d.accountCount), 'right', { opacity: Number(d.accountCount) > 0 ? 0.85 : 0.3 })
                        )
                      )
                    )
                  )
                )
              : null;

          return h('div', { style: { marginTop: 10 } }, ...head, accountTable, historyTable);
        })(),

        h('hr', { style: { margin: '10px 0', opacity: 0.15 } }),
        h(
          'div',
          { style: { fontSize: 12, lineHeight: 1.8 } },
          h('div', null, '当前账号：' + (st.activeAccountId ? String(st.activeAccountId).slice(0, 12) : '—')),
          // 2026-12-11：rotate 降为纯统计后，这条进度条已经没有「到点就切」的含义，
          // 继续显示「17 / 250 次」会让人以为马上要换号。enabled=false 时改成说明文字。
          cfg.enabled === false
            ? h('div', { style: { opacity: 0.65 } }, '自动换号：已关闭（只统计，不切号；换号交给 8787 网关的 Key 粘性）')
            : h('div', null, '本轮已用：' + st.count + ' / ' + cfg.maxRequestsPerAccount + ' 次（' + pct + '%）'),
          (function () {
            if (cfg.enabled === false) return h('div', { style: { height: 6, margin: '4px 0 8px' } });
            return h(
              'div',
              { style: { height: 6, background: 'rgba(128,128,128,.25)', borderRadius: 3, margin: '4px 0 8px' } },
              h('div', { style: { width: pct + '%', height: '100%', background: '#4f8ef7', borderRadius: 3 } })
            );
          })(),
          h('div', null, '累计切换：' + (st.switches || 0) + ' 次'),
          // ── 累计信息（2026-11-07 用户要求：红框区域加今天池级合计）──
          // 数据来自 panel.json 的 totals（rotate.cjs buildPanel 从 stats.byId 汇总）。
          // 注意作用域：这里在 Card 外层，没有 panel 变量（那是账号表 IIFE 内部的），
          // 必须走 snap.panel —— 第一版写成裸 panel 直接 ReferenceError，整卡白屏。
          // 口径说明：积分=本机消耗（差值法，含网关+本地直连两路）；token 只有网关侧
          // 的精确值（SSE 末帧 usage），本地直连不计入 —— 显示时注明，免得数字对不上被当成 bug。
          snap && snap.panel && snap.panel.totals
            ? (function () {
                const t = snap.panel.totals;
                const spent = Number(t.creditsSpent) || 0;
                const ig = Number(t.creditsIgnored) || 0;
                const exp = Number(t.creditsExpired) || 0;
                const req = Number(t.requests) || 0;
                const reqLocal = Number(t.requestsLocal) || 0;
                const tk = Number(t.totalTokens) || 0;
                const tkOut = Number(t.completionTokens) || 0;
                const hit = Number(t.cacheHitTokens) || 0;
                const miss = Number(t.cacheMissTokens) || 0;
                const fmtTok = (v) =>
                  v >= 1e8 ? (v / 1e8).toFixed(2) + ' 亿'
                  : v >= 1e4 ? (v / 1e4).toFixed(1) + ' 万'
                  : String(v);
                const hitRate = hit + miss > 0 ? Math.round((hit / (hit + miss)) * 100) : null;
                return h(
                  'div',
                  {
                    style: {
                      marginTop: 8,
                      padding: '8px 10px',
                      background: 'rgba(128,128,128,.08)',
                      borderRadius: 6,
                      fontSize: 12,
                      lineHeight: 1.9,
                    },
                  },
                  h('div', { style: { fontWeight: 600, marginBottom: 2 } }, '今日合计（全池）'),
                  h(
                    'div',
                    null,
                    '消耗 ',
                    h('span', { style: { color: spent >= 500 ? '#e5484d' : spent >= 200 ? '#f5d90a' : 'inherit', fontWeight: 600 } }, spent.toFixed(2) + ' 分'),
                    ig > 0
                      ? h('span', { style: { color: '#f5d90a' } }, '　异常另扣 ' + ig.toFixed(2) + ' 分')
                      : null,
                    exp > 0
                      ? h(
                          'span',
                          { style: { color: '#f5a524' }, title: '到期作废：积分包没用完就过期了，不是本机消耗' },
                          '　今日作废 ' + exp.toFixed(2) + ' 分'
                        )
                      : null,
                    '　请求 ' + req + ' 次（本地 ' + reqLocal + '）'
                  ),
                  tk > 0
                    ? h(
                        'div',
                        { style: { opacity: 0.85 } },
                        'Token ' + fmtTok(tk) + '（输出 ' + fmtTok(tkOut) +
                          '，缓存命中 ' + fmtTok(hit) + ' / ' + fmtTok(miss) +
                          (hitRate !== null ? ' · ' + hitRate + '%' : '') + '）',
                        h('span', { style: { opacity: 0.55 } }, '　※ 仅网关侧')
                      )
                    : h('div', { style: { opacity: 0.5 } }, 'Token —（今天还没有网关请求）'),
                  // ── 池内余额合计 + 预计还能用几天（2026-11-09 用户要求）──
                  // 口径：净消耗 = 日均消耗 − 账号数×100 签到收入；净消耗 ≤0 → 99+。
                  // 没有完整历史天时（刚部署）退回按今天估算，标出来免得被当成准数。
                  (function () {
                    const ct = Number(t.creditsTotal);
                    const dl = t.daysLeft;
                    if (!isFinite(ct) || ct <= 0 || !dl || typeof dl !== 'object') return null;
                    const cc = Number(t.creditsAccounts) || 0;
                    let daysTxt;
                    let daysColor = 'inherit';
                    if (dl.unlimited) {
                      daysTxt = '99+';
                      daysColor = '#30a46c';
                    } else if (typeof dl.days === 'number' && isFinite(dl.days)) {
                      // 用户要求：超过 99 天就显示 99+（正好 99 仍按真实值显示）。
                      daysTxt = dl.days > 99 ? '99+' : String(dl.days);
                      daysColor =
                        dl.days < 3 ? '#e5484d'
                        : dl.days < 7 ? '#f76b15'
                        : dl.days < 30 ? '#f5d90a'
                        : '#30a46c';
                    } else {
                      daysTxt = '—';
                    }
                    const bits = [];
                    if (dl.burnPerDay) bits.push('日耗 ' + Number(dl.burnPerDay).toFixed(0));
                    if (dl.dailyIncome) bits.push('签到 +' + dl.dailyIncome);
                    if (dl.isFirstDay) bits.push('按今天估算');
                    return h(
                      'div',
                      null,
                      '剩余 ',
                      h('span', { style: { color: '#30a46c', fontWeight: 600 } }, ct.toFixed(2) + ' 分'),
                      cc > 0 ? h('span', { style: { opacity: 0.55 } }, '（' + cc + ' 个号）') : null,
                      '　预计可用 ',
                      h('span', { style: { color: daysColor, fontWeight: 600 } }, daysTxt + ' 天'),
                      bits.length ? h('span', { style: { opacity: 0.55 } }, '　' + bits.join('，')) : null
                    );
                  })(),
                  // 月度500包汇总（2026-12-01 用户要求：把 500 月度包的到期摆到台面）。
                  // 只显示、不改排序/加权（方案 A）—— 月度包月结时未用余量会清零，今天 2,013 分就这么作废的。
                  (function () {
                    const rs = (snap.panel && snap.panel.rows) || [];
                    let tot = 0, cnt = 0, minExp = Infinity;
                    for (const r2 of rs) {
                      const ps = Array.isArray(r2.expiringPacks) ? r2.expiringPacks : [];
                      let m = 0;
                      for (const p of ps) {
                        if (p.monthly) {
                          m += Number(p.remain) || 0;
                          if (Number(p.expireMs) < minExp) minExp = Number(p.expireMs);
                        }
                      }
                      if (m > 0) { cnt++; tot += m; }
                    }
                    if (cnt === 0) return null;
                    const dt = minExp < Infinity ? new Date(minExp) : null;
                    const days = dt ? Math.ceil((minExp - Date.now()) / 86400e3) : null;
                    const dateStr = dt
                      ? (dt.getFullYear() === new Date().getFullYear() ? '' : dt.getFullYear() + '-') +
                        String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0') +
                        ' ' + String(dt.getHours()).padStart(2, '0') + ':' + String(dt.getMinutes()).padStart(2, '0')
                      : '';
                    const color = days !== null && days <= 5 ? '#e5484d' : days !== null && days <= 14 ? '#f5d90a' : '#7b61ff';
                    return h(
                      'div',
                      null,
                      '月度500包 ',
                      h('span', { style: { color, fontWeight: 600 } }, tot.toFixed(2) + ' 分'),
                      h('span', { style: { opacity: 0.55 } }, '（' + cnt + ' 个号）'),
                      '　' + dateStr + ' 到期',
                      days !== null ? h('span', { style: { opacity: 0.6 } }, '（还有 ' + Math.max(0, days) + ' 天 · 月结清零）') : null
                    );
                  })()
                );
              })()
            : null,
          st.lastSwitchMs
            ? h('div', null, '上次切换：' + new Date(st.lastSwitchMs).toLocaleString('zh-CN'))
            : null,
          st.halted
            ? h('div', { style: { color: '#e5484d' } }, '⚠️ 已暂停自动切换：上次切换后池状态异常，请检查账号池')
            : null,
          (function () {
            const ck = (snap && snap.checkin) || {};
            if (cfg.checkinEnabled === false) return h('div', { style: { opacity: 0.6 } }, '每日签到：已关闭');
            if (!ck.atMs) return h('div', { style: { opacity: 0.6 } }, '每日签到：今天还没签');
            const s = ck.summary || {};
            return h(
              'div',
              { style: { opacity: 0.8 } },
              '每日签到：' +
                (ck.done ? '已完成' : '未全部成功') +
                '　新领 ' +
                (s.claimed || 0) +
                '　已签 ' +
                (s.already || 0) +
                '　' +
                new Date(ck.atMs).toLocaleString('zh-CN')
            );
          })()
        ),

        snap && snap.log && snap.log.length
          ? h(
              'details',
              { style: { marginTop: 10 } },
              h('summary', { style: { cursor: 'pointer', fontSize: 12, opacity: 0.8 } }, '最近切换日志'),
              h(
                'pre',
                {
                  style: {
                    fontSize: 11,
                    lineHeight: 1.6,
                    maxHeight: 220,
                    overflow: 'auto',
                    background: 'rgba(128,128,128,.08)',
                    padding: 8,
                    borderRadius: 6,
                    marginTop: 6,
                  },
                },
                snap.log.join('\n')
              )
            )
          : null
      );
    }

    /**
     * 侧边栏「账号轮换」入口的图标。
     *
     * `sidebar.panellist` 的行是从**条目元数据**渲染的（label 取自 register 的
     * options.label，字形来自 renderSlot(...)），组件返回 null 不会让这一行消失，
     * 只会变成一个空白但仍可点的按钮。所以图标必须真画出东西来。
     * 用纯文本字符而不是图片：这个插件不打包任何资源文件，引外部 URL 会 404。
     */
    function PanelIcon(props) {
      const edge = (props && typeof props.size === 'number' && props.size > 0 ? props.size : 16);
      return h(
        'span',
        {
          style: {
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: edge,
            height: edge,
            fontSize: Math.max(10, Math.round(edge * 0.72)),
            lineHeight: 1,
          },
          'aria-hidden': 'true',
        },
        '🔁'
      );
    }

    exports.name = 'workbuddy-rotation-client';
    exports.inject = ['slots'];

    exports.apply = function apply(ctx) {
      const slots = ctx && ctx.slots;
      if (!slots || typeof slots.inject !== 'function') {
        console.error('[dsh-workbuddy-rotation] slots service unavailable');
        return;
      }

      const registerCard = function (slotName, key) {
        try {
          return slots.inject(slotName, function () {
            return slots.register({ name: slotName, key: key, priority: 10 }, Card);
          });
        } catch (e) {
          console.error('[dsh-workbuddy-rotation] register failed ' + slotName + '#' + key, e);
          return undefined;
        }
      };

      const disposers = [];
      for (const k of CARD_KEYS) {
        const d1 = registerCard('plugins.bundle.config', k);
        if (d1) disposers.push(d1);
        const d2 = registerCard('plugins.row.config', k + '#' + k);
        if (d2) disposers.push(d2);
      }

      // ── 侧边栏「账号轮换」入口 + 对应的主面板（2026-11-17 用户要求） ──
      //
      // 两半要注册成一对：`sidebar.panellist` 的 id 与 `main` 的 key 同名，
      // 点侧边栏那一行才会打开这张面板（宿主按 id 去 `main` 里找同 key 的条目）。
      // 只注册一半的后果：只有图标点不动，或者页面永远进不去。
      //
      // 用自建 id 而不是复用命中宿主的 id —— slot catalog 明确写着
      // 「a fresh id is added beside the shipped entries, while reusing a
      // shipped id puts you in THAT cell and replaces it」，复用会顶掉别人的格子。
      const PANEL_ID = 'workbuddy-rotation';
      const registerPanel = function (slotName, options) {
        try {
          return slots.inject(slotName, function () {
            return slots.register(options, slotName === 'main' ? Card : PanelIcon);
          });
        } catch (e) {
          console.error('[dsh-workbuddy-rotation] panel register failed ' + slotName, e);
          return undefined;
        }
      };
      const dp1 = registerPanel('sidebar.panellist', {
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 3,
        label: '账号轮换',
      });
      if (dp1) disposers.push(dp1);
      const dp2 = registerPanel('main', { name: 'main', key: PANEL_ID, priority: 10 });
      if (dp2) disposers.push(dp2);

      ctx.effect(function () {
        return function () {
          for (const d of disposers) {
            try { d(); } catch (e) { /* ignore */ }
          }
        };
      });
    };


    return module.exports;
  },
});
