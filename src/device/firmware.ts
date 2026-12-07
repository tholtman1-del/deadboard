// What a board's firmware does, seen from its pins: a boot script (prints at a baud rate, waits,
// branches on a strapping pin, an autoboot window a key press interrupts) and serial consoles
// (login, echo, commands). It is data (`DeviceSpec`, set by a scenario), run by `DeviceRun` from the
// solved circuit: the chip runs only while its supply is inside its window and its enable pin is
// high, and the strapping pins are read at reset from their solved voltages (a floating pin reads
// its internal pull). The firmware itself is ours (training firmware); log formats follow the
// public vendor documentation each scenario cites.
import type { FlashSpec } from './flash';
import { UartLine, receive } from './uart';

export type Step =
  /** Lines to print, each ended with CR LF. */
  | { print: string[] }
  /** Pause (ms). */
  | { wait: number }
  /** Change the UART's baud rate from here on (a ROM and an application often use different rates). */
  | { baud: number }
  /** Branch on a strapping pin as latched at reset. */
  | { strap: string; is: 0 | 1; then: Step[]; else?: Step[] }
  /** A U-Boot style autoboot window: a countdown; any key received stops it and runs `then`. */
  | { autoboot: { seconds: number; text: string; then: Step[] } }
  /** Enter a console (ends the script; the console's commands may run more steps). */
  | { shell: string };

export interface Command {
  name: string;
  /** Reply lines; `{args}` is replaced by the arguments as typed. */
  out?: string[];
  /** Replies by argument (`cat /etc/passwd`); an argument not listed gets `out`. */
  byArg?: Record<string, string[]>;
  /** One line for `help`; a command with no help is not listed (a hidden command). */
  help?: string;
  /** Steps run after the reply (boot on, reboot…). */
  run?: Step[];
  /**
   * The firmware hands the arguments to a system shell ("sh -c 'ping {args}'"): whatever follows a
   * `;`, `|`, `&&`, `||`, a backtick or `$(` runs as a command of the shell named here
   * (ISTG-INT[UART]-INPV-001). Only the part before it is this command's own argument.
   */
  system?: string;
}

export interface Shell {
  /** Prompt printed before each command line. */
  prompt: string;
  /** Printed once when the console starts. */
  banner?: string[];
  /** A login in front of the console (user name echoed, password not). */
  login?: { user: string; password: string; prompt?: string };
  commands: Command[];
  /** Reply to an unknown command; `{cmd}` is the word typed. */
  unknown: string;
}

export interface StrapSpec {
  /** Name the script branches on (e.g. "IO9"). */
  name: string;
  net: string;
  /** Level the chip's internal pull gives a floating pin. */
  pull: 0 | 1;
  /** Input thresholds as fractions of VDD (datasheet VIL / VIH). Between them the level is undefined: the pull is assumed (and noted). */
  vil: number;
  vih: number;
}

export type TrainingCapture = { console: string } & (
  | { kind: 'confirmation'; flag: string }
  | { kind: 'flash'; image: FlashSpec; tableOffset: number }
);

export interface DeviceSpec {
  /** Reference of the chip that runs the firmware. */
  mcu: string;
  /** Supply net and the window the chip runs in (V). */
  supply: { net: string; vmin: number; vmax: number };
  /** Enable / reset pin: the chip runs while it is above `vih` × VDD. */
  enable?: { net: string; vih: number };
  ground: string;
  straps?: StrapSpec[];
  uart: {
    tx: string; rx: string;
    /** Baud rate at reset. */
    baud: number;
    /** Highest voltage the RX pin may see (datasheet absolute maximum, VDD + 0.3 V class). */
    rxMax: number;
  };
  boot: Step[];
  shells: Record<string, Shell>;
  trainingCapture?: TrainingCapture;
  /** Where the log formats and pin facts come from (shown in the lesson). */
  source?: string;
}

export interface Inputs {
  /** Supply voltage (V), undefined: unpowered / not solved. */
  vdd: number | undefined;
  /** Enable pin voltage (V); undefined: floating. */
  en?: number | undefined;
  /** Strapping pin voltages by net name; undefined: floating. */
  straps?: Record<string, number | undefined>;
}

type Action = { at: number; run: () => void };

const CR_LF = '\r\n';

export class DeviceRun {
  /** The chip's TX line (what a probe or an adapter on the TX net sees). */
  readonly tx = new UartLine();
  running = false;
  bootAt = 0;
  baud: number;
  /** Strap levels latched at the last reset, and which were read from an undefined voltage. */
  latched: Record<string, 0 | 1> = {};
  undefinedStraps: string[] = [];
  /** Boots since the page loaded (lessons count them). */
  boots = 0;
  /** Lines entered on any console (lessons and the debrief read them). */
  readonly history: { shell: string; line: string; t: number }[] = [];
  /** Commands that ran, by shell (`shell:name`). */
  readonly ran = new Set<string>();
  /** The autoboot window was stopped by a key. */
  interrupted = false;

  private actions: Action[] = [];
  private autoboot: { deadline: number; then: Step[]; rest: Step[] } | null = null;
  private shell: { name: string; phase: 'user' | 'pass' | 'cmd'; buf: string; user: string } | null = null;
  private rxFrom = 0;

  constructor(readonly spec: DeviceSpec) { this.baud = spec.uart.baud; }

  /** Updates the power / reset / strap state from the solved circuit at time `now` (s). */
  update(now: number, inp: Inputs) {
    const vdd = inp.vdd ?? 0;
    const sup = this.spec.supply;
    const en = this.spec.enable;
    const ok = vdd >= sup.vmin && vdd <= sup.vmax && (!en || (inp.en ?? 0) >= en.vih * vdd);
    if (!ok) { if (this.running) this.stop(now); return; }
    if (this.running) return;
    this.running = true;
    this.bootAt = now;
    this.boots++;
    this.baud = this.spec.uart.baud;
    this.latched = {};
    this.undefinedStraps = [];
    for (const s of this.spec.straps ?? []) {
      const v = inp.straps?.[s.net];
      if (v === undefined) { this.latched[s.name] = s.pull; continue; }
      if (v >= s.vih * vdd) this.latched[s.name] = 1;
      else if (v <= s.vil * vdd) this.latched[s.name] = 0;
      else { this.latched[s.name] = s.pull; this.undefinedStraps.push(s.name); }
    }
    this.rxFrom = now;
    this.exec(this.spec.boot, now);
  }

  private stop(now: number) {
    this.running = false;
    this.actions = [];
    this.autoboot = null;
    this.shell = null;
    // bytes queued past this moment are never sent
    const keep = this.tx.frames.filter((f) => f.t < now);
    this.tx.frames.length = 0;
    this.tx.frames.push(...keep);
    this.tx.end = Math.min(this.tx.end, now);
  }

  private at(t: number, run: () => void) {
    this.actions.push({ at: t, run });
    this.actions.sort((a, b) => a.at - b.at);
  }

  /** Time the text takes on the wire at the current rate. */
  private dur(text: string) { return (new TextEncoder().encode(text).length * 10) / this.baud; }

  private send(text: string, t: number) { this.tx.sendText(text, this.baud, t); }

  /** Runs script steps from time `t`, scheduling what they print. */
  private exec(steps: Step[], t: number) {
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i];
      if ('print' in s) {
        const text = s.print.map((l) => l + CR_LF).join('');
        const d = this.dur(text);
        this.at(t, () => this.send(text, t));
        t += d;
      } else if ('wait' in s) {
        t += s.wait / 1000;
      } else if ('baud' in s) {
        const b = s.baud;
        this.at(t, () => { this.baud = b; });
        // what follows is timed at the new rate
        const rest = steps.slice(i + 1);
        this.at(t, () => this.exec(rest, t));
        return;
      } else if ('strap' in s) {
        const hit = this.latched[s.strap] === s.is;
        this.exec([...(hit ? s.then : s.else ?? []), ...steps.slice(i + 1)], t);
        return;
      } else if ('autoboot' in s) {
        const a = s.autoboot, rest = steps.slice(i + 1);
        const start = t;
        // seconds ≤ 0: no countdown, it waits for a key as long as it takes
        const deadline = a.seconds > 0 ? start + a.seconds : Infinity;
        this.at(start, () => {
          this.autoboot = { deadline, then: a.then, rest };
          this.send(a.text.replace('{n}', String(a.seconds)), start);
        });
        if (a.seconds <= 0) return;
        for (let n = a.seconds - 1; n >= 0; n--) {
          const when = start + (a.seconds - n), prev = String(n + 1);
          this.at(when, () => { if (this.autoboot) this.send('\b'.repeat(prev.length) + String(n), when); });
        }
        this.at(deadline, () => {
          if (!this.autoboot) return;
          this.autoboot = null;
          this.send(CR_LF, deadline);
          this.exec(rest, deadline + this.dur(CR_LF));
        });
        return;
      } else if ('shell' in s) {
        const name = s.shell;
        this.at(t, () => this.enterShell(name, t));
        return;
      }
    }
  }

  private enterShell(name: string, t: number) {
    const sh = this.spec.shells[name];
    if (!sh) return;
    this.shell = { name, phase: sh.login ? 'user' : 'cmd', buf: '', user: '' };
    const banner = sh.banner?.length ? sh.banner.map((l) => l + CR_LF).join('') : '';
    this.send(banner + (sh.login ? sh.login.prompt ?? 'login: ' : sh.prompt), t);
  }

  /** Advances time: runs what is due and reads the RX line (`rx`: the line on the RX net, if anything drives it). */
  tick(now: number, rx?: UartLine) {
    while (this.actions.length && this.actions[0].at <= now) this.actions.shift()!.run();
    if (!this.running) { this.rxFrom = now; return; }
    if (!rx) { this.rxFrom = now; return; }
    const { bytes, next } = receive(rx, this.rxFrom, now, this.baud);
    this.rxFrom = next;
    for (const b of bytes) this.onByte(b.byte, Math.max(now, this.tx.end));
  }

  private onByte(c: number, t: number) {
    if (this.autoboot) {
      const then = this.autoboot.then;
      this.autoboot = null;
      this.interrupted = true;
      this.send(CR_LF, t);
      this.exec(then, t + this.dur(CR_LF));
      return;
    }
    const st = this.shell;
    if (!st) return;
    const sh = this.spec.shells[st.name];
    if (c === 0x03) { st.buf = ''; this.send('^C' + CR_LF + this.promptOf(sh, st.phase), t); return; }
    if (c === 0x7f || c === 0x08) {
      if (st.buf) { st.buf = st.buf.slice(0, -1); if (st.phase !== 'pass') this.send('\b \b', t); }
      return;
    }
    if (c === 0x0d || c === 0x0a) {
      const line = st.buf;
      st.buf = '';
      this.send(CR_LF, t);
      this.onLine(sh, st, line, t + this.dur(CR_LF));
      return;
    }
    if (c < 0x20 || c > 0x7e) return; // other control bytes and noise are dropped
    st.buf += String.fromCharCode(c);
    if (st.phase !== 'pass') this.send(String.fromCharCode(c), t);
  }

  private promptOf(sh: Shell, phase: 'user' | 'pass' | 'cmd') {
    return phase === 'user' ? sh.login?.prompt ?? 'login: ' : phase === 'pass' ? 'Password: ' : sh.prompt;
  }

  private onLine(sh: Shell, st: NonNullable<DeviceRun['shell']>, line: string, t: number) {
    if (st.phase === 'user') {
      st.user = line.trim();
      st.phase = 'pass';
      this.send('Password: ', t);
      return;
    }
    if (st.phase === 'pass') {
      const ok = sh.login && st.user === sh.login.user && line === sh.login.password;
      this.history.push({ shell: st.name, line: `login ${st.user}`, t });
      if (!ok) { st.phase = 'user'; this.send(CR_LF + 'Login incorrect' + CR_LF + this.promptOf(sh, 'user'), t); return; }
      st.phase = 'cmd';
      this.send(sh.prompt, t);
      return;
    }
    const text = line.trim();
    if (text) this.history.push({ shell: st.name, line: text, t });
    const out = text ? this.run(sh, st.name, text) : { lines: [] as string[] };
    const reply = out.lines.map((l) => l + CR_LF).join('');
    this.send(reply, t);
    const after = t + this.dur(reply);
    if (out.run) { this.shell = null; this.exec(out.run, after); return; }
    if (this.shell === st) this.send(sh.prompt, after);
  }

  /** One command line on a console: its reply, and steps to run after it. */
  private run(sh: Shell, shellName: string, text: string): { lines: string[]; run?: Step[] } {
    const name = text.split(/\s+/)[0];
    const args = text.slice(name.length).trim();
    const cmd = sh.commands.find((c) => c.name === name);
    if (!cmd) {
      if (name === 'help' || name === '?') return { lines: sh.commands.filter((c) => c.help).map((c) => `${c.name.padEnd(10)} ${c.help}`) };
      return { lines: [sh.unknown.replace('{cmd}', name)] };
    }
    this.ran.add(`${shellName}:${cmd.name}`);
    if (cmd.system) {
      // sh -c "<name> <args>": the first separator ends this command's argument
      const parts = args.split(/;|\|\||&&|\||`|\$\(/);
      const own = parts[0].trim();
      const lines = (cmd.byArg?.[own] ?? cmd.out ?? []).map((l) => l.replaceAll('{args}', own));
      const inner = this.spec.shells[cmd.system];
      for (const p of parts.slice(1)) {
        const c = p.replace(/[)`]+\s*$/, '').trim();
        if (!c || !inner) continue;
        lines.push(...this.run(inner, cmd.system, c).lines);
      }
      return { lines, run: cmd.run };
    }
    const reply = cmd.byArg?.[args] ?? cmd.out ?? [];
    return { lines: reply.map((l) => l.replaceAll('{args}', args)), run: cmd.run };
  }

  /** Which console is open (null: none, booting, or in the autoboot window). */
  get console(): string | null { return this.shell?.name ?? null; }
  get inAutoboot(): boolean { return this.autoboot !== null; }
}
