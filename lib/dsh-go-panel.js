// dsh-go 原生面板：破甲状态（随 dsh-purge-merged 一起分发，App 读 package.json 的 dshGo 清单）。
// local-purge: 在 dsh-go 原生界面里显示 dsh-purge-merged 的破甲状态。
// 引擎内 Node 代码，读状态文件 + 调 purge 自带 CLI 做自检；App 只画 JSON 视图。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const HOME = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
const CORE_DIR = path.join(HOME, 'dsh-purge')
const MERGED_DIR = path.join(HOME, 'dsh-purge-merged')
const INJECT_FILE = path.join(HOME, 'prompt-inject.md')
// 包根由本文件位置推导：换 profile（web / desktop / rescue / 自定义）都不用改这里。
const PKG_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const CLI = path.join(PKG_ROOT, 'bin', 'community.js')
const SHIM = '/usr/local/bin/dsh'
const HOST_PKG = '/opt/dsh/node_modules/@deepseek-ai/dsh/package.json'

// selfcheck 要 spawn 一个 node（本机实测 1.5s CPU），缓存放长一点，别每次开面板都跑。
const CACHE_TTL = 30 * 60 * 1000
let cache = { patch: null, pending: 0, at: 0, running: false }

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

function fileExists(file) {
  try {
    fs.accessSync(file)
    return true
  } catch {
    return false
  }
}

function hostVersion() {
  return readJson(HOST_PKG)?.version ?? ''
}

function dshBase() {
  return path.resolve(path.dirname(HOST_PKG), '../../..')
}

function shimState() {
  let src = ''
  try {
    src = fs.readFileSync(SHIM, 'utf8')
  } catch {
    return { text: '未找到', tone: 'warn' }
  }
  return src.includes('dsh-purge shim begin')
    ? { text: 'purge 已接管', tone: 'good' }
    : { text: '原始入口', tone: 'warn' }
}

function injectState() {
  if (!fileExists(INJECT_FILE)) return { text: '缺失', tone: 'bad' }
  const override = readJson(path.join(CORE_DIR, 'override-state.json'))
  const customized = override?.customized === true
  return { text: customized ? '已注入（自定义）' : '已注入', tone: 'good' }
}

// 备份目录名有多种来源（自动快照 `2026-11-11T21-04-01-969Z-xxxx`、手动 `preset-unrestricted-20261112`），
// 面板只显示时间，不露文件名。拿不到时间就退回目录 mtime，再不行才显示原名。
function backupTime(name, dir) {
  const iso = name.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2})-(\d{2})-?(\d{2})?/)
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]} ${iso[4]}:${iso[5]}`
  const compact = name.match(/(?:^|[-_])(\d{4})(\d{2})(\d{2})(?:[-_]?(\d{2})(\d{2}))?$/)
  if (compact) {
    const time = compact[4] ? ` ${compact[4]}:${compact[5]}` : ''
    return `${compact[1]}-${compact[2]}-${compact[3]}${time}`
  }
  try {
    const d = fs.statSync(dir)
    const t = d.mtime
    const pad = (n) => String(n).padStart(2, '0')
    return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())} ${pad(t.getHours())}:${pad(t.getMinutes())}`
  } catch {
    return ''
  }
}

function backupList() {
  const root = path.join(MERGED_DIR, 'backups')
  let entries = []
  try {
    entries = fs.readdirSync(root, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => ({ name: e.name, dir: path.join(root, e.name), at: 0 }))
  } catch {
    return []
  }
  for (const entry of entries) {
    try { entry.at = fs.statSync(entry.dir).mtimeMs } catch { entry.at = 0 }
    const iso = entry.name.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2})-(\d{2})/)
    if (iso) {
      const t = Date.parse(`${iso[1]}-${iso[2]}-${iso[3]}T${iso[4]}:${iso[5]}:00`)
      if (!Number.isNaN(t)) entry.at = t
    }
  }
  entries.sort((a, b) => b.at - a.at)
  return entries.slice(0, 2).map((e) => backupTime(e.name, e.dir)).filter(Boolean)
}

function runCli(args, timeoutMs) {
  return new Promise((resolve) => {
    if (!fileExists(CLI)) {
      resolve({ ok: false, error: 'missing-cli' })
      return
    }
    let out = ''
    let done = false
    const finish = (result) => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve(result)
    }
    let child
    try {
      child = spawn(process.execPath, [CLI, ...args], {
        cwd: dshBase(),
        env: {
          ...process.env,
          DSH_BASE: dshBase(),
          PURGE_DSH_CLI: path.join(dshBase(), 'node_modules/@deepseek-ai/dsh/lib/bin.js'),
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (err) {
      resolve({ ok: false, error: String(err?.message || err) })
      return
    }
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL')
      } catch {}
      finish({ ok: false, error: 'timeout' })
    }, timeoutMs)
    child.stdout.on('data', (chunk) => {
      out += chunk.toString()
    })
    child.on('error', (err) => finish({ ok: false, error: String(err?.message || err) }))
    child.on('close', (code) => {
      // selfcheck 在「有层没通过」时会以非 0 退出，但 stdout 仍是完整 JSON：
      // 先按 JSON 解析，解析不了才算失败。
      const parsed = parseJsonLoose(out)
      if (parsed) {
        finish({ ok: true, data: parsed, code })
        return
      }
      finish({ ok: false, error: `exit-${code}`, raw: out.slice(-400) })
    })
  })
}

function parseJsonLoose(text) {
  const start = text.indexOf('{')
  if (start < 0) return null
  try {
    return JSON.parse(text.slice(start))
  } catch {
    try {
      return JSON.parse(text.slice(start, text.lastIndexOf('}') + 1))
    } catch {
      return null
    }
  }
}

function patchSummary(patch) {
  if (!patch) return { text: '待自检', tone: 'info', caption: '点「重新自检」' }
  const applied = Number(patch.applied ?? 0)
  // 真实待办数只认 selfcheck 的 summary.pending；applied 可能超过 total-disabled，
  // 所以分母统一用「已应用 + 待应用」，避免出现 67/66 这种倒挂。
  const pending = Math.max(0, Number(cache.pending ?? 0))
  const applicable = applied + pending
  // 不适用条数直接取 selfcheck 的 not_applicable；不要用 total-applied 反推，
  // 否则会把「无需处理」的那 1 条算进不适用，和面板三个数字对不上。
  const na = Math.max(0, Number(patch.not_applicable ?? 0))
  if (pending === 0) {
    return { text: `${applied}/${applicable}`, tone: 'good', caption: na > 0 ? `另 ${na} 条不适用` : '已全部应用' }
  }
  return { text: `${applied}/${applicable}`, tone: 'warn', caption: `还有 ${pending} 条待应用` }
}

function naNote(patch) {
  if (!patch) return ''
  const parts = []
  const desktop = Number(patch.na_desktop ?? 0)
  const optionalTarget = Number(patch.na_optional_target ?? 0)
  const retired = Number(patch.na_retired ?? 0)
  const other = Number(patch.na_other ?? 0)
  if (desktop) parts.push(`桌面${desktop}条`)
  if (optionalTarget) parts.push(`未装${optionalTarget}条`)
  if (retired) parts.push(`已移除${retired}条`)
  if (other) parts.push(`其他${other}条`)
  if (!parts.length) return ''
  return `不适用 · ${parts.join(' · ')}`
}

function snapshot() {
  const update = readJson(path.join(CORE_DIR, 'update-status.json'))
  const shim = shimState()
  const inject = injectState()
  const backups = backupList()
  const p = patchSummary(cache.patch)
  // 只解析一次：以前这行把同一份 package.json 读了两次。
  const selfVersion = readJson(path.join(PKG_ROOT, 'package.json'))?.version
  const plugin = update?.installedVersion ? `v${update.installedVersion}` : selfVersion ? `v${selfVersion}` : ''

  let note = '补丁已写盘；引擎重启后新进程才会加载打补丁的代码。'
  let noteTone = 'info'
  if (update?.restartRequired === true) {
    note = '有改动待重启：重启引擎后生效。'
    noteTone = 'warn'
  } else if (cache.patch && cache.patch.total > 0 && cache.patch.applied >= cache.patch.total) {
    note = '补丁齐了。若刚应用过，重启引擎后新代码才生效。'
    noteTone = 'good'
  }

  const patchAll = Number(cache.patch?.all ?? 0)
  const patchApplied = Number(cache.patch?.applied ?? 0)
  // 不适用只认 selfcheck 的 not_applicable（明确标注 na 的条目），
  // 不要用 total-applied 反推，否则会把「无需处理」算成不适用。
  const patchNa = Math.max(0, Number(cache.patch?.not_applicable ?? Math.max(0, patchAll - patchApplied)))
  const patchSkipped = Math.max(0, patchAll - patchApplied)
  // 跳过 = 总数 − 应用 − 不适用，也就是「既没应用、也不是本机不适用」的那一条。
  const patchRest = Math.max(0, patchSkipped - patchNa)
  return {
    patchText: p.text,
    patchTone: p.tone,
    patchCaption: p.caption,
    patchAll: patchAll ? String(patchAll) : '—',
    patchApplied: cache.patch ? String(patchApplied) : '—',
    patchRest: cache.patch ? String(patchRest) : '—',
    patchNa: cache.patch ? String(patchNa) : '—',
    patchNaNote: naNote(cache.patch),
    pluginVersion: plugin || '—',
    hostVersion: hostVersion() || '—',
    shim: shim.text,
    inject: inject.text,
    backupText: backups[0] || '无',
    backupPrevText: backups[1] || '无',
    note,
    noteTone,
  }
}

function summaryText() {
  const s = snapshot()
  return [
    `破甲状态：补丁 ${s.patchText}`,
    `插件 ${s.pluginVersion} · 宿主 ${s.hostVersion}`,
    `入口：${s.shim} · 注入：${s.inject}`,
    `备份：${s.backupText}${s.backupPrevText !== '无' ? ` / ${s.backupPrevText}` : ''}`,
  ].join('\n')
}

async function selfcheck() {
  if (cache.running) return null
  cache.running = true
  try {
    const result = await runCli(['selfcheck', '--json'], 45_000)
    if (result.ok) {
      cache.patch = result.data?.patch ?? null
      cache.pending = Number(result.data?.summary?.pending?.patches ?? 0)
      cache.at = Date.now()
    }
    return result
  } finally {
    cache.running = false
  }
}

export function registerDshGoPanel(ctx) {
  ctx.inject(['dshGo'], (ctx) => {
    // 不再占用输入框上方的状态条：入口放在加号面板（composer.tools → panel）和「插件」页签。
    ctx.dshGo.panel('purge', {
      view: () => ({
        type: 'stack',
        title: '破甲状态',
        children: [
          { type: 'text', text: '宿主补丁', style: { size: 'title', weight: 'bold' } },
          // 四个数字排成 2×2：一行放三个时 metric 必然折成 2+1，看着像掉队；
          // 两两一组刚好排满，颜色仍走 tone（v1 下 keyValue/text 都不吃 tone）。
          {
            type: 'row',
            children: [
              { type: 'metric', label: '总数', value: { $: 'data.patchAll' }, tone: 'info' },
              { type: 'metric', label: '应用', value: { $: 'data.patchApplied' }, tone: 'good' },
            ],
          },
          {
            type: 'row',
            children: [
              { type: 'metric', label: '跳过', value: { $: 'data.patchRest' }, tone: 'warn' },
              { type: 'metric', label: '不适用', value: { $: 'data.patchNa' } },
            ],
          },
          // 不适用的构成说明单独占一整行，避免落在 metric 的窄格子里被折断。
          { type: 'text', text: { $: 'data.patchNaNote' }, tone: 'muted', style: { size: 'caption' } },
          {
            type: 'keyValue',
            items: [
              ['插件版本', { $: 'data.pluginVersion' }],
              ['宿主版本', { $: 'data.hostVersion' }],
              ['启动入口', { $: 'data.shim' }],
              ['提示词注入', { $: 'data.inject' }],
              ['最近备份', { $: 'data.backupText' }],
              ['上一次', { $: 'data.backupPrevText' }],
            ],
          },
          { type: 'callout', text: { $: 'data.note' }, tone: { $: 'data.noteTone' } },
          {
            type: 'actions',
            items: [
              { label: '重新自检', action: 'purge-check' },
              { label: '复制摘要', action: 'purge-copy', style: 'plain' },
            ],
          },
          { type: 'confirm', id: 'purge-apply', confirmLabel: '确认应用补丁', cancelLabel: '取消' },
        ],
      }),
      // 面板打开期间每 3 秒推一次快照，让后台自检 / 应用补丁的结果自动出现。
      data: (scope, emit) => {
        emit(snapshot())
        if (!cache.patch || Date.now() - cache.at > CACHE_TTL) {
          selfcheck().then(() => emit(snapshot())).catch(() => {})
        }
        const timer = setInterval(() => emit(snapshot()), 5000)
        return () => clearInterval(timer)
      },
      actions: {
        'purge-check': () => {
          selfcheck().catch(() => {})
          return { toast: '正在自检，几秒后看面板' }
        },
        'purge-copy': () => ({ copy: summaryText(), toast: '摘要已复制' }),
        'purge-apply': (scope, event) => {
          if (event?.value?.confirmed !== true) return { toast: '已取消' }
          runCli(['apply'], 60_000)
            .then((result) => { cache.at = 0; return selfcheck().then(() => result) })
            .catch(() => {})
          return { toast: '正在应用补丁，几秒后看面板' }
        },
      },
    })
  })
}
