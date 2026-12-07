// The hardware hacking course's lessons as the bench needs them at once (title, the adapter's
// settings when the board loads). The lesson text is in ./istg.ts, loaded with the dialog.
import { tk } from '../i18n';

/** The guide the course follows, for its credit (CC BY-SA 4.0 asks for title, authors, licence and link). */
export const ISTG_SOURCE = {
  doc: 'OWASP IoT Security Testing Guide (ISTG) v1.0.1, 3.5.2 Universal Asynchronous Receiver-Transmitter (ISTG-INT[UART])',
  url: 'https://github.com/OWASP/owasp-istg/blob/main/src/03_test_cases/internal_interfaces/universal_asynchronous_receiver_transmitter.md',
  licence: 'CC BY-SA 4.0',
  licenceUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
  authors: 'the OWASP ISTG project contributors',
};

export interface HackMeta {
  scenario: string;
  title: string;
  /** The USB-UART adapter as it comes out of the drawer on this board. */
  adapter: { volts: 3.3 | 5; baud: number };
  /** The lesson only passes if the adapter never drove the board's RX pin at 5 V. */
  noOvervolt?: boolean;
}

export const HACK_META: HackMeta[] = [
  { scenario: 'hh-uart-pins', title: tk('Find the UART'), adapter: { volts: 3.3, baud: 115200 } },
  { scenario: 'hh-baud', title: tk('Baud rate'), adapter: { volts: 3.3, baud: 115200 } },
  { scenario: 'hh-adapter', title: tk('Wiring the adapter'), adapter: { volts: 5, baud: 115200 }, noOvervolt: true },
  { scenario: 'hh-boot-log', title: tk('The boot log'), adapter: { volts: 3.3, baud: 115200 } },
  { scenario: 'hh-root-shell', title: tk('An open console'), adapter: { volts: 3.3, baud: 115200 } },
  { scenario: 'hh-autoboot', title: tk('Stop the bootloader'), adapter: { volts: 3.3, baud: 115200 } },
  { scenario: 'hh-injection', title: tk('Command injection'), adapter: { volts: 3.3, baud: 115200 } },
  { scenario: 'hh-download-mode', title: tk('Recognize download mode'), adapter: { volts: 3.3, baud: 115200 } },
  { scenario: 'hh-flash-capture', title: tk('Read the flash image'), adapter: { volts: 3.3, baud: 115200 } },
  { scenario: 'hh-flash-secrets', title: tk('Secrets in the image'), adapter: { volts: 3.3, baud: 115200 } },
];

export function hackMeta(scenarioId: string): HackMeta | undefined {
  return HACK_META.find((m) => m.scenario === scenarioId);
}
