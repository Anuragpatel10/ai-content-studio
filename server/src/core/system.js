import os from 'node:os';
import fs from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ROOT } from './lib.js';

const run = promisify(execFile);
const GB = 1024 ** 3;
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

let state = { gpu: null, cpu: { pct: 0, cores: os.cpus().length }, memory: null, disk: null, onBattery: false };
const heat = [];
let lastCpu;
let lastHeat = 0;

function cpuPct() {
  const t = os.cpus().reduce((a, c) => {
    const total = Object.values(c.times).reduce((x, y) => x + y, 0);
    return { idle: a.idle + c.times.idle, total: a.total + total };
  }, { idle: 0, total: 0 });
  const d = lastCpu && { idle: t.idle - lastCpu.idle, total: t.total - lastCpu.total };
  lastCpu = t;
  return d?.total ? Math.round(100 * (1 - d.idle / d.total)) : 0;
}

async function gpuInfo() {
  const args = ['--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu', '--format=csv,noheader,nounits'];
  for (const bin of ['nvidia-smi', '/usr/lib/wsl/lib/nvidia-smi']) {
    try {
      const { stdout } = await run(bin, args, { timeout: 4000 });
      const [name, util, used, total, temp] = stdout.trim().split('\n')[0].split(',').map((s) => s.trim());
      if (!Number.isFinite(Number(total))) continue;
      return { name, pct: Number(util) || 0, usedGb: used / 1024, totalGb: total / 1024, memPct: pct(+used, +total), temp: Number(temp) || null };
    } catch { /* try the next path */ }
  }
  return null;
}

async function onBattery() {
  const dir = '/sys/class/power_supply';
  try {
    for (const name of await fs.readdir(dir)) {
      const type = (await fs.readFile(`${dir}/${name}/type`, 'utf8')).trim();
      if (type === 'Mains') return (await fs.readFile(`${dir}/${name}/online`, 'utf8')).trim() === '0';
    }
  } catch { /* desktop or unsupported OS */ }
  return false;
}

// Under WSL the Linux disk is a file on the Windows drive, and claims far more room than that drive has.
const WINDOWS = /microsoft/i.test(os.release()) ? '/mnt/c' : null;
/** The disk that fills up first: size and free bytes, and its name when it is not the studio's own disk. */
export function tightest(own, windows) {
  const of = (d, drive) => ({ total: d.blocks * d.bsize, free: d.bavail * d.bsize, drive });
  const a = of(own, null);
  const b = windows?.blocks ? of(windows, 'C:') : null;
  return b && b.free < a.free ? b : a;
}

export async function sample() {
  const [gpu, own, windows, battery] = await Promise.all([gpuInfo(), fs.statfs(ROOT), WINDOWS && fs.statfs(WINDOWS).catch(() => null), onBattery()]);
  const { total, free, drive } = tightest(own, windows);
  const mem = { total: os.totalmem(), used: os.totalmem() - os.freemem() };
  state = {
    gpu,
    cpu: { pct: cpuPct(), cores: os.cpus().length },
    memory: { pct: pct(mem.used, mem.total), usedGb: mem.used / GB, totalGb: mem.total / GB },
    disk: { pct: pct(total - free, total), usedGb: (total - free) / GB, freeGb: free / GB, totalGb: total / GB, drive },
    onBattery: battery,
    at: new Date(),
  };
  if (gpu?.temp && Date.now() - lastHeat >= 75_000) {
    heat.push(gpu.temp);
    if (heat.length > 12) heat.shift();
    lastHeat = Date.now();
  }
}

export const metrics = () => ({ ...state, heat: [...heat] });

/** True when no backup was made since the last time one should have run. A missed one is made when the studio is next open. */
export function backupDue({ time, last }, now = new Date()) {
  if (!time) return false;
  const at = new Date(now);
  at.setHours(Number(time.slice(0, 2)), Number(time.slice(3)), 0, 0);
  if (at > now) at.setDate(at.getDate() - 1);
  return !last || new Date(last) < at;
}

/** Reason renders must hold right now, or null when it is safe to continue. */
export function holdReason(p, m = state) {
  if (m.gpu?.temp && m.gpu.temp >= p.gpuLimit) return `GPU is ${m.gpu.temp}°C, over the ${p.gpuLimit}°C limit`;
  if (m.disk && m.disk.freeGb < p.minDiskGb) return `Less than ${p.minDiskGb} GB of disk space is free`;
  if (p.pauseOnBattery && m.onBattery) return 'Running on battery power';
  return null;
}
