// The hardware hacking course, module A (src/scenarios/hacking.ts, src/lessons/istg.ts): every
// board solves in SPICE with the chip powered and out of reset, its firmware runs from the solved
// voltages, and each lesson played the way a learner would (the right pins, rate and commands)
// reads a flag that unlocks the board's answer; the shortcuts and wrong settings do not.
import { hackingScenarios, HACKING_TRACK_IDS, pinoutKey, _plugBoard } from '../src/scenarios/hacking';
import { buildConnectivity } from '../src/connectivity';
import { runSolver } from '../src/verify';
import { parseNvs, readAppHeader } from '../src/device/flash';
import { flashPartitions } from '../src/ui/flash-viewer';
import { DeviceRun } from '../src/device/firmware';
import { UartLine, receive } from '../src/device/uart';
import { unlockFlag } from '../src/crypto';
import { CONTENT, hackLessonFor } from '../src/lessons/istg';
import { HACK_META } from '../src/lessons/hack-track';
import { SerialBench, clampCurrent } from '../src/ui/serial-ui';
import { COURSES, courseOf, lessonNumber } from '../src/lessons/courses';
import type { Scenario } from '../src/types';

function assert(c: unknown, m: string): asserts c { if (!c) throw new Error(m); }

const all = await hackingScenarios();
assert(all.map((s) => s.id).join() === HACKING_TRACK_IDS.join(), 'the boards in course order');
assert(COURSES.find((c) => c.id === 'hacking')!.ids === HACKING_TRACK_IDS && courseOf('hh-baud')?.id === 'hacking' && lessonNumber('hh-injection') === 7, 'the course list');
for (const id of HACKING_TRACK_IDS) {
  const l = hackLessonFor(id);
  assert(l && l.objectives.length >= 2 && l.questions.length >= 2 && l.original.length && l.remediation && l.cases.every((c) => /^ISTG-(INT\[UART\]|MEM|FW)-(INFO|AUTHZ|INPV|SCRT)-00\d$/.test(c.id)), `${id}: a full lesson (objectives, quotes, remediation, ISTG case ids, questions)`);
}
assert(CONTENT.length === HACK_META.length, 'every lesson has text and bench data');

/** Solves a board and returns the voltages the firmware reads. */
function voltages(sc: Scenario, opts: { boot?: boolean; reset?: boolean } = {}) {
  const b = structuredClone(sc.board);
  if (opts.boot) b.components.find((c) => c.ref === 'SW2')!.state.closed = true;
  if (opts.reset) b.components.find((c) => c.ref === 'SW1')!.state.closed = true;
  const conn = buildConnectivity(b);
  const sim = runSolver('spice-power', b, conn, {});
  const v = (name: string) => { const n = conn.netNames.indexOf(name); const k = n >= 0 ? sim.nodeOfNet.get(n) : undefined; return k === undefined ? undefined : sim.V[k]; };
  return { vdd: v('3V3'), en: v('EN'), straps: { IO9: v('IO9') }, v };
}

/** Boots a board's firmware from its solved voltages and runs it, typing `lines` at `baud` from `at` s on. */
function play(sc: Scenario, baud: number, lines: { at: number; text: string }[] = [], until = 6, opts: { boot?: boolean } = {}) {
  const dev = new DeviceRun(sc.device!);
  const inp = voltages(sc, opts);
  const rx = new UartLine();
  for (const l of lines) rx.sendText(l.text + '\r', baud, l.at);
  dev.update(0, inp);
  for (let t = 0; t <= until; t += 0.01) dev.tick(t, rx);
  return { dev, out: String.fromCharCode(...receive(dev.tx, 0, 1e9, baud).bytes.map((b) => b.byte)) };
}
const flagIn = (s: string) => /PCB\{[^}\s]+\}/.exec(s)?.[0];
const by = (id: string) => all.find((s) => s.id === id)!;

// ---- the board itself ----
{
  const sc = by('hh-uart-pins');
  const v = voltages(sc);
  assert(Math.abs((v.v('5V') ?? 0) - 5) < 0.05 && Math.abs((v.vdd ?? 0) - 3.3) < 0.05, `5 V in, 3.3 V from the XC6206 (got ${v.v('5V')}, ${v.vdd})`);
  assert((v.en ?? 0) > 0.75 * 3.3 && v.straps.IO9 === undefined && Math.abs((v.v('RXD0') ?? 0) - 3.3) < 0.05, 'EN high through R1, IO9 floating (its internal pull-up decides), RX pulled up by R3');
  assert(v.v('TXD0') === undefined, 'TX: only the chip drives it (no analog source)');
  const held = voltages(sc, { reset: true });
  assert((held.en ?? 1) < 0.1, 'RESET pressed: EN at ground');
  const boot = voltages(sc, { boot: true });
  assert((boot.straps.IO9 ?? 1) < 0.1, 'BOOT pressed: IO9 at ground');
  // the four pins, and the meter's view of them
  const b = _plugBoard(['TX', 'GND', 'RX', 'VCC']);
  const j2 = b.components.find((c) => c.ref === 'J2')!;
  assert(j2.pads.map((p) => p.net).join() === 'TXD0,GND,RXD0,3V3', 'the header carries the four signals in the given order');
}

// ---- lesson 1: the pinout unlocks the flag; nothing else does ----
{
  const sc = by('hh-uart-pins');
  assert(sc.answer?.kind === 'pinout', 'lesson 1 asks for a pinout');
  const flag = await unlockFlag(sc.answer.lock, pinoutKey(['TX', 'GND', 'RX', 'VCC']));
  assert(flag === 'PCB{tx_1d13s_h1gh}', `the right pinout unlocks the flag (${flag})`);
  assert(await unlockFlag(sc.answer.lock, pinoutKey(['RX', 'GND', 'TX', 'VCC'])) === null, 'TX and RX swapped: no flag');
  const { dev, out } = play(sc, 115200, [], 3);
  assert(dev.running && out.includes('rst:0x1 (POWERON),boot:0xc (SPI_FAST_FLASH_BOOT)') && out.includes('I (1210) plug: ready'), 'the chip boots from the solved circuit and TX carries its log');
}

// ---- lesson 2: the application's rate ----
{
  const sc = by('hh-baud');
  const fast = play(sc, 115200, [], 3).out;
  assert(fast.includes('ESP-ROM:esp32c3') && !flagIn(fast), 'at 115 200 Bd the ROM reads, the application does not');
  const { dev, out } = play(sc, 38400, [], 3);
  const flag = flagIn(out)!;
  assert(flag && await unlockFlag(sc.answer!.lock, flag) === flag, `at 38 400 Bd the token reads and unlocks the lesson (${out.slice(-120)})`);
  // the scope's measurement: the shortest pulse of the late burst is one 38 400 Bd bit
  const late = dev.tx.frames.find((f) => f.baud === 38400)!.t;
  const p = dev.tx.shortestPulse(late, late + 0.01)!;
  assert(Math.abs(p * 1e6 - 26.04) < 0.05, `one bit at 38 400 Bd = 26.04 µs (got ${(p * 1e6).toFixed(2)})`);
}

// ---- lesson 3: the console wakes on a key; the 5 V adapter is caught ----
{
  const sc = by('hh-adapter');
  const silent = play(sc, 115200, [], 3).out;
  assert(silent.includes('Please press Enter') && !flagIn(silent), 'nothing until a key arrives');
  const flag = flagIn(play(sc, 115200, [{ at: 2, text: '' }], 3).out)!;
  assert(flag && await unlockFlag(sc.answer!.lock, flag) === flag, 'Enter from the adapter: the code');
  // the bench: a 5 V TXD on RX is counted, 3.3 V is not
  const bench = new SerialBench(sc.device!, { volts: 5, baud: 115200 });
  assert(bench.volts === 5, 'the lesson starts with the adapter at 5 V');
  bench.clip({ pos: [0, 0], side: 'F', net: 1, netName: 'GND', label: 'J2.1' });
  bench.clip({ pos: [0, 0], side: 'F', net: 2, netName: 'TXD0', label: 'J2.2' });
  bench.clip({ pos: [0, 0], side: 'F', net: 3, netName: 'RXD0', label: 'J2.3' });
  assert(bench.hearing && bench.talking, 'GND, RXD on TX, TXD on RX: wired');
  bench.power(0, voltages(sc));
  for (let t = 0; t < 1; t += 0.05) bench.tick(t, 0.05);
  assert(bench.overvolt && bench.overvolt.seconds > 0.9 && Math.abs(bench.overvolt.amps - clampCurrent(5, 3.3)) < 1e-4, '5 V on RX: the clamp current is counted');
  assert(Math.abs(clampCurrent(5, 3.3) * 1000 - 22) < 0.5 && clampCurrent(3.3, 3.3) === 0, 'about 22 mA at 5 V (estimate), none at 3.3 V');
  // and the bench decodes the board at its rate
  const quiet = new SerialBench(sc.device!, { volts: 3.3, baud: 115200 });
  quiet.leads = { gnd: { pos: [0, 0], side: 'F', net: 1, netName: 'GND', label: '' }, rxd: { pos: [0, 0], side: 'F', net: 2, netName: 'TXD0', label: '' }, txd: { pos: [0, 0], side: 'F', net: 3, netName: 'RXD0', label: '' } };
  quiet.power(0, voltages(sc));
  for (let t = 0; t < 2; t += 0.02) quiet.tick(t, 0.02);
  quiet.send('', 2);
  for (let t = 2; t < 3; t += 0.02) quiet.tick(t, 0.02);
  assert(quiet.term.includes('Please press Enter') && quiet.term.includes('Diagnostic code: PCB{') && !quiet.overvolt, `the terminal shows the console (${quiet.term.slice(-80)})`);
  // without a common ground the adapter hears nothing
  const floating = new SerialBench(sc.device!, { volts: 3.3, baud: 115200 });
  floating.leads.rxd = quiet.leads.rxd;
  floating.power(0, voltages(sc));
  for (let t = 0; t < 2; t += 0.02) floating.tick(t, 0.02);
  assert(!floating.hearing && floating.term === '', 'no ground, no data');
}

// ---- lesson 4: the token in the debug log ----
{
  const sc = by('hh-boot-log');
  const out = play(sc, 115200, [], 3).out;
  const flag = /cloud\.token = "(PCB\{[^"]+\})"/.exec(out)?.[1];
  assert(flag && await unlockFlag(sc.answer!.lock, flag) === flag, 'cfg.cloud.token in the boot log is the flag');
  assert(await unlockFlag(sc.answer!.lock, 'correct-horse-battery') === null, 'the Wi-Fi password is not the flag');
}

// ---- lesson 5: root shell ----
{
  const sc = by('hh-root-shell');
  const out = play(sc, 115200, [{ at: 2, text: 'id' }, { at: 2.5, text: 'ls /root' }, { at: 3, text: 'cat /root/factory.txt' }], 4).out;
  assert(out.includes('uid=0(root)') && out.includes('factory.txt'), 'id and ls');
  const flag = flagIn(out)!;
  assert(flag && await unlockFlag(sc.answer!.lock, flag) === flag, 'cat /root/factory.txt reads the flag');
}

// ---- lesson 6: the autoboot window ----
{
  const sc = by('hh-autoboot');
  const missed = play(sc, 115200, [], 6).out;
  assert(missed.includes('Hit any key to stop autoboot: 3') && missed.endsWith('plug login: ') && !flagIn(missed), 'no key: the login, no flag');
  const { dev, out } = play(sc, 115200, [{ at: 0.6, text: '' }, { at: 1.2, text: 'printenv' }], 3);
  assert(dev.interrupted, 'a key in the window stops autoboot');
  const flag = /console_pw=(PCB\{[^}]+\})/.exec(out)?.[1];
  assert(flag && await unlockFlag(sc.answer!.lock, flag) === flag, 'printenv shows the console password: the flag');
  const login = play(sc, 115200, [{ at: 0.6, text: '' }, { at: 1.2, text: 'boot' }, { at: 3, text: 'root' }, { at: 3.5, text: flag }, { at: 4, text: 'id' }], 5).out;
  assert(login.includes('uid=0(root)'), 'and it logs in as root');
}

// ---- lesson 7: command injection ----
{
  const sc = by('hh-injection');
  const plain = play(sc, 115200, [{ at: 2, text: 'cat /root/factory.txt' }, { at: 2.5, text: 'ping 1.1.1.1' }], 3).out;
  assert(plain.includes('Unknown command. Type help.') && plain.includes('64 bytes from 1.1.1.1') && !flagIn(plain), 'the CLI itself has no cat');
  assert(plain.includes('PING 1.1.1.1 (1.1.1.1)') && !plain.includes('{args}'), 'every {args} in a reply is filled in');
  const out = play(sc, 115200, [{ at: 2, text: 'ping 1.1.1.1; cat /root/factory.txt' }], 3).out;
  const flag = flagIn(out)!;
  assert(flag && await unlockFlag(sc.answer!.lock, flag) === flag, 'ping …; cat reads the flag through sh');
  const sub = play(sc, 115200, [{ at: 2, text: 'ping $(cat /root/factory.txt)' }], 3).out;
  assert(flagIn(sub) === flag, '$( ) works too');
}

// ---- download mode: BOOT held at reset ----
{
  const sc = by('hh-boot-log');
  const out = play(sc, 115200, [], 2, { boot: true }).out;
  assert(out.includes('boot:0x4 (DOWNLOAD(USB/UART0/1))') && !out.includes('cfg.cloud'), 'IO9 low at reset: the ROM waits for a download, the application never runs');
}

// ---- Module B: simulated wiring and reset release the training capture ----
for (const id of ['hh-download-mode', 'hh-flash-capture', 'hh-flash-secrets']) {
  const sc = by(id), lesson = hackLessonFor(id)!;
  assert(lesson.quoteSource && lesson.emb3d?.length && lesson.cwe.length && lesson.cases.every((c) => c.url), id + ': linked standards');
  const bench = new SerialBench(sc.device!, { volts: 3.3, baud: 115200 });
  for (const netName of ['GND', 'TXD0', 'RXD0']) bench.clip({ pos: [0, 0], side: 'F', net: 0, netName, label: netName });

  bench.power(0, voltages(sc, { boot: true }));
  bench.tick(0.1, 0.1);
  assert(bench.dev.console === 'rom' && !bench.takeCapture(), id + ': cold boot alone does not verify the reset exercise');
  bench.power(0.2, voltages(sc, { reset: true }));
  bench.power(0.3, voltages(sc));
  bench.tick(0.4, 0.1);
  assert(!bench.takeCapture(), id + ': reset alone starts the application');

  bench.power(0.5, voltages(sc, { boot: true, reset: true }));
  bench.tick(0.55, 0.05);
  assert(!bench.takeCapture(), id + ': unavailable while reset is pressed');
  bench.power(0.6, voltages(sc, { boot: true }));
  bench.tick(0.7, 0.1);
  bench.power(0.8, voltages(sc)); // BOOT released after reset
  assert(bench.term.includes('DOWNLOAD') && bench.canCapture, id + ': download mode remains latched');

  for (const lead of ['gnd', 'rxd', 'txd'] as const) {
    const saved = bench.leads[lead]!;
    bench.unclip(lead);
    assert(!bench.takeCapture(), id + ': needs ' + lead);
    bench.clip(saved);
  }
  bench.baud = 38400;
  assert(!bench.takeCapture(), id + ': requires correct baud');
  bench.baud = 115200;
  bench.volts = 5;
  assert(!bench.takeCapture(), id + ': requires correct logic level');
  bench.volts = 3.3;

  const capture = bench.takeCapture();
  assert(capture && !bench.canCapture && !bench.takeCapture(), id + ': capture is available once');
  let flag: string | undefined;
  if (capture.kind === 'confirmation') {
    flag = capture.flag;
  } else {
    const { bytes, tableOffset } = capture;
    const parts = flashPartitions(bytes, tableOffset);
    assert(parts?.length === 2, id + ': valid table read from bytes');
    const app = parts.find((p) => p.type === 'app')!;
    const nvs = parts.find((p) => p.subtype === 'nvs')!;
    const appBytes = bytes.subarray(app.offset, app.offset + app.size);
    const header = readAppHeader(appBytes);
    assert(header?.checksumOk && !readAppHeader(appBytes.subarray(0, 24)), id + ': valid header and safe truncation');
    if (id === 'hh-flash-capture') {
      flag = header.project;
    } else {
      assert(new TextDecoder().decode(appBytes).includes('TRAINING_API_KEY=demo-key-30cf'), id + ': synthetic API key is in the image');
      const entry = parseNvs(bytes.subarray(nvs.offset, nvs.offset + nvs.size)).entries.find((e) => e.ns === 'wifi' && e.key === 'password');
      assert(entry?.crcOk && typeof entry.value === 'string', id + ': password is in the decoded NVS bytes');
      flag = entry.value;
    }
    const malformed = bytes.slice();
    malformed[tableOffset] ^= 1;
    assert(!flashPartitions(malformed, tableOffset) && !flashPartitions(bytes.subarray(0, nvs.offset), tableOffset), id + ': invalid and truncated images rejected');
  }
  assert(flag && flagIn(flag) === flag && await unlockFlag(sc.answer!.lock, flag) === flag, id + ': artifact contains the answer');
  assert(await unlockFlag(sc.answer!.lock, 'PCB{download}') === null, id + ': a guess does not pass');
}

console.log('hacking: all tests passed');
