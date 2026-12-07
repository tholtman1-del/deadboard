// Hardware hacking course: UART and firmware lessons on the smart plug concept board.
// The OWASP IoT Security Testing Guide mapping is in src/lessons/istg.ts.
// The board is 1:1 in its parts: a 5 V input,
// an XC6206P332 LDO (C5446) and an ESP32-C3-MINI-1 module (its KiCad footprint as in the
// esp-rs Rust board, CERN-OHL-P-2.0), EN with the RC Espressif's hardware guidelines ask for, a
// BOOT button on the IO9 strapping pin, and a 4-pin UART header. The firmware is ours (training
// firmware): the ROM lines follow what ESP32-C3 chips print (format after Espressif's esptool
// documentation); the rest is an invented smart plug's software.
import type { Board, Component, Pad, Scenario, ScenarioMeta, V2 } from '../types';
import type { DeviceSpec, Shell, Step, TrainingCapture } from '../device/firmware';
import type { FlashSpec, Partition } from '../device/flash';
import { lockFlag } from '../crypto';
import { Builder } from './builder';

// ---- parts ----

const smd = (name: string, at: V2, size: V2): Pad => ({ name, at, size, shape: 'rect', layers: 'F' });
const nets = (c: Component, m: Record<string, string>) => { for (const p of c.pads) if (m[p.name]) p.net = m[p.name]; };

/** ESP32-C3-MINI-1: pin numbers and land pattern of Espressif's footprint (pads 1–35 round the edge, 36 = the GND pads). */
function miniModule(k: Builder, ref: string, at: V2): Component {
  const pads: Pad[] = [];
  for (let i = 1; i <= 11; i++) pads.push(smd(String(i), [-5.9, 4 - 0.8 * (i - 1)], [0.8, 0.4]));
  for (let i = 12; i <= 24; i++) pads.push(smd(String(i), [-4.8 + 0.8 * (i - 12), -4.9], [0.4, 0.8]));
  for (let i = 25; i <= 35; i++) pads.push(smd(String(i), [5.9, -4 + 0.8 * (i - 25)], [0.8, 0.4]));
  for (let x = -4.8; x <= 4.81; x += 0.8) pads.push(smd('36', [+x.toFixed(2), 4.9], [0.4, 0.8]));
  for (const [x, y] of [[-5.95, -4.95], [5.95, -4.95], [-5.95, 4.95], [5.95, 4.95]]) pads.push(smd('36', [x, y], [0.7, 0.7]));
  for (const x of [-1.975, 0, 1.975]) for (const y of [-1.975, 0, 1.975]) pads.push(smd('36', [x, y], [1.45, 1.45]));
  const c = k.part({ ref, kind: 'ic', value: 0, label: 'ESP32-C3-MINI-1', lcsc: 'C2838502', footprint: 'Espressif:ESP32-C3-MINI-1', at, rot: 0, pads, pins: {}, body: { shape: 'chip', w: 13.2, h: 16.5, z: 2.5, off: [0, 2.65] } });
  nets(c, { '1': 'GND', '2': 'GND', '3': '3V3', '8': 'EN', '11': 'GND', '14': 'GND', '23': 'IO9', '30': 'RXD0', '31': 'TXD0', '36': 'GND' });
  return c;
}

const cap = (k: Builder, ref: string, farads: number, at: V2, label: string) =>
  k.part({ ref, kind: 'capacitor', value: farads, label, footprint: 'Capacitor_SMD:C_0402_1005Metric', at, rot: 0, pads: [smd('1', [-0.48, 0], [0.56, 0.62]), smd('2', [0.48, 0], [0.56, 0.62])], pins: { '1': '1', '2': '2' }, body: { shape: 'box', w: 1, h: 0.5, z: 0.3 } });
const res = (k: Builder, ref: string, ohms: number, at: V2) =>
  k.part({ ref, kind: 'resistor', value: ohms, label: ohms >= 1000 ? `${ohms / 1000}k` : `${ohms}R`, footprint: 'Resistor_SMD:R_0402_1005Metric', at, rot: 0, pads: [smd('1', [-0.51, 0], [0.54, 0.64]), smd('2', [0.51, 0], [0.54, 0.64])], pins: { '1': '1', '2': '2' }, body: { shape: 'box', w: 1.05, h: 0.54, z: 0.32 } });
/** A 4 × 4.2 mm SMD push button (PTS810 land pattern): pads 1 and 2 shorted while pressed. */
const button = (k: Builder, ref: string, at: V2, label: string) =>
  k.part({ ref, kind: 'switch', value: 0, label, footprint: 'Button_Switch_SMD:SW_SPST_PTS810', at, rot: 0, closed: false,
    pads: [smd('1', [-2.075, 1.075], [1.05, 0.65]), smd('1', [2.075, 1.075], [1.05, 0.65]), smd('2', [-2.075, -1.075], [1.05, 0.65]), smd('2', [2.075, -1.075], [1.05, 0.65])],
    pins: { '1': '1', '2': '2' }, body: { shape: 'chip', w: 4.2, h: 3.2, z: 1.1 } });

/** UART header order: which signal sits on pins 1–4. */
export type Pinout = ['TX' | 'RX' | 'GND' | 'VCC', 'TX' | 'RX' | 'GND' | 'VCC', 'TX' | 'RX' | 'GND' | 'VCC', 'TX' | 'RX' | 'GND' | 'VCC'];

/**
 * The smart plug's controller board. `order`: the header's pin order (pins 1–4, top to bottom);
 * `labels`: print the signal names beside the header.
 */
function plugBoard(title: string, order: Pinout, labels: boolean): Builder {
  const k = new Builder(70, 44);
  const v = (at: V2, net: string) => k.via(at, net);
  // 5 V in
  const j1 = k.header('J1', 5, [4, 23], 0, '5V DC');
  nets(j1, { '1': '5V', '2': 'GND' });
  k.track('F', [k.pad(j1, '1'), [8, 21.73], [8, 9], [18, 9], [18, 10.9]], 0.5, '5V');
  const c1 = cap(k, 'C1', 1e-6, [12.48, 6], '1uF 10V');
  nets(c1, { '1': '5V', '2': 'GND' });
  k.track('F', [[12, 9], [12, 6]], 0.4, '5V');
  k.track('F', [[12.96, 6], [14.5, 6]], 0.3, 'GND'); v([14.5, 6], 'GND');
  // LDO: XC6206P332 in SOT-23 (1 VSS, 2 VOUT, 3 VIN)
  const u2 = k.part({ ref: 'U2', kind: 'ic', value: 0, label: 'XC6206P332MR', lcsc: 'C5446', footprint: 'Package_TO_SOT_SMD:SOT-23', at: [18, 12], rot: 0,
    pads: [smd('1', [-0.95, 1.1], [0.6, 0.7]), smd('2', [0.95, 1.1], [0.6, 0.7]), smd('3', [0, -1.1], [0.6, 0.7])], pins: {}, body: { shape: 'chip', w: 2.9, h: 1.3, z: 1.1 } });
  nets(u2, { '1': 'GND', '2': '3V3', '3': '5V' });
  k.track('F', [[17.05, 13.1], [17.05, 15]], 0.3, 'GND'); v([17.05, 15], 'GND');
  k.track('F', [[18.95, 13.1], [22, 13.1], [30, 13.1], [30, 36]], 0.4, '3V3');
  const c2 = cap(k, 'C2', 1e-6, [22.48, 16], '1uF 10V');
  nets(c2, { '1': '3V3', '2': 'GND' });
  k.track('F', [[22, 13.1], [22, 16]], 0.3, '3V3');
  k.track('F', [[22.96, 16], [24.5, 16]], 0.3, 'GND'); v([24.5, 16], 'GND');
  // the module
  miniModule(k, 'U1', [45, 24]);
  k.track('F', [[30, 26.4], [39.1, 26.4]], 0.4, '3V3');
  k.track('F', [[39.1, 28], [36.5, 28]], 0.3, 'GND'); v([36.5, 28], 'GND');
  // EN: 10 k up, 1 µF down (the RC delay Espressif asks for), RESET to ground
  const r1 = res(k, 'R1', 10e3, [33, 20]);
  nets(r1, { '1': '3V3', '2': 'EN' });
  k.track('F', [[30, 20], [32.49, 20]], 0.3, '3V3');
  k.track('F', [[33.51, 20], [35, 20], [35, 22.4], [39.1, 22.4]], 0.3, 'EN');
  const c3 = cap(k, 'C3', 1e-6, [35.48, 17], '1uF 10V');
  nets(c3, { '1': 'EN', '2': 'GND' });
  k.track('F', [[35, 20], [35, 17], [35, 12], [33.925, 12], [33.925, 10.075]], 0.3, 'EN');
  k.track('F', [[35.96, 17], [37.5, 17]], 0.3, 'GND'); v([37.5, 17], 'GND');
  const sw1 = button(k, 'SW1', [36, 9], 'RESET');
  nets(sw1, { '1': 'EN', '2': 'GND' });
  k.track('F', [[33.925, 7.925], [33.925, 5.5]], 0.3, 'GND'); v([33.925, 5.5], 'GND');
  // BOOT: IO9 has an internal pull-up; the button pulls it low
  const sw2 = button(k, 'SW2', [49, 9], 'BOOT');
  nets(sw2, { '1': 'IO9', '2': 'GND' });
  k.track('F', [[49, 19.1], [49, 14], [51.075, 14], [51.075, 10.075]], 0.3, 'IO9');
  k.track('F', [[51.075, 7.925], [51.075, 5.5]], 0.3, 'GND'); v([51.075, 5.5], 'GND');
  // power LED
  const d1 = k.led('D1', 'green', [22, 30], 0);
  nets(d1, { '1': 'GND', '2': 'LED_A' });
  const r4 = res(k, 'R4', 1e3, [27, 30]);
  nets(r4, { '1': 'LED_A', '2': '3V3' });
  k.track('F', [k.pad(d1, '2'), [26.49, 30]], 0.3, 'LED_A');
  k.track('F', [[27.51, 30], [30, 30]], 0.3, '3V3');
  // UART header J2 (pins 1–4 top to bottom at x 64), RX pull-up R3
  const pinY = [18, 20.54, 23.08, 25.62];
  const j2 = k.part({ ref: 'J2', kind: 'connector', value: 0, label: labels ? 'UART' : '', footprint: 'Connector_PinHeader_2.54mm:PinHeader_1x04_P2.54mm_Vertical', at: [64, 21.81], rot: 0,
    pads: pinY.map((y, i) => ({ name: String(i + 1), at: [0, +(y - 21.81).toFixed(2)] as V2, size: [1.7, 1.7] as V2, shape: i === 0 ? 'rect' as const : 'circle' as const, layers: 'FB' as const, drill: 1.0 })),
    pins: {}, body: { shape: 'header', w: 2.54, h: 10.16, z: 8.5 } });
  const netOf = { TX: 'TXD0', RX: 'RXD0', GND: 'GND', VCC: '3V3' } as const;
  nets(j2, Object.fromEntries(order.map((s, i) => [String(i + 1), netOf[s]])));
  const yOf = (s: Pinout[number]) => pinY[order.indexOf(s)];
  // RX on the top layer, TX through a via on the bottom, 3V3 along the bottom edge
  k.track('F', [[50.9, 24], [58, 24], [58, yOf('RX')], [64, yOf('RX')]], 0.25, 'RXD0');
  k.track('F', [[50.9, 24.8], [53, 24.8], [53, 26]], 0.25, 'TXD0'); v([53, 26], 'TXD0');
  k.track('B', [[53, 26], [53, 16], [60, 16], [60, yOf('TX')], [64, yOf('TX')]], 0.25, 'TXD0');
  v([30, 36], '3V3');
  k.track('B', [[30, 36], [66.5, 36], [66.5, yOf('VCC')], [64, yOf('VCC')]], 0.4, '3V3');
  const r3 = res(k, 'R3', 10e3, [60.5, 30.5]);
  nets(r3, { '1': '3V3', '2': 'RXD0' });
  k.track('F', [[59.99, 30.5], [59.99, 33]], 0.25, '3V3'); v([59.99, 33], '3V3');
  k.track('B', [[59.99, 33], [59.99, 36]], 0.25, '3V3');
  k.track('F', [[61.01, 30.5], [61.01, 28], [62, 28], [62, yOf('RX')]], 0.25, 'RXD0');
  // ground: the bottom layer is a pour
  k.b.zones.push({ id: 'z' + (k.b.nextId++).toString(36), layer: 'B', net: 'GND', poly: [[1, 1], [69, 1], [69, 43], [1, 43]] });
  if (labels) order.forEach((s, i) => k.text([67.2, pinY[i] - 0.5], s, 1));
  k.text([10, 2.6], title, 1.3);
  k.text([45, 33.5], 'ESP32-C3', 1);
  return k;
}

// ---- firmware ----

/**
 * ESP32-C3 ROM output after a power-on reset into normal flash boot (115 200 Bd), as printed in
 * Espressif's "ESP32-C3 Wireless Adventure" book, 4.4.4 "Serial Port Log Analysis of the Blink
 * Program" (the load lines depend on the bootloader build).
 */
const ROM: string[] = [
  'ESP-ROM:esp32c3-api1-20210207',
  'Build:Feb  7 2021',
  'rst:0x1 (POWERON),boot:0xc (SPI_FAST_FLASH_BOOT)',
  'SPIWP:0xee',
  'mode:DIO, clock div:1',
  'load:0x3fcd6100,len:0x1798',
  'load:0x403ce000,len:0x8dc',
  'load:0x403d0000,len:0x2984',
  'entry 0x403ce000',
];
/** With IO9 held low at reset: the ROM's serial download mode (log as in Espressif's ESP-Techpedia, "Try firmware: ESP32-C3"). */
const ROM_DOWNLOAD: Step[] = [
  { print: ['ESP-ROM:esp32c3-api1-20210207', 'Build:Feb  7 2021', 'rst:0x1 (POWERON),boot:0x4 (DOWNLOAD(USB/UART0/1))', 'waiting for download'] },
  { shell: 'rom' },
];
/** The second-stage bootloader's log (ESP-IDF format: level, ms since boot, tag). */
const BOOTLOADER: string[] = [
  'I (31) boot: ESP-IDF v5.1.2 2nd stage bootloader',
  'I (31) boot: compile time Mar 14 2025 10:12:41',
  'I (32) boot: chip revision: v0.4',
  'I (36) boot.esp32c3: SPI Speed      : 80MHz',
  'I (41) boot.esp32c3: SPI Mode       : DIO',
  'I (45) boot.esp32c3: SPI Flash Size : 4MB',
  'I (50) boot: Partition Table:',
  'I (53) boot: ## Label            Usage          Type ST Offset   Length',
  'I (61) boot:  0 nvs              WiFi data        01 02 00009000 00006000',
  'I (68) boot:  1 phy_init         RF data          01 01 0000f000 00001000',
  'I (76) boot:  2 factory          factory app      00 00 00010000 00100000',
  'I (83) boot: End of partition table',
  'I (88) boot: Loaded app from partition at offset 0x10000',
];

const strapRom = (rest: Step[]): Step[] => [{ strap: 'IO9', is: 0, then: ROM_DOWNLOAD }, { print: ROM }, { wait: 40 }, ...rest];
const romShell: Shell = { prompt: '', commands: [], unknown: '' };

function device(boot: Step[], shells: Record<string, Shell>): DeviceSpec {
  return {
    mcu: 'U1', ground: 'GND',
    // ESP32-C3-MINI-1 datasheet: VDD33 3.0–3.6 V; below ~2.5 V the brown-out detector holds it (estimate, as in src/spice/loads.ts)
    supply: { net: '3V3', vmin: 2.5, vmax: 3.6 },
    enable: { net: 'EN', vih: 0.75 },
    straps: [{ name: 'IO9', net: 'IO9', pull: 1, vil: 0.25, vih: 0.75 }],
    uart: { tx: 'TXD0', rx: 'RXD0', baud: 115200, rxMax: 3.6 },
    boot: strapRom(boot),
    shells: { rom: romShell, ...shells },
    source: 'ESP32-C3 ROM and ESP-IDF log formats: Espressif esptool documentation, "Boot Mode Selection" (ESP32-C3), the ESP32-C3 book (4.4.4) and ESP-Techpedia; thresholds: ESP32-C3-MINI-1 datasheet (VIH 0.75 × VDD, VIL 0.25 × VDD). The firmware is DEADBOARD training firmware.',
  };
}

/** The plug's application log up to Wi-Fi; `extra` lines go after the version line. */
const appLog = (extra: string[] = []): string[] => [
  'I (212) plug: PlugOS 2.4.1 (build 2025-03-14 10:12) starting',
  ...extra,
  'I (230) relay: relay off, load 0.0 W',
  'I (305) wifi: wifi driver task: 3fca1b2c, prio:23, stack:6656, core=0',
  'I (318) wifi: mode : sta (58:cf:79:a2:1e:04)',
];

// ---- the lessons' boards ----

async function finalize(id: string, meta: ScenarioMeta, k: Builder, dev: DeviceSpec, answer: { kind: 'pinout' | 'flag'; key: string; flag: string }): Promise<Scenario> {
  const lock = await lockFlag(answer.flag, answer.key);
  const sc: Scenario = { format: 'pcbfix/1', id, meta, board: k.b, objectives: [], solver: 'spice-power', device: dev, answer: { kind: answer.kind, lock } };
  return sc;
}

const meta = (title: string, description: string, hints: string[]): ScenarioMeta => ({ title, author: 'DEADBOARD', difficulty: 2, description, hints });

/** The answer key of a pinout ("TX,GND,RX,VCC"), as the lesson's pin pickers build it. */
export const pinoutKey = (p: readonly string[]) => p.join(',');

function uartPins() {
  const order: Pinout = ['TX', 'GND', 'RX', 'VCC'];
  const k = plugBoard('PLUG CTRL r2', order, false);
  const dev = device([{ print: BOOTLOADER }, { print: appLog() }, { wait: 400 }, { print: ['I (742) wifi: connected to ap SSID:HomeNet', 'I (1210) plug: ready'] }, { shell: 'none' }], { none: romShell });
  return finalize('hh-uart-pins', meta('Find the UART · four unlabelled pins',
    'A smart plug\'s controller board, opened. Next to the ESP32-C3 module sits a 4-pin header with no labels. Find out which pin is ground, which is the supply, which one the chip transmits on and which one it listens on, with nothing but the multimeter and the scope.',
    [
      'Power off first: the Ω range from each pin to the ground of J1\'s input finds GND (about 0 Ω).',
      'Power on: the supply pin holds a steady 3.3 V. TX idles high too, but it moves while the chip boots: watch it with the scope (Roll) and press RESET.',
      'RX idles high through a pull-up resistor (R3): with the power off, the Ω range from RX to the supply pin reads about 10 kΩ.',
    ]), k, dev, { kind: 'pinout', key: pinoutKey(order), flag: 'PCB{tx_1d13s_h1gh}' });
}

function baudRate() {
  const k = plugBoard('PLUG CTRL r2', ['GND', 'TX', 'RX', 'VCC'], true);
  const flag = 'PCB{b1t_w1dth_26us}';
  const dev = device([
    { print: BOOTLOADER },
    { wait: 30 },
    { baud: 38400 },
    { print: [...appLog(), 'I (742) wifi: connected to ap SSID:HomeNet', `I (801) plug: factory test token ${flag}`, 'I (1210) plug: ready'] },
    { shell: 'none' },
  ], { none: romShell });
  return finalize('hh-baud', meta('Baud rate · the second half is garbage',
    'Same board, header labelled this time. At 115 200 Bd the first lines read fine, then the terminal fills with garbage: the application switched the UART to another rate. Measure one bit on TX with the scope, work out the baud rate, and read what the application prints.',
    [
      'Clip the scope on TX and press RESET: the readout gives the shortest pulse on the line, one bit.',
      'Baud rate = 1 / bit time. 8.68 µs is 115 200 Bd; the application\'s bits are longer.',
      'Set the adapter to the rate you worked out and reset the board again.',
    ]), k, dev, { kind: 'flag', key: flag, flag });
}

function adapterWiring() {
  const k = plugBoard('PLUG CTRL r2', ['GND', 'TX', 'RX', 'VCC'], true);
  const flag = 'PCB{3v3_n0t_5v}';
  const dev = device([
    { print: BOOTLOADER },
    { print: [...appLog(), 'I (742) wifi: connected to ap SSID:HomeNet', 'I (1210) plug: ready', ''] },
    // BusyBox's getty-less console: nothing happens until a key arrives
    { autoboot: { seconds: 0, text: 'Please press Enter to activate this console. ', then: [{ print: ['', `PlugOS service console. Diagnostic code: ${flag}`] }, { shell: 'svc' }] } },
  ], {
    svc: { prompt: 'svc> ', unknown: 'unknown command: {cmd}', commands: [{ name: 'help', out: ['status   relay and Wi-Fi state', 'reboot   restart'] }, { name: 'status', out: ['relay: off', 'wifi: connected, rssi -61'] }, { name: 'reboot', run: [{ print: ['rebooting…'] }] }] },
  });
  return finalize('hh-adapter', meta('Wiring the adapter · do not cook the pin',
    'The console only talks after it hears Enter, so this time the adapter has to transmit too. Its level switch is set to 5 V; the ESP32-C3\'s pins are 3.3 V parts. Wire GND, the adapter\'s RXD and TXD the right way round, at the right level, and wake the console.',
    [
      'Crossed over: the adapter\'s RXD goes on the board\'s TX, the adapter\'s TXD on the board\'s RX, GND to GND.',
      'Set the adapter to 3.3 V before its TXD touches the board: a 5 V output drives current into the RX pin\'s protection diode.',
      'Leave the adapter\'s VCC off: the board has its own supply.',
    ]), k, dev, { kind: 'flag', key: flag, flag });
}

function bootLog() {
  const k = plugBoard('PLUG CTRL r2', ['GND', 'TX', 'RX', 'VCC'], true);
  const flag = 'PCB{d3bug_l0gs_l34k}';
  const dev = device([
    { print: BOOTLOADER },
    { print: appLog(['D (214) plug: nvs: loaded 6 keys from "plugcfg"', 'D (215) plug: cfg.wifi.ssid = "HomeNet"', 'D (215) plug: cfg.wifi.pass = "correct-horse-battery"', 'D (216) plug: cfg.cloud.host = "mqtt.plug-cloud.example:8883"', `D (216) plug: cfg.cloud.token = "${flag}"`]) },
    { wait: 400 },
    { print: ['I (742) wifi: connected to ap SSID:HomeNet', 'I (790) mqtt: connecting to mqtt.plug-cloud.example:8883', 'I (1210) plug: ready'] },
    { shell: 'none' },
  ], { none: romShell });
  return finalize('hh-boot-log', meta('The boot log · secrets on the wire',
    'The firmware was shipped with debug logging on. Capture the whole boot, from power-on, and read it the way an attacker would: versions, addresses, the Wi-Fi network, the cloud it talks to. One line holds the device\'s cloud token: that is the flag.',
    [
      'Connect the terminal before you power the board, at 115 200 Bd: the interesting lines come in the first second.',
      'D lines are debug output. Look for cfg.',
    ]), k, dev, { kind: 'flag', key: flag, flag });
}

const FILES: Record<string, string[]> = {
  '/etc/passwd': ['root::0:0:root:/root:/bin/sh', 'plug:x:1000:1000::/home/plug:/bin/false'],
  '/etc/plug.conf': ['ota_url=http://update.plug-cloud.example/fw', 'telnet=off'],
  '/etc/hostname': ['plug-1e04'],
};
const ls = { name: 'ls', help: 'list files', out: ['bin  etc  root  tmp'], byArg: { '/etc': ['hostname  passwd  plug.conf'], '/root': ['factory.txt'], '/': ['bin  etc  root  tmp'] } };

function rootShell() {
  const k = plugBoard('PLUG CTRL r2', ['GND', 'TX', 'RX', 'VCC'], true);
  const flag = 'PCB{n0_p4ssw0rd_r00t}';
  const dev = device([
    { print: BOOTLOADER },
    { print: [...appLog(), 'I (742) wifi: connected to ap SSID:HomeNet', 'I (1210) plug: ready', ''] },
    { shell: 'root' },
  ], {
    root: {
      prompt: 'root@plug:~# ', banner: ['PlugOS 2.4.1 debug shell'], unknown: '-sh: {cmd}: not found',
      commands: [
        { name: 'help', out: ['Built-in commands: help ls cat id uname reboot'] },
        ls,
        { name: 'cat', out: ['cat: {args}: No such file or directory'], byArg: { ...FILES, '/root/factory.txt': ['factory secret:', flag] } },
        { name: 'id', out: ['uid=0(root) gid=0(root)'] },
        { name: 'uname', out: ['PlugOS 2.4.1 esp32c3'] },
        { name: 'reboot', run: [{ print: ['rebooting…'] }] },
      ],
    },
  });
  return finalize('hh-root-shell', meta('An open console · root, no password',
    'The serial console drops straight into a shell. Find out who you are on it and what you can read: somewhere in the root user\'s home is a factory secret.',
    ['Try help, id, ls / and ls /root.', 'cat prints a file: cat /root/factory.txt.']), k, dev, { kind: 'flag', key: flag, flag });
}

function autobootWindow() {
  const k = plugBoard('PLUG CTRL r2', ['GND', 'TX', 'RX', 'VCC'], true);
  const flag = 'PCB{h1t_4ny_k3y}';
  const dev = device([
    { print: BOOTLOADER },
    { print: ['I (120) plugboot: PlugBoot 2025.01 (U-Boot style recovery loader)'] },
    { autoboot: { seconds: 3, text: 'Hit any key to stop autoboot: {n}', then: [{ shell: 'loader' }] } },
    { print: [...appLog(), 'I (742) wifi: connected to ap SSID:HomeNet', 'I (1210) plug: ready', ''] },
    { shell: 'login' },
  ], {
    loader: {
      prompt: '=> ', unknown: 'Unknown command \'{cmd}\' - try \'help\'',
      commands: [
        { name: 'help', out: ['boot      - boot the application', 'printenv  - print environment variables', 'reset     - reset the CPU', 'version   - print the loader version'] },
        { name: 'printenv', out: ['baudrate=115200', 'bootcmd=run app', 'bootdelay=3', `console_pw=${flag}`, 'ethaddr=58:cf:79:a2:1e:04', '', 'Environment size: 112/4092 bytes'] },
        { name: 'version', out: ['PlugBoot 2025.01'] },
        { name: 'boot', run: [{ print: [...appLog(), 'I (1210) plug: ready', ''] }, { shell: 'login' }] },
        { name: 'reset', run: [{ print: ['resetting ...'] }] },
      ],
    },
    login: {
      prompt: 'plug# ', login: { user: 'root', password: flag, prompt: 'plug login: ' }, unknown: '-sh: {cmd}: not found',
      commands: [{ name: 'id', out: ['uid=0(root) gid=0(root)'] }, { name: 'help', out: ['Built-in commands: help id reboot'] }],
    },
  });
  return finalize('hh-autoboot', meta('Stop the bootloader · three seconds',
    'This time the console asks for a password. But before the application starts, the bootloader counts down for three seconds and stops if it hears a key. Get to its prompt, read its environment, and log in to the console with what you find.',
    ['Connect and listen before power-on, then send any key while it counts down.', 'printenv lists the environment.', 'Then type boot, and log in as root.']), k, dev, { kind: 'flag', key: flag, flag });
}

function commandInjection() {
  const k = plugBoard('PLUG CTRL r2', ['GND', 'TX', 'RX', 'VCC'], true);
  const flag = 'PCB{s3m1c0l0n_sh3ll}';
  const dev = device([
    { print: BOOTLOADER },
    { print: [...appLog(), 'I (742) wifi: connected to ap SSID:HomeNet', 'I (1210) plug: ready', ''] },
    { shell: 'cli' },
  ], {
    cli: {
      prompt: 'plug> ', banner: ['PlugOS maintenance CLI. Type help.'], unknown: 'Unknown command. Type help.',
      commands: [
        { name: 'help', out: ['status        relay and Wi-Fi state', 'ping <host>   test the network', 'reboot        restart'] },
        { name: 'status', out: ['relay: off', 'wifi: connected, rssi -61', 'fw: 2.4.1'] },
        { name: 'ping', system: 'sh', out: ['PING {args} ({args}): 56 data bytes', '64 bytes from {args}: seq=0 ttl=117 time=14.2 ms', '--- {args} ping statistics ---', '1 packets transmitted, 1 packets received, 0% packet loss'] },
        { name: 'reboot', run: [{ print: ['rebooting…'] }] },
      ],
    },
    sh: {
      prompt: '', unknown: 'sh: {cmd}: not found',
      commands: [
        { name: 'id', out: ['uid=0(root) gid=0(root)'] },
        ls,
        { name: 'cat', out: ['cat: can\'t open \'{args}\': No such file or directory'], byArg: { ...FILES, '/root/factory.txt': ['factory secret:', flag] } },
        { name: 'whoami', out: ['root'] },
      ],
    },
  });
  return finalize('hh-injection', meta('Command injection · ping and a semicolon',
    'The console is a restricted maintenance CLI: status, ping, reboot. But ping\'s argument goes to a system shell as it is. Make the device run a command of yours and read the factory secret in /root.',
    ['The firmware hands "ping " plus your text to sh.', 'A semicolon ends one shell command and starts the next: ping 1.1.1.1; id', 'Then ls /root and cat the file.']), k, dev, { kind: 'flag', key: flag, flag });
}

const TRAINING_TABLE = 0x8000;
const TRAINING_NVS = 0x9000;
const TRAINING_APP = 0x10000;

function plugFlash(project: string, strings: string[], password: string): FlashSpec {
  const parts: Partition[] = [
    { name: 'nvs', type: 'data', subtype: 'nvs', offset: TRAINING_NVS, size: 0x6000 },
    { name: 'factory', type: 'app', subtype: 'factory', offset: TRAINING_APP, size: 0x10000 },
  ];
  return {
    size: 4 * 1024 * 1024, jedec: { manufacturer: 0xc8, device: 0x4016 },
    regions: [
      { at: TRAINING_TABLE, partitionTable: parts },
      { at: TRAINING_NVS, nvs: { wifi: { ssid: { str: 'TrainingNet' }, password: { str: password } } }, size: parts[0].size },
      { at: TRAINING_APP, app: { project, version: '2.4.1', idf: 'v5.1.2', date: 'Mar 14 2025', time: '10:12:41', strings, size: 0x4000, seed: 8 } },
    ],
  };
}

function firmwareLesson(id: string, title: string, description: string, capture: TrainingCapture, flag: string) {
  const k = plugBoard('PLUG CTRL r2', ['TX', 'GND', 'RX', 'VCC'], true);
  const dev = device([{ print: appLog() }, { shell: 'none' }], { none: romShell });
  dev.trainingCapture = capture;
  return finalize(id, meta(title, description, []), k, dev, { kind: 'flag', key: flag, flag });
}

function downloadMode() {
  const flag = 'PCB{r0m_latch_7c42}';
  return firmwareLesson('hh-download-mode', 'Recognize download mode', 'Compare normal boot with download mode on the serial bench.',
    { kind: 'confirmation', console: 'rom', flag }, flag);
}

function flashCapture() {
  const flag = 'PCB{app_hdr_6d28}';
  const image = plugFlash(flag, ['PlugOS training build'], 'demo-network');
  return firmwareLesson('hh-flash-capture', 'Read the flash image', 'Inspect the flash capture and identify the factory application.',
    { kind: 'flash', console: 'rom', image, tableOffset: TRAINING_TABLE }, flag);
}

function flashSecrets() {
  const flag = 'PCB{nvs_cl34r_a971}';
  const image = plugFlash('plug-training', ['TRAINING_API_KEY=demo-key-30cf'], flag);
  return firmwareLesson('hh-flash-secrets', 'Secrets in the image', 'Audit a training flash capture for credentials stored in plaintext.',
    { kind: 'flash', console: 'rom', image, tableOffset: TRAINING_TABLE }, flag);
}

export async function hackingScenarios(): Promise<Scenario[]> {
  return Promise.all([uartPins(), baudRate(), adapterWiring(), bootLog(), rootShell(), autobootWindow(), commandInjection(), downloadMode(), flashCapture(), flashSecrets()]);
}

/** The course's lessons in order. */
export const HACKING_TRACK_IDS = ['hh-uart-pins', 'hh-baud', 'hh-adapter', 'hh-boot-log', 'hh-root-shell', 'hh-autoboot', 'hh-injection',
  'hh-download-mode', 'hh-flash-capture', 'hh-flash-secrets'] as const;

/** For tests: the plug board, built alone. */
export const _plugBoard = (order: Pinout = ['TX', 'GND', 'RX', 'VCC']): Board => plugBoard('TEST', order, false).b;
