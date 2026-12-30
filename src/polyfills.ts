
import {Buffer} from 'buffer';
import process from 'process';

// Ensure Node globals exist before GramJS or its dependencies evaluate.
const g = globalThis as Record<string, unknown>;

if (!g.global) {
  g.global = globalThis;
}

if (!g.Buffer) {
  g.Buffer = Buffer;
}

if (typeof window !== 'undefined') {
  const w = window as unknown as Record<string, unknown>;
  if (!w.global) w.global = window;
  if (!w.Buffer) w.Buffer = Buffer;
}

if (!g.process) {
  g.process = process;
} else {
  const proc = g.process as Record<string, unknown>;
  if (!proc.env) proc.env = {};
  if (typeof proc.nextTick !== 'function') {
    proc.nextTick = (cb: (...args: unknown[]) => void, ...args: unknown[]) => {
      Promise.resolve().then(() => cb(...args));
    };
  }
}

if (typeof (g.process as {version?: string}).version !== 'string') {
  (g.process as {version: string}).version = 'v18.0.0';
}

export {};
