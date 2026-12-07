import { parseNvs, parsePartitionTable, readAppHeader } from '../device/flash';
import { t } from '../i18n';

type Esc = (s: string) => string;

const TABLE_BYTES = 0x1000;
const HEX_PAGE = 128;
const hex = (n: number, width: number) => n.toString(16).padStart(width, '0');

export function flashPartitions(bytes: Uint8Array, tableOffset: number) {
  const table = parsePartitionTable(bytes.subarray(tableOffset, tableOffset + TABLE_BYTES));
  if (table.error || !table.md5ok || !table.parts.length) return null;
  if (table.parts.some(({ offset, size }) => !size || offset + size > bytes.length)) return null;
  return table.parts;
}

/** Reads the captured bytes and lets the player browse one region at a time. */
export function mountFlashViewer(host: HTMLElement, bytes: Uint8Array, tableOffset: number, esc: Esc, phone: boolean): void {
  const dialog = document.createElement('dialog');
  dialog.className = 'modal flash-dialog';
  dialog.setAttribute('aria-labelledby', 'flash-heading');
  dialog.innerHTML = `<div class="modal-head">
    <h2 id="flash-heading">${t('Flash image')}</h2>
    <form method="dialog"><button class="btn sm" data-flash-close autofocus>${t('Close')}</button></form>
  </div><div class="flash-viewer"></div>`;
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  const root = dialog.querySelector<HTMLElement>('.flash-viewer')!;
  const parts = flashPartitions(bytes, tableOffset);
  if (!parts) {
    root.innerHTML = `<p>${t('The flash image has an invalid partition table.')}</p>`;
    host.append(dialog);
    dialog.showModal();
    return;
  }
  root.innerHTML = `
    <label class="row wrap">${t('Image region')}
      <select data-flash-region>
        <option value="-1">${t('Partition table')} · 0x${hex(tableOffset, 4)}</option>
        ${parts.map((p, i) => `<option value="${i}">${esc(p.name)} · 0x${hex(p.offset, 4)}</option>`).join('')}
      </select>
    </label>
    <div data-flash-decoded></div>
    <details>
      <summary>${t('Printable strings')}</summary>
      <pre class="flash-bytes" data-flash-strings></pre>
    </details>
    <details>
      <summary>${t('Hex bytes')}</summary>
      <div class="row wrap">
        <button type="button" class="btn sm" data-hex-prev>${t('Previous')}</button>
        <button type="button" class="btn sm" data-hex-next>${t('Next')}</button>
      </div>
      <pre class="flash-bytes" data-flash-hex></pre>
    </details>`;
  const region = root.querySelector<HTMLSelectElement>('[data-flash-region]')!;
  const decoded = root.querySelector<HTMLElement>('[data-flash-decoded]')!;
  const strings = root.querySelector<HTMLElement>('[data-flash-strings]')!;
  const output = root.querySelector<HTMLElement>('[data-flash-hex]')!;
  const prev = root.querySelector<HTMLButtonElement>('[data-hex-prev]')!;
  const next = root.querySelector<HTMLButtonElement>('[data-hex-next]')!;
  let offset = tableOffset, data = bytes.subarray(tableOffset, tableOffset + TABLE_BYTES), page = 0;
  const bytesPerLine = phone ? 8 : 16;
  const paintHex = () => {
    const rows: string[] = [];
    for (let i = page; i < Math.min(page + HEX_PAGE, data.length); i += bytesPerLine) {
      rows.push(hex(offset + i, 6) + '  ' + Array.from(data.subarray(i, i + bytesPerLine), (b) => hex(b, 2)).join(' '));
    }
    output.textContent = rows.join('\n');
    prev.disabled = page === 0;
    next.disabled = page + HEX_PAGE >= data.length;
  };
  const paint = () => {
    const part = parts[Number(region.value)];
    offset = part?.offset ?? tableOffset;
    data = bytes.subarray(offset, offset + (part?.size ?? TABLE_BYTES));
    page = 0;
    if (!part) {
      decoded.innerHTML = `<ul class="mono">${parts.map((p) => `<li>${esc(p.name)} · 0x${hex(p.offset, 4)} · 0x${hex(p.size, 4)} B</li>`).join('')}</ul>`;
    } else if (part.type === 'app') {
      const header = readAppHeader(data);
      decoded.innerHTML = header?.checksumOk
        ? `<dl><dt>${t('Project name')}</dt><dd class="mono">${esc(header.project)}</dd><dt>${t('Firmware version')}</dt><dd class="mono">${esc(header.version)}</dd></dl>`
        : `<p>${t('The application image is invalid.')}</p>`;
    } else if (part.subtype === 'nvs') {
      const nvs = parseNvs(data);
      decoded.innerHTML = nvs.pages.some((p) => !p.crcOk) || nvs.entries.some((e) => !e.crcOk)
        ? `<p>${t('The NVS checksum failed.')}</p>`
        : `<dl>${nvs.entries.filter((e) => e.ns).map((e) => `<dt class="mono">${esc(e.ns)}/${esc(e.key)}</dt><dd class="mono">${esc(String(e.value))}</dd>`).join('')}</dl>`;
    } else decoded.textContent = '';
    strings.textContent = new TextDecoder('latin1').decode(data).match(/[ -~]{4,}/g)?.join('\n') ?? t('No printable strings.');
    paintHex();
  };
  region.addEventListener('change', paint);
  prev.addEventListener('click', () => { page -= HEX_PAGE; paintHex(); });
  next.addEventListener('click', () => { page += HEX_PAGE; paintHex(); });
  paint();
  host.append(dialog);
  dialog.showModal();
}
