import type { ProcessInfo } from "./types";

/** Matches part of a process's name or publisher, or the start of its PID. */
export function matchesProcess(p: ProcessInfo, query: string): boolean {
  const q = query.trim().toLowerCase();
  return (
    p.name.toLowerCase().includes(q) ||
    String(p.pid).startsWith(q) ||
    (p.publisher?.toLowerCase().includes(q) ?? false)
  );
}
