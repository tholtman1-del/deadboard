// Hardware hacking lessons after the OWASP IoT Security Testing Guide (ISTG v1.0.1).
// The guide is by the OWASP ISTG project contributors and is licensed CC BY-SA 4.0.
//
// `original` and `remediation` are quoted word for word from the guide (Markdown links and
// emphasis removed; nothing else changed) and stay in English as a quote. They remain under
// CC BY-SA 4.0. Everything else is ours and translated. The review questions are ours (the guide
// has none). CWE names are MITRE's (cwe.mitre.org).
import { tk } from '../i18n';
import { HACK_META, ISTG_SOURCE, type HackMeta } from './hack-track';

export { ISTG_SOURCE } from './hack-track';

export interface HackQuestion { q: string; a: string }

export interface HackContent {
  scenario: string;
  /** The guide's test cases this lesson follows (IDs and titles as the guide has them). */
  cases: { id: string; title: string; url?: string }[];
  /** The guide's required access levels for them. */
  access: { physical: string; auth: string };
  objectives: string[];
  points: string[];
  numbers: { label: string; value: string }[];
  /** The guide's own words (English quote). */
  original: string[];
  /** The guide's remediation for the test case (English quote). */
  remediation: string;
  quoteSource?: string;
  remediationSource?: string;
  emb3d?: { id: string; summary: string }[];
  task: string;
  /** The weakness behind it, if there is one (MITRE CWE id and name). */
  cwe: { id: string; name: string }[];
  /** How the designer closes it, our words. */
  fix: string;
  questions: HackQuestion[];
}

export type HackLesson = HackMeta & HackContent;

const INFO_001 = { id: 'ISTG-INT[UART]-INFO-001', title: 'UART Interface and Baud Rate Identification' };
const INFO_002 = { id: 'ISTG-INT[UART]-INFO-002', title: 'Disclosure of Sensitive Data in Serial Output' };
const AUTHZ_001 = { id: 'ISTG-INT[UART]-AUTHZ-001', title: 'Unauthenticated Access to Serial Console' };
const AUTHZ_002 = { id: 'ISTG-INT[UART]-AUTHZ-002', title: 'Bootloader Interrupt via Serial Console' };
const INPV_001 = { id: 'ISTG-INT[UART]-INPV-001', title: 'Command Injection via Serial Interface' };
const ISTG_CHAPTERS = 'https://github.com/OWASP/owasp-istg/blob/main/src/03_test_cases';
const BOOT_CASE = { ...AUTHZ_002, url: ISTG_SOURCE.url + '#bootloader-interrupt-via-serial-console-istg-intuart-authz-002' };
const MEM_IMAGE = {
  id: 'ISTG-MEM-INFO-001', title: 'Disclosure of Source Code and Binaries',
  url: ISTG_CHAPTERS + '/memory/README.md#disclosure-of-source-code-and-binaries-istg-mem-info-001',
};
const MEM_SECRETS = {
  id: 'ISTG-MEM-SCRT-001', title: 'Unencrypted Storage of Secrets',
  url: ISTG_CHAPTERS + '/memory/README.md#unencrypted-storage-of-secrets-istg-mem-scrt-001',
};
const FW_SECRETS = {
  id: 'ISTG-FW-SCRT-003', title: 'Usage of Hardcoded Secrets',
  url: ISTG_CHAPTERS + '/firmware/README.md#usage-of-hardcoded-secrets-istg-fw-scrt-003',
};

const CAPTURE_RESET = tk('Switch to Inspect to use BOOT and RESET. Tap BOOT to hold it, tap RESET twice, then tap BOOT to release it. The UART leads stay connected.');
const PA34 = { physical: 'PA-3 – PA-4', auth: 'AA-1' };

const REM_INFO_001 = 'While the identification of UART interface parameters is not a vulnerability in itself, it is a prerequisite for further attacks. Manufacturers should depopulate UART headers and test point pads in production hardware and avoid silkscreen labeling that identifies debug interfaces. These measures increase the effort required for an attacker to locate and connect to the interface.';
const REM_AUTHZ_001 = 'Serial console access must require authentication in production firmware. If a console is required for manufacturing or support purposes, strong authentication must be enforced and access must be logged. Where no operational requirement exists, the UART console should be disabled in production firmware (e.g., by redirecting the kernel console to /dev/null and removing interactive shell spawning from init). Physical removal or depopulation of UART headers and test point pads prior to shipping provides the strongest protection.';

export const CONTENT: HackContent[] = [
  {
    scenario: 'hh-uart-pins',
    cases: [INFO_001],
    access: PA34,
    objectives: [
      tk('Find a UART\'s ground, supply, TX and RX pins on an unlabelled header with a multimeter and a scope.'),
      tk('Say why TX idles high, and what that looks like on a meter and on a scope.'),
    ],
    points: [
      tk('UART uses two signal lines and a shared ground: TX (the device transmits) and RX (it receives). There is no clock line: both ends agree on the bit rate in advance.'),
      tk('Look for it near the processor: 3 or 4 pins in a row, an unpopulated header, test points, labels like TX, RX, J1 or CON1.'),
      tk('Power off, Ω range: the ground pin has continuity (about 0 Ω) to the ground of the board\'s power input.'),
      tk('Power on, V range: the supply pin holds a steady 3.3 V (or 5 V).'),
      tk('TX idles high, at the supply voltage, when no data is sent. While the device boots it sends: on a scope the line jumps between the rails; a meter averages it and dips for a moment.'),
      tk('RX is an input. Many boards pull it up with a resistor so it idles high too, but it never moves on its own.'),
      tk('The header\'s ground goes to the adapter\'s ground. Never connect the device\'s supply pin to the adapter\'s supply.'),
    ],
    numbers: [
      { label: tk('Logic level of most modern devices'), value: '3.3 V' },
      { label: tk('Older and 5 V parts'), value: '5 V' },
      { label: tk('Ground to ground'), value: tk('about 0 Ω') },
    ],
    original: [
      'Before interacting with a UART interface, the physical pin locations and communication parameters must be identified. UART interfaces on IoT devices are commonly exposed as through-hole headers, surface-mount test points, or unpopulated pads on the PCB. The TX line can be identified by its idle-high state (held at VCC — typically 3.3V on modern IoT devices — when no data is being transmitted). The baud rate must be determined to decode serial output correctly; connecting at the wrong baud rate produces garbled output.',
      'The PCB must be inspected for UART indicators including silkscreen labels (TX, RX, GND, UART, J1, CON1), unpopulated header pads, or test points near the main SoC or processor.',
      'A multimeter must be used to identify the GND pin (continuity to device ground plane) and any VCC pin (static DC voltage). The TX pin can be identified by its idle-high voltage (approximately 3.3V or 5V) relative to GND.',
      'An oscilloscope or logic analyzer should be used to confirm UART activity on suspected TX pins by observing digital transitions during device boot.',
    ],
    remediation: REM_INFO_001,
    task: tk('Name the four pins of J2 (pin 1 is the square pad, at the top) and enter them in the lesson card.'),
    cwe: [],
    fix: tk('Leave the header off production boards, remove the pads if possible, and do not print TX / RX / GND next to them. It slows an attacker down; it does not stop one.'),
    questions: [
      { q: tk('Two pins both read 3.3 V with the power on. How do you tell the supply pin from TX?'), a: tk('TX moves while the device boots (a scope shows the bits, a meter dips); the supply stays steady. Without a scope, power off: on this board the Ω range from the supply pin to RX reads the 10 kΩ pull-up, from TX to RX nothing.') },
      { q: tk('Why does RX read 3.3 V although nothing drives it?'), a: tk('A pull-up resistor (here R3, 10 kΩ) holds the input high so noise does not look like a start bit.') },
    ],
  },
  {
    scenario: 'hh-baud',
    cases: [INFO_001],
    access: PA34,
    objectives: [
      tk('Measure one bit on a UART line and work out the baud rate from it.'),
      tk('Recognise a wrong baud rate in a terminal, and a device that changes rate during boot.'),
    ],
    points: [
      tk('A UART frame is a start bit (low), 8 data bits (least significant first) and a stop bit (high): 10 bits per byte, "8N1".'),
      tk('The baud rate is bits per second. One bit lasts 1 / baud: at 115 200 Bd that is 8.68 µs.'),
      tk('The shortest pulse on a busy TX line is one bit. Measure it on the scope, take the reciprocal, round to the nearest standard rate.'),
      tk('At the wrong rate the terminal shows garbage, never silence: the receiver samples the bits at the wrong moments.'),
      tk('A device can switch rates: the ESP32-C3\'s ROM prints at 115 200 Bd, the application uses whatever its firmware sets.'),
      tk('Standard rates to try: 115 200, 57 600, 38 400, 19 200, 9600.'),
    ],
    numbers: [
      { label: '115 200 Bd', value: '8.68 µs / bit' },
      { label: '57 600 Bd', value: '17.36 µs / bit' },
      { label: '38 400 Bd', value: '26.04 µs / bit' },
      { label: '19 200 Bd', value: '52.08 µs / bit' },
      { label: '9600 Bd', value: '104.17 µs / bit' },
    ],
    original: [
      'The baud rate must be determined using one of the following methods:',
      'Automated: JTAGulator or a logic analyzer with protocol auto-detection (e.g., sigrok/Pulseview).',
      'Semi-automated: baudrate.py connected to a logic capture device.',
      'Manual: Measuring the duration of the shortest pulse on the TX line with an oscilloscope; the baud rate equals the reciprocal of the bit period (e.g., 8.68 µs per bit = 115200 baud).',
      'Common baud rates to test if automated detection is unavailable: 115200, 57600, 38400, 19200, 9600.',
    ],
    remediation: REM_INFO_001,
    task: tk('Measure the application\'s bit time on TX, set the adapter to that rate, and read the factory test token it prints. Enter it in the lesson card.'),
    cwe: [],
    fix: tk('A non-standard rate is not a protection: one scope measurement finds it. Turning the output off is.'),
    questions: [
      { q: tk('The shortest pulse is 52 µs. Which rate?'), a: tk('1 / 52 µs ≈ 19 230: 19 200 Bd.') },
      { q: tk('The first lines read fine and then turn into garbage. What happened?'), a: tk('The device changed its baud rate (here the ROM at 115 200, the application slower). Measure again on the later part.') },
    ],
  },
  {
    scenario: 'hh-adapter',
    cases: [INFO_001, AUTHZ_001],
    access: PA34,
    objectives: [
      tk('Wire a USB-UART adapter to a device: crossed TX / RX, common ground, no supply.'),
      tk('Match the adapter\'s logic level to the device before connecting its TXD.'),
    ],
    points: [
      tk('Cross the lines: the adapter\'s RXD listens to the device\'s TX, the adapter\'s TXD talks to the device\'s RX.'),
      tk('Ground first. Without a common ground the two ends do not agree on what "low" is.'),
      tk('Do not connect the adapter\'s VCC to a board that has its own supply: two supplies fight.'),
      tk('Match the level: most adapters switch between 5 V and 3.3 V. The ESP32-C3\'s pins are 3.3 V parts (supply at most 3.6 V).'),
      tk('A 5 V output on a 3.3 V input drives current through the pin\'s protection (clamp) diode into the 3.3 V rail. Enough of it destroys the pin, and with the board off it can even power the chip through its pin.'),
      tk('Terminal settings: the baud rate, 8 data bits, no parity, 1 stop bit (8N1).'),
    ],
    numbers: [
      { label: tk('ESP32-C3 supply (VDD33)'), value: '3.0 – 3.6 V' },
      { label: tk('Input high (VIH)'), value: '0.75 × VDD = 2.5 V' },
      { label: tk('Frame'), value: '8N1' },
    ],
    original: [
      'A USB-UART adapter (e.g., based on FT232RL, CP2102, or CH340G) must be connected to the device at the identified baud rate. The adapter voltage must match the device\'s logic level (typically 3.3V for modern IoT devices).',
      'A serial terminal (e.g., minicom, screen, picocom) must be opened at the correct baud rate and settings (typically 8N1: 8 data bits, no parity, 1 stop bit).',
      'The logic voltage level of the UART interface must be confirmed (3.3V or 5V) before connecting a USB-UART adapter to avoid damaging the device.',
    ],
    remediation: REM_AUTHZ_001,
    task: tk('Set the adapter to 3.3 V, clip GND, RXD and TXD to the right pins, then press Enter in the terminal. The service console prints a diagnostic code: enter it in the lesson card.'),
    cwe: [],
    fix: tk('For the tester: check the level before every connection. For the designer: a series resistor (100 Ω–1 kΩ) on a debug RX line limits the current a wrong adapter can push in.'),
    questions: [
      { q: tk('The terminal shows the boot log, but nothing you type arrives. What do you check?'), a: tk('The adapter\'s TXD: it must be on the device\'s RX (crossed), at the same baud rate, with grounds joined.') },
      { q: tk('Why is a 5 V adapter dangerous on a 3.3 V pin even when the board is off?'), a: tk('Current flows through the input\'s clamp diode into the 3.3 V rail and can power the chip (and anything else on the rail) through its pin, beyond what the pin is rated for.') },
    ],
  },
  {
    scenario: 'hh-boot-log',
    cases: [INFO_002],
    access: PA34,
    objectives: [
      tk('Capture a device\'s complete boot output from power-on.'),
      tk('Read a boot log for what helps an attacker: versions, addresses, networks, secrets.'),
    ],
    points: [
      tk('Connect and listen before you power the device: the most talkative part of a boot is the first second.'),
      tk('Versions and build dates point to known vulnerabilities; partition tables and addresses show the memory layout; MAC addresses, SSIDs and host names map the ecosystem.'),
      tk('Debug builds often print their configuration: passwords, tokens and keys in plain text.'),
      tk('ESP-IDF log lines start with a level (E, W, I, D, V), the milliseconds since boot and a tag: D lines are debug output and should not be in a production build.'),
    ],
    numbers: [
      { label: tk('ESP-IDF log levels'), value: 'E W I D V' },
      { label: tk('ROM output rate (ESP32-C3)'), value: '115 200 Bd' },
    ],
    original: [
      'IoT devices commonly output diagnostic and debug information over the UART serial interface during boot and normal operation. This output frequently contains sensitive data that should not be accessible in production devices, including firmware version strings and build timestamps (enabling targeted exploitation of known vulnerabilities), credentials and API keys, cryptographic key material, MAC addresses and internal network configuration, memory addresses and kernel symbols (facilitating memory corruption exploitation), and filesystem paths.',
      'Based on ISTG-INT[UART]-INFO-001, a serial terminal must be connected and capturing output before device power-on.',
      'The full boot sequence output must be captured and inspected for sensitive data including: firmware version strings, build dates, and compiler information; bootloader environment variables printed during boot; kernel messages referencing memory addresses, loaded modules, or mount points; credentials, API tokens, or cryptographic key material printed in plaintext; MAC addresses, IP addresses, or network interface configuration; WiFi SSIDs, passwords, or provisioning data.',
    ],
    remediation: 'Serial output in production firmware must be reduced to the minimum required for device operation. Debug and verbose logging levels must be disabled at compile time for production builds. Credentials, keys, and sensitive configuration data must never be printed to any interface including the serial console. Firmware version information, if required for diagnostics, should not be printed in a format that directly maps to known vulnerability databases.',
    task: tk('Capture the boot from power-on and find the cloud token in it. Enter it in the lesson card.'),
    cwe: [{ id: 'CWE-532', name: 'Insertion of Sensitive Information into Log File' }, { id: 'CWE-200', name: 'Exposure of Sensitive Information to an Unauthorized Actor' }],
    fix: tk('Build production firmware with the log level at warnings (ESP-IDF: CONFIG_LOG_DEFAULT_LEVEL), never log secrets at any level, and turn the ROM\'s own messages off where the chip allows it (on the ESP32-C3 an eFuse silences the ROM log).'),
    questions: [
      { q: tk('Name three things in this boot log, besides the token, that help an attacker.'), a: tk('Any three of: the firmware version and build date, the ESP-IDF version, the partition table (flash layout), the Wi-Fi SSID and password, the MAC address, the cloud host and port.') },
      { q: tk('Why connect before power-on?'), a: tk('The bootloader and the start-up code print once, in the first second; a terminal opened later misses them.') },
    ],
  },
  {
    scenario: 'hh-root-shell',
    cases: [AUTHZ_001],
    access: PA34,
    objectives: [
      tk('Recognise an unauthenticated console and find out what privileges it gives.'),
      tk('Explore a device\'s files from its console.'),
    ],
    points: [
      tk('Many devices drop straight into a shell on the serial console, often as root, without asking for a password.'),
      tk('First find out who you are (id) and what the system is (uname), then look around (ls, cat).'),
      tk('Root on the console means the whole device: configuration, keys, and the ability to change the firmware.'),
      tk('Write down the privilege level you got: it is the finding.'),
    ],
    numbers: [],
    original: [
      'Many IoT devices expose a UART serial console that drops directly to a privileged shell — often root — without requiring any authentication. This allows any individual with physical access to the UART interface to gain full control of the operating system, read and modify the filesystem, extract credentials and keys, and install persistent backdoors. This is one of the most frequently encountered vulnerabilities in IoT hardware security assessments and continues to affect devices across consumer, industrial, and carrier-grade product categories.',
      'It must be determined whether the serial console provides a shell or login prompt upon device boot and during normal operation.',
      'The privilege level of any accessible shell must be documented.',
    ],
    remediation: REM_AUTHZ_001,
    task: tk('Find out which user the console runs as, then find the factory secret in the root user\'s home directory. Enter it in the lesson card.'),
    cwe: [{ id: 'CWE-306', name: 'Missing Authentication for Critical Function' }, { id: 'CWE-1191', name: 'On-Chip Debug and Test Interface With Improper Access Control' }],
    fix: tk('No interactive shell on the serial port in production; if service needs one, a strong per-device password, logged access, and the header removed.'),
    questions: [
      { q: tk('id prints uid=0(root). What does that mean for the device?'), a: tk('The console runs as the most privileged user: everything on the device can be read and changed.') },
      { q: tk('/etc/passwd shows root with an empty password field. What does that tell you?'), a: tk('root needs no password at all: any login prompt elsewhere (network, console) would also let root in.') },
    ],
  },
  {
    scenario: 'hh-autoboot',
    cases: [AUTHZ_002],
    access: PA34,
    objectives: [
      tk('Stop a bootloader\'s autoboot countdown from the serial console.'),
      tk('Read a bootloader\'s environment for credentials and boot settings.'),
    ],
    points: [
      tk('Bootloaders such as U-Boot count down a few seconds before they start the system, and stop if a key arrives: Ctrl+C, space or any key.'),
      tk('The bootloader runs before any login: from its prompt you can read the environment (printenv), change the boot arguments, read and write memory.'),
      tk('Environment variables often hold boot commands, partition layouts, and sometimes passwords.'),
      tk('A login on the console does not help if the bootloader before it is open.'),
    ],
    numbers: [
      { label: tk('This board\'s autoboot window'), value: '3 s' },
      { label: tk('Secure setting (U-Boot)'), value: 'CONFIG_BOOTDELAY=0' },
    ],
    original: [
      'Many IoT devices use bootloaders such as U-Boot that can be interrupted via the UART serial console during the boot sequence. If no interrupt protection is in place, an attacker can halt the boot process and access the bootloader prompt within the first few seconds of power-on. From the bootloader prompt, an attacker can enumerate flash layout and environment variables, modify kernel boot arguments, load and execute arbitrary code, and dump or overwrite flash memory — effectively bypassing all operating system-level access controls.',
      'During the boot sequence, interrupt signals must be sent (commonly Ctrl+C, spacebar, or a device-specific key combination) within the bootloader\'s autoboot window to attempt to halt the boot process.',
      'Environment variables must be inspected (e.g., printenv in U-Boot) for sensitive data including credentials, boot commands, and partition layouts.',
    ],
    remediation: 'The bootloader autoboot delay should be set to zero (CONFIG_BOOTDELAY=0 in U-Boot) to eliminate the interrupt window in production builds. If bootloader access is required for manufacturing, password authentication should be enforced using CONFIG_AUTOBOOT_KEYED_CTRLC or HMAC-based protection via CONFIG_AUTOBOOT_ENCRYPTION (U-Boot v2023+). Dangerous commands such as md, mw, go, loady, and loadx should be removed from production bootloader builds to prevent arbitrary code and firmware loading. Verified boot must be enabled using CONFIG_FIT_SIGNATURE to cryptographically verify FIT images before execution, preventing unsigned firmware from being loaded via the bootloader. Secure boot should additionally be implemented at the SoC level to verify the bootloader itself before execution.',
    task: tk('Stop the countdown, read the environment, boot on and log in as root with the password you found. The password is the flag: enter it in the lesson card.'),
    cwe: [{ id: 'CWE-306', name: 'Missing Authentication for Critical Function' }, { id: 'CWE-798', name: 'Use of Hard-coded Credentials' }],
    fix: tk('Autoboot delay 0 in production, a password or key on the bootloader prompt if the factory needs it, no secrets in the environment, and verified boot.'),
    questions: [
      { q: tk('The console asks for a password. Why is the device still open?'), a: tk('The bootloader runs first and stops on any key; its prompt needs no login and its environment holds the console password.') },
      { q: tk('Which U-Boot setting removes the window?'), a: tk('CONFIG_BOOTDELAY=0 (bootdelay=0).') },
    ],
  },
  {
    scenario: 'hh-injection',
    cases: [INPV_001],
    access: { physical: 'PA-3 – PA-4', auth: 'AA-1 – AA-2' },
    objectives: [
      tk('Escape a restricted console through a command that passes its argument to a shell.'),
      tk('Name the shell characters that start a new command.'),
    ],
    points: [
      tk('A restricted CLI offers a few commands. If one of them builds a shell command from your text ("ping " + host) and runs it, the shell reads your text too.'),
      tk('In a POSIX shell ; ends one command and starts the next; && and || run the next one depending on the first; | pipes; `…` and $(…) run a command inside another.'),
      tk('Try them on every argument a console passes on: host names, file names, Wi-Fi names.'),
      tk('Document what the injected command runs as: here, root.'),
    ],
    numbers: [
      { label: tk('Separators to try'), value: '; | && || ` $( )' },
    ],
    original: [
      'If a UART serial console accepts commands without proper input validation, an attacker may be able to inject operating system commands, manipulate bootloader environment variables, or trigger unintended device behavior. This is particularly relevant in restricted shell environments or custom command interfaces where filtering is implemented but may be bypassable, as well as in bootloader environments where environment variable expansion may lead to unintended command execution.',
      'If a full shell is accessible, standard OS command injection techniques must be tested including shell metacharacters (;, |, &&, `, $()), path traversal, and environment variable manipulation.',
      'If a restricted shell or custom command interface is accessible, it must be assessed whether the command set can be escaped or bypassed to execute arbitrary commands.',
    ],
    remediation: 'Serial console command interfaces must validate and sanitize all input before processing. Restricted shell environments must be hardened against escape techniques. Bootloader environment variables that influence the boot process must be set as read-only in production builds. Where a serial console is not required in production, it must be disabled entirely in firmware rather than relying on input filtering as the sole protection.',
    task: tk('Make ping run a command of yours, find the factory secret in /root and read it. Enter it in the lesson card.'),
    cwe: [{ id: 'CWE-78', name: 'Improper Neutralization of Special Elements used in an OS Command (\'OS Command Injection\')' }],
    fix: tk('Never build a shell command from input: call the function directly (here, the ping code with the host as a parameter), accept only what is valid (a host name or an IP address), and run the CLI as an unprivileged user.'),
    questions: [
      { q: tk('Why does "ping 1.1.1.1; id" print the output of id?'), a: tk('The firmware runs "sh -c \'ping 1.1.1.1; id\'": the shell sees two commands and runs both.') },
      { q: tk('Would a filter that removes ";" fix it?'), a: tk('No: |, &&, ||, backticks, $( ) and new lines do the same. Do not pass input to a shell at all.') },
    ],
  },
  {
    scenario: 'hh-download-mode',
    cases: [BOOT_CASE],
    access: { physical: 'PA-4', auth: 'AA-1' },
    objectives: [
      tk('Distinguish a normal boot from ROM download mode in the serial log.'),
      tk('Explain when the device samples the BOOT pin.'),
    ],
    points: [
      CAPTURE_RESET,
      tk('The serial log comes from the chip. The verification flag comes from the training bench.'),
    ],
    numbers: [{ label: tk('Adapter settings'), value: '3.3 V · 115200 Bd' }],
    original: ['It must be determined whether the bootloader requires authentication to access its prompt or execute privileged commands.'],
    remediation: 'Secure boot should additionally be implemented at the SoC level to verify the bootloader itself before execution.',
    quoteSource: BOOT_CASE.url,
    task: tk('Wire all three UART leads, enter download mode, and choose Verify download mode. Submit the flag the bench reveals.'),
    cwe: [{ id: 'CWE-1191', name: 'On-Chip Debug and Test Interface With Improper Access Control' }],
    emb3d: [{ id: 'TID-201', summary: tk('Review the bootloader and its recovery paths as part of the production security policy.') }],
    fix: tk('Restrict production access to recovery functions and verify the boot chain. Use the platform’s separate protections for flash confidentiality.'),
    questions: [
      { q: tk('Why does BOOT alone leave the application running?'), a: tk('The chip reads the boot strap as it comes out of reset.') },
      { q: tk('Does the download banner prove that flash can be read?'), a: tk('No. It identifies the startup mode. Readback policy is a separate control.') },
    ],
  },
  {
    scenario: 'hh-flash-capture',
    cases: [BOOT_CASE, MEM_IMAGE],
    access: { physical: 'PA-4', auth: 'AA-1' },
    objectives: [
      tk('Locate the factory application using the partition table.'),
      tk('Identify the application from its decoded header.'),
    ],
    points: [
      CAPTURE_RESET,
      tk('The partition table locates each region. The application header identifies the build stored there.'),
    ],
    numbers: [{ label: tk('Partition table offset'), value: '0x8000' }, { label: tk('Adapter settings'), value: '3.3 V · 115200 Bd' }],
    original: ['It must be checked if uncompiled source code can be identified within the device memory.'],
    remediation: 'Since it is not possible to prevent reverse-engineering completely, measures to restrict access to the device memory in general should be implemented to reduce the attack surface.',
    quoteSource: MEM_IMAGE.url,
    task: tk('Capture the training flash, select the factory application, and submit its project name as the flag.'),
    cwe: [{ id: 'CWE-1191', name: 'On-Chip Debug and Test Interface With Improper Access Control' }],
    emb3d: [{ id: 'TID-115', summary: tk('An exposed hardware port can disclose firmware or device data.') }],
    fix: tk('Restrict firmware readback in production and protect firmware confidentiality separately from boot integrity.'),
    questions: [
      { q: tk('Where did the viewer get the factory application’s offset?'), a: tk('It decoded the partition table from the captured bytes.') },
      { q: tk('Does the partition table checksum keep its contents private?'), a: tk('No. It helps detect corruption. The entries are still readable.') },
    ],
  },
  {
    scenario: 'hh-flash-secrets',
    cases: [MEM_SECRETS, FW_SECRETS],
    access: { physical: 'PA-4', auth: 'AA-1' },
    objectives: [
      tk('Find a plaintext Wi-Fi credential in the decoded NVS records.'),
      tk('Recognize a hardcoded test key in the application’s printable strings.'),
    ],
    points: [
      CAPTURE_RESET,
      tk('NVS stands for non-volatile storage. It can hold settings that survive a power cycle.'),
      tk('A build can expose a secret in its own strings even if the settings partition is protected.'),
    ],
    numbers: [{ label: tk('Adapter settings'), value: '3.3 V · 115200 Bd' }],
    original: ['By searching the contents of the device memory, it must be determined whether it includes secrets in plaintext form.'],
    remediation: 'Secrets should not be hard-coded into the source code.',
    quoteSource: MEM_SECRETS.url,
    remediationSource: FW_SECRETS.url,
    task: tk('In the training capture, inspect the factory image’s printable strings and the decoded NVS records. Submit the Wi-Fi password as the flag.'),
    cwe: [
      { id: 'CWE-312', name: 'Cleartext Storage of Sensitive Information' },
      { id: 'CWE-798', name: 'Use of Hard-coded Credentials' },
    ],
    emb3d: [{ id: 'TID-108', summary: tk('A copy of non-volatile storage can expose any secrets left in plaintext.') }],
    fix: tk('Use protected storage for provisioned secrets, issue a separate credential per device, and keep shared keys out of firmware builds.'),
    questions: [
      { q: tk('What is the difference between the two exposed credentials?'), a: tk('The Wi-Fi password is a saved setting. The test API key is part of the application build.') },
      { q: tk('Would encrypting NVS also hide the key in the application?'), a: tk('No. Remove the hardcoded key and provision credentials through protected storage.') },
    ],
  },
];

export function hackLessonFor(scenarioId: string): HackLesson | undefined {
  const m = HACK_META.find((x) => x.scenario === scenarioId);
  const c = CONTENT.find((x) => x.scenario === scenarioId);
  return m && c ? { ...m, ...c } : undefined;
}
