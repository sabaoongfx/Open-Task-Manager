import { useEffect, useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "./mockData";

/**
 * Real executable icons for the process list, read from the OS by the Tauri backend.
 *
 * Requests are batched into one `get_process_icons` call and each icon is cached for the session
 * (keyed by pid + name, so a reused PID for another program fetches a fresh icon). Outside Tauri
 * — the browser/mock build — nothing is requested, and callers keep their built-in brand icons /
 * letter tile.
 */

const cache = new Map<string, string | null>();
const requested = new Set<string>();
let pending: Array<{ pid: number; name: string; key: string }> = [];
let flushTimer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notify() {
  listeners.forEach((listener) => listener());
}

function enqueue(pid: number, name: string, key: string) {
  if (!isTauri() || requested.has(key)) return;
  requested.add(key);
  pending.push({ pid, name, key });
  if (flushTimer === undefined) flushTimer = setTimeout(flush, 25);
}

async function flush() {
  flushTimer = undefined;
  const batch = pending;
  pending = [];
  if (batch.length === 0) return;

  // One entry per PID; several cache keys can point at the same process.
  const byPid = new Map<number, string>();
  for (const item of batch) {
    if (!byPid.has(item.pid)) byPid.set(item.pid, item.name);
  }
  const processes = [...byPid].map(([pid, name]) => ({ pid, name }));

  let icons: Record<string, string> = {};
  try {
    icons = await invoke<Record<string, string>>("get_process_icons", { processes });
  } catch {
    // No icons (older backend, non-Windows platform, IPC error): fall back to built-in icons.
  }
  for (const item of batch) {
    cache.set(item.key, icons[String(item.pid)] ?? null);
  }
  notify();
}

/** The process's real OS icon (PNG data URL) once loaded, else null. */
export function useProcessIcon(pid: number | undefined, name: string): string | null {
  const key = pid === undefined ? "" : `${pid}:${name}`;
  const icon = useSyncExternalStore(subscribe, () => (key ? cache.get(key) ?? null : null));
  useEffect(() => {
    if (pid !== undefined && key) enqueue(pid, name, key);
  }, [pid, name, key]);
  return icon;
}