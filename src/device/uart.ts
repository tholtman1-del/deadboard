// A UART line, bit-exact: bytes queued as 8N1 frames (start bit, 8 data bits LSB first, stop bit)
// at a baud rate, the line idling high between them. The receiver samples it at ITS OWN baud
// rate, the way a real UART does (start-bit edge, then the middle of each bit), so a terminal set
// to the wrong rate shows the same garbage and framing errors a real one would. Nothing here is an
// estimate: UART timing is fully defined by the frame format and the baud rate.

/** One 8N1 frame on the line: its start-bit time (s), the sender's baud rate, the byte. */
export interface Frame { t: number; baud: number; byte: number }

/** Bits of a frame in line order: start (0), data LSB first, stop (1). */
export function frameBits(byte: number): number[] {
  const bits = [0];
  for (let i = 0; i < 8; i++) bits.push((byte >> i) & 1);
  bits.push(1);
  return bits;
}

/** Common baud rates, slowest first (ISTG-INT[UART]-INFO-001 lists 9600 … 115200 as the ones to try). */
export const BAUD_RATES = [1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600] as const;

/** Bit period in seconds. */
export const bitTime = (baud: number) => 1 / baud;

export class UartLine {
  readonly frames: Frame[] = [];
  /** When the last queued frame ends: new bytes queue after it. */
  end = 0;

  /** Queues bytes back to back from `at` (or after what is already queued). Returns when they end. */
  send(bytes: ArrayLike<number>, baud: number, at: number): number {
    let t = Math.max(at, this.end);
    for (let i = 0; i < bytes.length; i++) {
      this.frames.push({ t, baud, byte: bytes[i] & 0xff });
      t += 10 / baud;
    }
    this.end = t;
    return t;
  }

  sendText(text: string, baud: number, at: number): number {
    return this.send(new TextEncoder().encode(text), baud, at);
  }

  /** Index of the first frame that ends after `t`. */
  private firstAfter(t: number): number {
    let lo = 0, hi = this.frames.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1, f = this.frames[m];
      if (f.t + 10 / f.baud <= t) lo = m + 1; else hi = m;
    }
    return lo;
  }

  /** Line level at time t: 1 = idle / mark, 0 = space. */
  levelAt(t: number): 0 | 1 {
    const i = this.firstAfter(t);
    const f = this.frames[i];
    if (!f || t < f.t) return 1;
    const k = Math.floor((t - f.t) * f.baud);
    return k <= 0 ? 0 : k >= 9 ? 1 : ((f.byte >> (k - 1)) & 1) as 0 | 1;
  }

  /** First falling edge (1 → 0) strictly after t, or null. */
  nextFall(t: number): number | null {
    for (let i = this.firstAfter(t); i < this.frames.length; i++) {
      const f = this.frames[i], bits = frameBits(f.byte);
      // the line is high before every frame (idle, or the previous stop bit)
      for (let k = 0; k < 10; k++) {
        if (bits[k] !== 0 || (k > 0 && bits[k - 1] === 0)) continue;
        const at = f.t + k / f.baud;
        if (at > t) return at;
      }
    }
    return null;
  }

  /** Shortest high or low run in [t0, t1] (s): on a UART line, one bit period. null: no edges. */
  shortestPulse(t0: number, t1: number): number | null {
    const edges: number[] = [];
    let prev = this.levelAt(t0);
    for (let i = this.firstAfter(t0); i < this.frames.length && this.frames[i].t < t1; i++) {
      const f = this.frames[i], bits = frameBits(f.byte);
      for (let k = 0; k < 10; k++) {
        const at = f.t + k / f.baud;
        if (at < t0 || at > t1) { prev = bits[k] as 0 | 1; continue; }
        if (bits[k] !== prev) edges.push(at);
        prev = bits[k] as 0 | 1;
      }
    }
    let best: number | null = null;
    for (let i = 1; i < edges.length; i++) {
      const d = edges[i] - edges[i - 1];
      if (best === null || d < best) best = d;
    }
    return best;
  }

  /** Forgets frames that ended before t (keeps memory bounded on a long session). */
  prune(t: number) {
    const i = this.firstAfter(t);
    if (i > 0) this.frames.splice(0, i);
  }
}

/** A received byte: when its start bit began, the byte, and whether its stop bit was missing. */
export interface RxByte { t: number; byte: number; framingError: boolean }

/**
 * A UART receiver at `baud` reading `line` from `from` to `to`: waits for a falling edge (start
 * bit), checks the start bit in its middle, samples 8 data bits in their middles and the stop bit.
 * Returns the bytes and the time to continue from (an unfinished frame is left for next time).
 */
export function receive(line: UartLine, from: number, to: number, baud: number): { bytes: RxByte[]; next: number } {
  const bytes: RxByte[] = [];
  let t = from;
  for (;;) {
    const f = line.nextFall(t);
    if (f === null) return { bytes, next: Math.max(from, Math.min(to, line.end)) };
    if (f + 9.5 / baud > to) return { bytes, next: f - 1e-12 };
    if (line.levelAt(f + 0.5 / baud) !== 0) { t = f + 0.5 / baud; continue; } // a glitch, not a start bit
    let byte = 0;
    for (let i = 0; i < 8; i++) byte |= line.levelAt(f + (1.5 + i) / baud) << i;
    const framingError = line.levelAt(f + 9.5 / baud) !== 1;
    bytes.push({ t: f, byte, framingError });
    t = f + 9.5 / baud;
  }
}

/** Fraction of [t0, t1] the line spent high (a DMM averages a data line to roughly this × VDD). */
export function highFraction(line: UartLine, t0: number, t1: number): number {
  if (t1 <= t0) return line.levelAt(t0);
  let low = 0;
  for (const f of line.frames) {
    const fe = f.t + 10 / f.baud;
    if (fe <= t0) continue;
    if (f.t >= t1) break;
    const bits = frameBits(f.byte);
    for (let k = 0; k < 9; k++) {
      if (bits[k]) continue;
      const a = Math.max(t0, f.t + k / f.baud), b = Math.min(t1, f.t + (k + 1) / f.baud);
      if (b > a) low += b - a;
    }
  }
  return 1 - low / (t1 - t0);
}
