/**
 * WorkBuddy 账号轮换 —— Host 侧
 *
 * 职责：
 * 1. 维护轮换配置（enabled / maxRequestsPerAccount / maxMinutesPerAccount …）
 * 2. 暴露只读状态路由，给客户端卡片显示「当前账号、已用次数、上次切换」
 * 3. 提供配置写入口，让卡片能改配置
 *
 * 真正的轮换执行由外部脚本 rotate.cjs 完成（Windows 计划任务每分钟跑一次）——
 * 放在 Host 里做定时器会在 DSH 重启后丢，且改 orderAccountIds 会与插件自己
 * 写配置打架；外部脚本 + 官方 __save 接口是更稳的分工。
 */
import fs from 'node:fs';
import path from 'node:path';

export const name = 'workbuddy-rotation';

/** 需要的服务：webServer 用来注册路由；没有它就无法提供配置卡。 */
export const inject = ['webServer'];

const DEFAULT_CONFIG = {
  enabled: false,
  maxRequestsPerAccount: 80,
  maxMinutesPerAccount: 15,
  checkIntervalSeconds: 60,
  excludeRateLimited: true,
  logRetentionDays: 30,
  // 每日自动签到的时刻（24 小时制）。到了这个点之后，当天第一次轮询才真正打接口。
  checkinHour: 9,
  checkinMinute: 0,
  checkinEnabled: true,
  // 养号阈值：余额低于此值的号暂不参与轮换，靠每日签到涨过线后自动回归。
  // 0 = 关闭。rotate.cjs 与 gateway.cjs 都读这一项，两边口径必须一致。
  youngAccountMinCredits: 0,
  // 积分阈值（2026-11-17 起的主口径）：现任号「本轮」累计消耗达到这个分值就换号。
  // 为什么从「余额%」改成固定分：
  //   ① 百分比要先读余额，余额读不到（凭证 401 的号）时判定会静默失效 ——
  //      实测 3745 因此一路烧到 1368 分才被 500 次上限拦下，按 8% 本可 289 分就换；
  //   ② 百分比预算随余额漂移，同一个号每天允许烧的量都不同，日志数字没法对账；
  //   ③ 与网关侧 affinityMaxCredits 同口径，两个池子的「多少分换」终于一致。
  // 0 = 关闭（此时才回落到 maxCreditPctPerAccount）。
  maxCreditsPerAccount: 0,
  // 旧口径，仅在 maxCreditsPerAccount 为 0 时生效。留着是为了兼容老配置。0 = 关闭。
  maxCreditPctPerAccount: 0,
  // 手动锁定：填一个 accountId 就把该号钉住当现任，跳过所有切换判据
  // （请求数/时长/消耗阈值/养号门槛/排序），用到被上游限流才自动解锁并清空。
  // null / '' = 未锁定。rotate.cjs 与 gateway.cjs 都读这一项。
  // 多选锁定队列（异常号排前面 = 先用；旧单值 pinAccountId 兼容迁移）
  pinAccountIds: [],
  // ── 网关 Key 粘性（gateway.cjs 读，rotate.cjs 不读）──────────────
  // 一个 API Key 钉一个上游账号，只在下列情况才换：累计请求数、累计积分、
  // 余额跌破下限、号失效、闲置太久。为什么要钉：提示词缓存**按账号隔离**，
  // 每换一次号就多付一次全量 prompt（实测冷启动占 27.6% 请求却吃 90.6% 积分）。
  affinityMaxRequests: 300,
  affinityMaxCredits: 300,
  // 闲置多少分钟自动解绑。0 = 不解绑。
  // 没有它，一个上午用一次的 Key 会整天占着号（既不用也不还）。
  affinityIdleMinutes: 120,
  // 余额下限：绑定的号跌到这个值以下就换绑。0 = 用 youngAccountMinCredits 的值。
  affinityMinBalance: 0,
  // 不计入「今日消耗」的账号（accountId 数组）。用于确认被机外共用、
  // 余额在掉但不是我们花的号。留空也没事：rotate.cjs 会自动把「今天本机
  // 一次没用过、余额却在掉」的号判为机外，不进统计。
  creditIgnoreAccountIds: [],
};

function readJSON(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJSONAtomic(file, value) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

export function apply(ctx, config) {
  const dshHome =
    (typeof ctx.get === 'function' ? ctx.get('dshHome') : undefined) ??
    process.env.DSH_HOME ??
    path.join(process.env.USERPROFILE ?? process.env.HOME ?? '', '.dsh');
  const root = path.join(dshHome, 'workbuddy-rotation');
  const configPath = path.join(root, 'config.json');
  const statePath = path.join(root, 'state.json');
  const panelPath = path.join(root, 'panel.json');
  const logPath = path.join(root, 'rotation.log');
  // 码道 CodeArts 独立池（2026-11-26）：自己的 state / panel，与 WorkBuddy 不混算。
  const codeartsStatePath = path.join(root, 'state-codearts.json');
  const codeartsPanelPath = path.join(root, 'panel-codearts.json');
  // Loomy 网关只读账本（2026-12-11）：loomy-usage.cjs 写，纯记账不轮换。
  const loomyPanelPath = path.join(root, 'panel-loomy.json');

  fs.mkdirSync(root, { recursive: true });
  if (!fs.existsSync(configPath)) writeJSONAtomic(configPath, { ...DEFAULT_CONFIG, ...(config ?? {}) });

  const ensureOrigin = (req) => {
    const origin = req.headers.origin;
    return origin === undefined || origin.startsWith('http://127.0.0.1');
  };

  const json = (res, status, body) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(body));
  };

  const disposeStatus = ctx.webServer.register({
    kind: 'exact',
    path: '/plugins/dsh-workbuddy-rotation/status',
    handler: async (req, res) => {
      if (req.method !== 'GET') return json(res, 405, { error: 'method not allowed' });
      if (!ensureOrigin(req)) return json(res, 403, { error: 'origin-not-trusted' });

      const cfg = { ...DEFAULT_CONFIG, ...readJSON(configPath, {}) };
      const state = readJSON(statePath, {});
      let tail = [];
      try {
        tail = fs.readFileSync(logPath, 'utf8').trim().split('\n').filter(Boolean).slice(-40).reverse();
      } catch {
        /* 还没有日志 */
      }

      json(res, 200, {
        ok: true,
        config: cfg,
        state: {
          activeAccountId: state.activeAccountId ?? null,
          count: state.count ?? 0,
          sinceMs: state.sinceMs ?? null,
          switches: state.switches ?? 0,
          lastSwitchMs: state.lastSwitchMs ?? null,
          port: state.port ?? null,
          halted: state.halted === true,
        },
        checkin: readJSON(path.join(root, 'checkin-state.json'), {}),
        panel: readJSON(panelPath, null),
        // 码道独立池：单独一块，前端按 pool 字段分区渲染（用户要求「列表上加个隔离」）
        panelCodearts: readJSON(codeartsPanelPath, null),
        stateCodearts: readJSON(codeartsStatePath, {}),
        // Loomy 网关只读账本：只记录每日用量，不参与轮换
        panelLoomy: readJSON(loomyPanelPath, null),
        log: tail,
      });
    },
  });

  const disposeConfig = ctx.webServer.register({
    kind: 'exact',
    path: '/plugins/dsh-workbuddy-rotation/config',
    handler: async (req, res) => {
      if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' });
      if (!ensureOrigin(req)) return json(res, 403, { error: 'origin-not-trusted' });

      const chunks = [];
      await new Promise((resolve, reject) => {
        req.on('data', (c) => chunks.push(c));
        req.on('end', resolve);
        req.on('error', reject);
      });

      let incoming;
      try {
        incoming = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        return json(res, 400, { error: 'body must be JSON' });
      }

      const next = { ...DEFAULT_CONFIG, ...readJSON(configPath, {}) };
      if (typeof incoming.enabled === 'boolean') next.enabled = incoming.enabled;
      if (Number.isFinite(incoming.maxRequestsPerAccount) && incoming.maxRequestsPerAccount > 0) {
        next.maxRequestsPerAccount = Math.floor(incoming.maxRequestsPerAccount);
      }
      if (Number.isFinite(incoming.maxMinutesPerAccount) && incoming.maxMinutesPerAccount > 0) {
        next.maxMinutesPerAccount = Math.floor(incoming.maxMinutesPerAccount);
      }
      if (typeof incoming.excludeRateLimited === 'boolean') next.excludeRateLimited = incoming.excludeRateLimited;
      if (typeof incoming.checkinEnabled === 'boolean') next.checkinEnabled = incoming.checkinEnabled;
      if (Number.isFinite(incoming.checkinHour) && incoming.checkinHour >= 0 && incoming.checkinHour <= 23) {
        next.checkinHour = Math.floor(incoming.checkinHour);
      }
      if (Number.isFinite(incoming.checkinMinute) && incoming.checkinMinute >= 0 && incoming.checkinMinute <= 59) {
        next.checkinMinute = Math.floor(incoming.checkinMinute);
      }
      // 养号阈值：允许 0（关闭）。用 >= 0 而不是 > 0，否则界面上就关不掉了。
      if (Number.isFinite(incoming.youngAccountMinCredits) && incoming.youngAccountMinCredits >= 0) {
        next.youngAccountMinCredits = Math.floor(incoming.youngAccountMinCredits);
      }
      // 积分阈值（固定分，主口径）：0 = 关闭。
      if (Number.isFinite(incoming.maxCreditsPerAccount) && incoming.maxCreditsPerAccount >= 0) {
        next.maxCreditsPerAccount = Math.floor(incoming.maxCreditsPerAccount);
      }
      // 旧口径（余额百分比）：仅在固定分为 0 时生效。0 = 关闭，上限 100。
      if (Number.isFinite(incoming.maxCreditPctPerAccount) && incoming.maxCreditPctPerAccount >= 0 && incoming.maxCreditPctPerAccount <= 100) {
        next.maxCreditPctPerAccount = Math.floor(incoming.maxCreditPctPerAccount);
      }
      // 手动锁定（多选，2026-11-07）：pinAccountIds 为有序数组，异常号排前面
      // （先烧机外扣分那批）。null/[]/缺字段都不清空已有锁定 —— 清空走数组
      // 显式传 []，避免前端只改别的设置时把锁定状态静默清掉。
      // 旧单值 pinAccountId 仍接受（转成单元素数组），保持向后兼容。
      if (Object.prototype.hasOwnProperty.call(incoming, 'pinAccountIds')) {
        if (Array.isArray(incoming.pinAccountIds)) {
          next.pinAccountIds = incoming.pinAccountIds
            .filter((x) => typeof x === 'string' && x.trim() !== '')
            .map((x) => x.trim());
        }
      }
      if (Object.prototype.hasOwnProperty.call(incoming, 'pinAccountId')) {
        const pin = incoming.pinAccountId;
        // 旧单值写法：null/'' = 清空整个锁定；字符串 = 重置为单元素队列
        if (typeof pin === 'string' && pin.trim() !== '') {
          next.pinAccountIds = [pin.trim()];
        } else {
          next.pinAccountIds = [];
        }
      }

      // ── 网关 Key 粘性（gateway.cjs 读这几项）─────────────────────
      // 全部允许 0（= 关闭该判据），所以用 >= 0 而不是 > 0，
      // 否则界面上填 0 会被静默忽略、看起来像"保存不生效"。
      const numFields = [
        'affinityMaxRequests',
        'affinityMaxCredits',
        'affinityIdleMinutes',
        'affinityMinBalance',
      ];
      for (const f of numFields) {
        if (Number.isFinite(incoming[f]) && incoming[f] >= 0) next[f] = Math.floor(incoming[f]);
      }

      // 机外消耗忽略名单：只接受字符串数组（accountId）。传空数组 = 清空。
      // 注意不用 Number 校验——accountId 是 24 位十六进制串。
      if (Array.isArray(incoming.creditIgnoreAccountIds)) {
        next.creditIgnoreAccountIds = incoming.creditIgnoreAccountIds
          .filter((x) => typeof x === 'string' && x.trim() !== '')
          .map((x) => x.trim());
      }

      // ── 码道独立池配置（2026-11-26）────────────────────────────
      // 单独一段，与上面的 WorkBuddy 字段互不影响。只更新传进来的键，
      // 没传的保留原值 —— 前端改码道设置时不该动 WorkBuddy 的任何阈值。
      if (incoming.codearts && typeof incoming.codearts === 'object' && !Array.isArray(incoming.codearts)) {
        const ca = { ...(next.codearts || {}) };
        const src = incoming.codearts;
        if (typeof src.enabled === 'boolean') ca.enabled = src.enabled;
        for (const f of ['maxRequestsPerAccount', 'maxMinutesPerAccount', 'maxCreditsPerAccount', 'minRemain']) {
          if (Number.isFinite(src[f]) && src[f] >= 0) ca[f] = Math.floor(src[f]);
        }
        if (typeof src.switchOnUnhealthy === 'boolean') ca.switchOnUnhealthy = src.switchOnUnhealthy;
        next.codearts = ca;
      }

      writeJSONAtomic(configPath, next);
      json(res, 200, { ok: true, config: next });
    },
  });

  ctx.effect(() => () => {
    disposeStatus?.();
    disposeConfig?.();
  });
}
