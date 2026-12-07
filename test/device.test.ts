// The device layer (src/device/): a bit-exact UART line and receiver, and the firmware runtime
// (boot script, strapping pins, autoboot window, consoles with login and command injection).
import { UartLine, receive, highFraction, frameBits } from '../src/device/uart';
import { DeviceRun, type DeviceSpec } from '../src/device/firmware';

function assert(c: unknown, m: string): asserts c { if (!c) throw new Error(m); }
const text = (bytes: { byte: number }[]) => String.fromCharCode(...bytes.map((b) => b.byte));

// ---- the line ----
{
  assert(frameBits(0x55).join('') === '0101010101', '0x55 in 8N1: start 0, data LSB first 1010 1010, stop 1');
  const l = new UartLine();
  const end = l.sendText('Hello', 115200, 1);
  assert(Math.abs(end - (1 + 50 / 115200)) < 1e-12, '5 bytes × 10 bits at 115 200 Bd');
  assert(l.levelAt(0.5) === 1 && l.levelAt(1 + 0.5 / 115200) === 0, 'idle high, start bit low');
  const r = receive(l, 0, 2, 115200);
  assert(text(r.bytes) === 'Hello' && r.bytes.every((b) => !b.framingError), 'the same rate reads the bytes back');
  const bad = receive(l, 0, 2, 57600);
  assert(text(bad.bytes) !== 'Hello' && bad.bytes.length > 0, 'half the rate reads garbage');
  const p = l.shortestPulse(0, 2)!;
  assert(Math.abs(p - 1 / 115200) < 1e-12 && Math.abs(p * 1e6 - 8.68) < 0.01, `shortest pulse = one bit, 8.68 µs at 115 200 Bd (ISTG's example), got ${p}`);
  // receiving in two halves gives the same bytes (an unfinished frame waits)
  const a = receive(l, 0, 1 + 23 / 115200, 115200);
  const b = receive(l, a.next, 2, 115200);
  assert(text(a.bytes) + text(b.bytes) === 'Hello', `split receive: ${text(a.bytes)}|${text(b.bytes)}`);
  const hf = highFraction(l, 1, end);
  assert(hf > 0.3 && hf < 0.8, `a busy line averages between the rails (${hf})`);
  assert(highFraction(l, 3, 4) === 1, 'an idle line averages high');
}

// ---- the firmware ----
const SPEC: DeviceSpec = {
  mcu: 'U1', ground: 'GND',
  supply: { net: '3V3', vmin: 3.0, vmax: 3.6 },
  enable: { net: 'EN', vih: 0.75 },
  straps: [{ name: 'IO9', net: 'IO9', pull: 1, vil: 0.25, vih: 0.75 }],
  uart: { tx: 'TX', rx: 'RX', baud: 115200, rxMax: 3.6 },
  boot: [
    { print: ['rst:0x1 (POWERON),boot:0xc (SPI_FAST_FLASH_BOOT)'] },
    { strap: 'IO9', is: 0, then: [{ print: ['waiting for download'] }, { shell: 'none' }] },
    { wait: 50 },
    { baud: 57600 },
    { print: ['app 1.0'] },
    { autoboot: { seconds: 2, text: 'Hit any key to stop autoboot: {n}', then: [{ shell: 'boot' }] } },
    { print: ['Starting kernel'] },
    { shell: 'root' },
  ],
  shells: {
    none: { prompt: '', commands: [], unknown: '' },
    boot: { prompt: '=> ', commands: [{ name: 'printenv', help: 'print environment', out: ['bootargs=console=ttyS0', 'secret=FLAG{env}'] }, { name: 'boot', help: 'boot', run: [{ print: ['Starting kernel'] }, { shell: 'root' }] }], unknown: 'Unknown command \'{cmd}\' - try \'help\'' },
    root: {
      prompt: '# ', login: { user: 'admin', password: 'hunter2' }, unknown: '-sh: {cmd}: not found',
      commands: [{ name: 'ping', help: 'ping a host', out: ['PING {args}: 56 data bytes'], system: 'sh' }],
    },
    sh: { prompt: '', unknown: 'sh: {cmd}: not found', commands: [{ name: 'cat', out: ['FLAG{inject}'] }] },
  },
};

/** Runs the device to time `t1` in small steps, reading what it sends at `baud`. */
function sim(dev: DeviceRun, t0: number, t1: number, rx?: UartLine) {
  for (let t = t0; t <= t1; t += 0.005) dev.tick(t, rx);
}
const read = (dev: DeviceRun, baud: number, t1 = 1e9) => text(receive(dev.tx, 0, t1, baud).bytes);

{
  const dev = new DeviceRun(SPEC);
  dev.update(0, { vdd: 2.5, en: 2.5 });
  assert(!dev.running, 'below the supply window: not running');
  dev.update(0.1, { vdd: 3.3, en: 0.2 });
  assert(!dev.running, 'EN low: held in reset');
  dev.update(0.2, { vdd: 3.3, en: 3.3, straps: { IO9: undefined } });
  assert(dev.running && dev.latched.IO9 === 1, 'floating IO9 reads its pull-up: normal boot');
  sim(dev, 0.2, 1);
  const rom = read(dev, 115200, 1);
  assert(rom.startsWith('rst:0x1 (POWERON)'), `the ROM line at 115 200: ${JSON.stringify(rom.slice(0, 40))}`);
  assert(!rom.includes('app 1.0'), 'the application\'s line is garbage at the ROM rate');
  const app = read(dev, 57600, 1);
  assert(app.includes('app 1.0') && app.includes('Hit any key to stop autoboot: 2'), `the app at 57 600: ${JSON.stringify(app)}`);
  sim(dev, 1, 4);
  const after = read(dev, 57600);
  assert(after.includes('Starting kernel') && after.endsWith('login: '), 'no key: autoboot runs on to the login');

  // log in through the RX line, at the right rate
  const rx = new UartLine();
  rx.sendText('admin\r', 57600, 4.1);
  rx.sendText('hunter2\r', 57600, 4.3);
  sim(dev, 4, 5, rx);
  const logged = read(dev, 57600);
  assert(logged.includes('admin') && !logged.includes('hunter2') && logged.endsWith('# '), `echoes the user, not the password: ${JSON.stringify(logged.slice(-40))}`);
  // command injection through ping's argument
  rx.sendText('ping 8.8.8.8; cat /flag\r', 57600, 5.1);
  sim(dev, 5, 6, rx);
  const inj = read(dev, 57600);
  assert(inj.includes('PING 8.8.8.8: 56 data bytes') && inj.includes('FLAG{inject}'), `; runs the next command in the system shell: ${JSON.stringify(inj.slice(-80))}`);
  // the wrong rate on RX: the console gets garbage, not the command
  rx.sendText('ping x; cat /flag\r', 115200, 6.1);
  sim(dev, 6, 7, rx);
  assert(read(dev, 57600).split('FLAG{inject}').length === 2, 'a command sent at the wrong baud does not run');

  // power off: the chip stops; on again it boots again
  dev.update(7, { vdd: 0 });
  assert(!dev.running && dev.console === null, 'power off');
  dev.update(8, { vdd: 3.3, en: 3.3 });
  assert(dev.running && dev.boots === 2, 'boots again');
}

{
  // a key in the autoboot window stops it
  const dev = new DeviceRun(SPEC);
  dev.update(0, { vdd: 3.3, en: 3.3 });
  const rx = new UartLine();
  sim(dev, 0, 0.3);
  rx.sendText(' ', 57600, 0.35);
  sim(dev, 0.3, 1.5, rx);
  assert(dev.interrupted && dev.console === 'boot', 'a key in the window stops autoboot');
  rx.sendText('printenv\r', 57600, 1.6);
  sim(dev, 1.5, 2.5, rx);
  assert(read(dev, 57600).includes('secret=FLAG{env}'), 'printenv shows the environment');
  rx.sendText('help\r', 57600, 2.6);
  sim(dev, 2.5, 3, rx);
  assert(read(dev, 57600).includes('printenv   print environment'), 'help lists the commands');
}

{
  // IO9 held low at reset: download mode; a mid-level voltage reads as the pull, noted
  const dev = new DeviceRun(SPEC);
  dev.update(0, { vdd: 3.3, en: 3.3, straps: { IO9: 0.1 } });
  sim(dev, 0, 0.5);
  assert(dev.latched.IO9 === 0 && read(dev, 115200).includes('waiting for download'), 'IO9 low: download mode');
  const mid = new DeviceRun(SPEC);
  mid.update(0, { vdd: 3.3, en: 3.3, straps: { IO9: 1.6 } });
  assert(mid.latched.IO9 === 1 && mid.undefinedStraps.includes('IO9'), 'between VIL and VIH: undefined, the pull wins (noted)');
}

console.log('device: all tests passed');
