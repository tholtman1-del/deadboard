// The serial bench of a board with firmware (Scenario.device): the device running from the
// solved circuit, a USB-UART adapter with three leads (GND, RXD, TXD) clipped to the board, its
// terminal, and what meters and the scope see on the lines the chip drives. Strings shown here
// come from the device's firmware (ours) and are escaped like any other text.
import { t } from '../i18n';
import type { Side, V2 } from '../types';
import { DeviceRun, type DeviceSpec, type Inputs } from '../device/firmware';
import { buildFlash } from '../device/flash';
import { BAUD_RATES, UartLine, highFraction, receive } from '../device/uart';

export type Lead = 'gnd' | 'rxd' | 'txd';
export const LEADS: Lead[] = ['gnd', 'rxd', 'txd'];
export const LEAD_NAME: Record<Lead, string> = { gnd: 'GND', rxd: 'RXD', txd: 'TXD' };
/** Dupont colours: black ground, yellow RXD, orange TXD. */
export const LEAD_RGB: Record<Lead, [number, number, number]> = { gnd: [0.12, 0.12, 0.14], rxd: [0.95, 0.82, 0.18], txd: [0.98, 0.5, 0.12] };

export interface Clip { pos: V2; side: Side; net: number; netName: string; label: string }

/**
 * A 5 V adapter output into a 3.3 V input: current through the input's clamp diode into the
 * supply rail. ESTIMATES: the adapter's output resistance and the diode's forward voltage are
 * typical values, not a datasheet's; a real adapter and chip differ.
 */
export const CLAMP = { rOut: 50, vf: 0.6 };
export function clampCurrent(adapterV: number, vdd: number): number {
  return Math.max(0, (adapterV - (vdd + CLAMP.vf)) / CLAMP.rOut);
}

export type BenchCapture =
  | { kind: 'confirmation'; flag: string }
  | { kind: 'flash'; bytes: Uint8Array; tableOffset: number };

const TERM_MAX = 12000;

export class SerialBench {
  readonly dev: DeviceRun;
  leads: Record<Lead, Clip | null> = { gnd: null, rxd: null, txd: null };
  /** The lead the next click clips. */
  active: Lead = 'gnd';
  baud: number;
  volts: 3.3 | 5;
  /** What the adapter transmits (its TXD). */
  readonly out = new UartLine();
  /** The terminal's text, and how far the adapter's receiver has read. */
  term = '';
  private rxFrom = 0;
  /** The adapter drove a powered or unpowered board's input at 5 V (the lesson's finding), and the worst current. */
  overvolt: { seconds: number; amps: number } | null = null;
  private lastVdd = 0;
  private heldInReset = false;
  private resetBoot = false;
  private capture: BenchCapture | null = null;
  /** Scope capture: the trigger time of the burst on screen. */
  private trig = -1;

  constructor(spec: DeviceSpec, adapter: { volts: 3.3 | 5; baud: number }) {
    this.dev = new DeviceRun(spec);
    this.volts = adapter.volts;
    this.baud = adapter.baud;
  }

  get spec(): DeviceSpec { return this.dev.spec; }

  clip(c: Clip) {
    this.leads[this.active] = c;
    const next = LEADS.find((l) => !this.leads[l]);
    if (next) this.active = next;
  }
  unclip(l: Lead) { this.leads[l] = null; this.active = l; }

  /** Lead on a net by its name. */
  private on(l: Lead, net: string) { return this.leads[l]?.netName === net; }
  get grounded() { return this.on('gnd', this.spec.ground); }
  /** The adapter hears the chip: RXD on its TX and a common ground. */
  get hearing() { return this.grounded && this.on('rxd', this.spec.uart.tx); }
  /** The chip hears the adapter: TXD on its RX and a common ground. */
  get talking() { return this.grounded && this.on('txd', this.spec.uart.rx); }

  get captured() { return this.capture; }

  get canCapture() {
    const spec = this.spec.trainingCapture;
    return !!spec && !this.capture && this.resetBoot && this.dev.console === spec.console
      && this.hearing && this.talking && this.volts <= this.spec.uart.rxMax && this.baud === this.dev.baud;
  }

  /** Releases a built-in exercise artifact once the simulated bench meets its conditions. */
  takeCapture(): BenchCapture | null {
    if (!this.canCapture) return null;
    const spec = this.spec.trainingCapture!;
    this.capture = spec.kind === 'confirmation' ? { kind: spec.kind, flag: spec.flag }
      : { kind: spec.kind, tableOffset: spec.tableOffset, bytes: buildFlash(spec.image) };
    return this.capture;
  }

  /** Power, reset and straps from the solved circuit. */
  power(now: number, inp: Inputs) {
    this.lastVdd = inp.vdd ?? 0;
    const boots = this.dev.boots;
    this.dev.update(now, inp);
    if (!this.spec.trainingCapture) return;
    if (this.dev.boots !== boots) {
      this.resetBoot = this.heldInReset;
      this.heldInReset = false;
    } else if (!this.dev.running) {
      const { vmin, vmax } = this.spec.supply;
      this.heldInReset = this.lastVdd >= vmin && this.lastVdd <= vmax;
    }
  }

  /** Advances the device and the adapter to `now`; true when the terminal changed. */
  tick(now: number, dt: number): boolean {
    this.dev.tick(now, this.talking ? this.out : undefined);
    // a 5 V TXD on the chip's RX: current through the clamp diode (estimate), counted while it lasts
    if (this.volts === 5 && this.leads.txd && this.leads.txd.netName === this.spec.uart.rx) {
      const amps = clampCurrent(5, this.lastVdd);
      if (amps > 0) this.overvolt = { seconds: (this.overvolt?.seconds ?? 0) + dt, amps: Math.max(amps, this.overvolt?.amps ?? 0) };
    }
    if (!this.hearing || !this.dev.running) { this.rxFrom = now; return false; }
    const { bytes, next } = receive(this.dev.tx, this.rxFrom, now, this.baud);
    this.rxFrom = next;
    if (!bytes.length) return false;
    for (const b of bytes) this.put(b.framingError ? -1 : b.byte);
    if (this.term.length > TERM_MAX) this.term = this.term.slice(-TERM_MAX * 0.8);
    return true;
  }

  /** One received byte into the terminal, as a terminal shows it. -1: a framing error. */
  private put(c: number) {
    if (c === 0x0a) this.term += '\n';
    else if (c === 0x0d) { /* CR: the LF that follows starts the line */ }
    else if (c === 0x08) this.term = this.term.slice(0, -1);
    else if (c === 0x09) this.term += '\t';
    else if (c < 0) this.term += '�';
    else if (c >= 0x20 && c < 0x7f) this.term += String.fromCharCode(c);
    else if (c >= 0xa0) this.term += String.fromCharCode(c); // read as Latin-1, as many terminals do
    else this.term += '·';
  }

  /** Sends a line from the terminal (with CR, as Enter does). */
  send(text: string, now: number) {
    this.out.sendText(text + '\r', this.baud, now);
  }
  sendCtrlC(now: number) { this.out.send([0x03], this.baud, now); }

  clear() { this.term = ''; }

  /** The chip drives this net now (its TX while it runs). */
  drives(netName: string): boolean {
    return this.dev.running && netName === this.spec.uart.tx;
  }

  /** What a meter shows on the TX line: its average over `window` (a DMM updates about every 0.3 s) × VDD. */
  meterVolts(now: number, window = 0.3): number {
    return this.lastVdd * highFraction(this.dev.tx, now - window, now);
  }

  /**
   * A triggered scope capture of TX: 30 bits from the latest burst's first falling edge, sampled
   * at `n` points. Levels are VDD and 0 (edges and noise are not modelled); timing is exact.
   */
  scopeTrace(now: number, n: number): { ys: Float64Array; span: number; minPulse: number | null } | null {
    const line = this.dev.tx;
    // re-arm when the screen's burst is old and the line has started a new one
    const last = line.frames.length ? line.frames[line.frames.length - 1] : null;
    if (!last) return null;
    if (this.trig < 0 || (now - this.trig > 0.5 && last.t > this.trig + 0.5)) {
      const f = line.nextFall(Math.max(0, now - 0.6));
      if (f !== null && f <= now) this.trig = f;
    }
    if (this.trig < 0) return null;
    const first = line.frames.find((f) => f.t >= this.trig - 1e-12) ?? last;
    const span = 30 / first.baud, t0 = this.trig - 2 / first.baud;
    const ys = new Float64Array(n);
    for (let i = 0; i < n; i++) ys[i] = line.levelAt(t0 + (span * i) / (n - 1)) * this.lastVdd;
    return { ys, span, minPulse: line.shortestPulse(t0, t0 + span) };
  }

  /** One line on how the adapter is wired, for the card. */
  status(): { text: string; warn: boolean } {
    const s = this.spec;
    if (!this.leads.gnd && !this.leads.rxd && !this.leads.txd) return { text: t('Clip the leads on the board: GND first, then RXD, then TXD.'), warn: false };
    if (this.volts === 5 && this.leads.txd?.netName === s.uart.rx) return { text: t('TXD drives a 3.3 V input at 5 V: about {ma} mA through its clamp diode (estimate). Switch the adapter to 3.3 V.', { ma: Math.round(clampCurrent(5, this.lastVdd) * 1000) }), warn: true };
    if (this.leads.txd && this.leads.txd.netName === s.uart.tx && this.dev.running) return { text: t('TXD is on the chip\'s TX: two outputs fight. TXD goes on the chip\'s RX.'), warn: true };
    if (!this.grounded && (this.leads.rxd || this.leads.txd)) return { text: t('No common ground: the adapter\'s GND must be on the board\'s ground.'), warn: true };
    if (this.leads.rxd && !this.hearing) return { text: t('RXD hears nothing on this pin: it listens to the chip\'s TX.'), warn: false };
    if (!this.dev.running && (this.hearing || this.talking)) return { text: t('The chip is not running (no supply, or held in reset).'), warn: false };
    if (this.hearing && !this.talking) return { text: t('Listening. To type to the device, clip TXD on its RX.'), warn: false };
    if (this.hearing && this.talking) return { text: t('Connected: RXD ← TX, TXD → RX, common ground, {baud} Bd 8N1.', { baud: this.baud }), warn: false };
    return { text: '', warn: false };
  }
}

export const BAUDS = BAUD_RATES.filter((b) => b >= 9600 && b <= 921600);

/** The adapter card: leads, settings, terminal, input. */
export function serialCardHtml(s: SerialBench, esc: (x: string) => string, phone: boolean): string {
  const st = s.status();
  const lead = (l: Lead) => {
    const c = s.leads[l];
    const [r, g, b] = LEAD_RGB[l];
    return `<button class="ser-lead ${s.active === l ? 'on' : ''}" data-ser-lead="${l}" title="${t('Clip this lead next')}"><i style="background:rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})"></i><b>${LEAD_NAME[l]}</b><span>${c ? esc(c.label) : t('free')}</span>${c ? `<span class="ser-x" data-ser-unclip="${l}" title="${t('Remove')}">×</span>` : ''}</button>`;
  };
  const terminal = `<pre class="ser-term" aria-live="off" aria-label="${t('Terminal')}">${esc(s.term) || `<span class="muted">${phone ? t('Terminal: nothing received yet') : t('Terminal: nothing received yet. Bytes the adapter receives appear here.')}</span>`}</pre>`;
  return `
    <div class="psu-card serial-card">
      <div class="psu-head">
        <span>${t('USB-UART adapter')}</span>
        <div class="row">
          <div class="seg" role="group" aria-label="${t('Logic level')}"><button class="${s.volts === 3.3 ? 'on' : ''}" data-ser-volts="3.3">3.3 V</button><button class="${s.volts === 5 ? 'on' : ''}" data-ser-volts="5">5 V</button></div>
          <select class="ser-baud" data-ser-baud aria-label="${t('Baud rate')}">${BAUDS.map((b) => `<option value="${b}" ${b === s.baud ? 'selected' : ''}>${b}</option>`).join('')}</select>
          <button class="btn ghost icon" data-ser-close title="${t('Put the adapter away')}">×</button>
        </div>
      </div>
      <div class="ser-leads">${LEADS.map(lead).join('')}</div>
      ${phone && s.spec.trainingCapture ? `<details class="ser-fold"><summary>${t('Terminal')}</summary>${terminal}</details>` : terminal}
      ${s.spec.trainingCapture ? '' : `<form class="ser-in" data-ser-form>
        <input type="text" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="${t('Send to the device')}" placeholder="${t('Type, Enter sends')}" />
        <button class="btn sm" type="submit">${t('Send')}</button>
        <button class="btn sm ghost" type="button" data-ser-ctrlc title="${t('Send Ctrl+C')}">^C</button>
        <button class="btn sm ghost" type="button" data-ser-clear>${t('Clear')}</button>
      </form>`}
      ${s.spec.trainingCapture ? `<div class="ser-capture">
        <button type="button" class="btn sm" data-ser-capture ${s.canCapture ? '' : 'disabled'} ${s.captured ? 'hidden' : ''}>${s.spec.trainingCapture.kind === 'confirmation' ? t('Verify download mode') : t('Capture training flash')}</button>
        ${s.captured ? '' : `<span class="muted">${t('Requires download mode and all three leads at 3.3 V.')}</span>`}
        ${s.captured?.kind === 'flash' ? `<button type="button" class="btn sm" data-ser-image>${t('Open flash image')}</button>` : ''}
        ${s.captured?.kind === 'confirmation' ? `<output class="mono">${esc(s.captured.flag)}</output>` : ''}
      </div>` : ''}
      ${st.text ? `<div class="psu-state ${st.warn ? 'warn' : 'muted'}">${esc(st.text)}</div>` : ''}
    </div>`;
}
