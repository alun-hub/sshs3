// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { findAdjacentElement, navigateInOverlay } from '../../src/renderer/src/lib/spatialNavigation';

function makeElement(
  tag: string,
  id: string,
  rect: { left: number; top: number; width: number; height: number }
): HTMLElement {
  const el = document.createElement(tag);
  el.id = id;
  el.getBoundingClientRect = () => ({
    ...rect,
    right: rect.left + rect.width,
    bottom: rect.top + rect.height,
    x: rect.left,
    y: rect.top,
    toJSON: () => {},
  });
  return el;
}

describe('spatial navigation across mixed multi-column and full-width rows (B11)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('steps down and up through col-span-2 rows (including padded TagInput) without skipping them', () => {
    // Geometry mirrors SSHProfileForm at 1200x800: 2-col row -> padded Tags -> System -> 3-col row -> 2-col row -> full-width select
    const profileName = makeElement('input', 'profile-name', { left: 169, top: 193, width: 422, height: 36 });
    const groupFolder = makeElement('input', 'group-folder', { left: 603, top: 193, width: 422, height: 36 });
    const tagsInput = makeElement('input', 'tags', { left: 178, top: 263, width: 838, height: 36 });
    const systemInput = makeElement('input', 'system', { left: 169, top: 331, width: 856, height: 36 });
    const hostname = makeElement('input', 'hostname', { left: 169, top: 399, width: 378, height: 36 });
    const port = makeElement('input', 'port', { left: 557, top: 399, width: 80, height: 36 });
    const username = makeElement('input', 'username', { left: 647, top: 399, width: 378, height: 36 });
    const sftpPath = makeElement('input', 'sftp-path', { left: 169, top: 469, width: 422, height: 36 });
    const jumpHost = makeElement('select', 'jump-host', { left: 603, top: 469, width: 422, height: 36 });
    const auth = makeElement('select', 'auth', { left: 169, top: 540, width: 856, height: 36 });

    const all = [profileName, groupFolder, tagsInput, systemInput, hostname, port, username, sftpPath, jumpHost, auth];

    // Moving down from left column enters Tags -> System -> Hostname -> Initial SFTP Path -> Authentication
    expect(findAdjacentElement(all, profileName, 'down')).toBe(tagsInput);
    expect(findAdjacentElement(all, tagsInput, 'down')).toBe(systemInput);
    expect(findAdjacentElement(all, systemInput, 'down')).toBe(hostname);
    expect(findAdjacentElement(all, hostname, 'down')).toBe(sftpPath);
    expect(findAdjacentElement(all, sftpPath, 'down')).toBe(auth);

    // Moving down from right column also enters Tags instead of jumping to Username
    expect(findAdjacentElement(all, groupFolder, 'down')).toBe(tagsInput);

    // Moving up retraces through full-width rows without skipping them
    expect(findAdjacentElement(all, auth, 'up')).toBe(sftpPath);
    expect(findAdjacentElement(all, sftpPath, 'up')).toBe(hostname);
    expect(findAdjacentElement(all, hostname, 'up')).toBe(systemInput);
    expect(findAdjacentElement(all, username, 'up')).toBe(systemInput);
    expect(findAdjacentElement(all, systemInput, 'up')).toBe(tagsInput);
    expect(findAdjacentElement(all, tagsInput, 'up')).toBe(profileName);
  });

  it('steps out of a full-width row into an adjacent 2-column row instead of jumping to a lower full-width row', () => {
    const topWide = makeElement('input', 'top-wide', { left: 169, top: 100, width: 856, height: 36 });
    const leftCol = makeElement('input', 'left-col', { left: 169, top: 168, width: 422, height: 36 });
    const rightCol = makeElement('input', 'right-col', { left: 603, top: 168, width: 422, height: 36 });
    const bottomWide = makeElement('select', 'bottom-wide', { left: 169, top: 236, width: 856, height: 36 });
    const all = [topWide, leftCol, rightCol, bottomWide];

    expect(findAdjacentElement(all, topWide, 'down')).toBe(leftCol);
    expect(findAdjacentElement(all, bottomWide, 'up')).toBe(leftCol);
  });

  it('reaches a left-aligned checkbox between two full-width controls in both directions', () => {
    const password = makeElement('input', 'password', { left: 169, top: 611, width: 856, height: 36 });
    const proxyCheckbox = makeElement('input', 'proxy-cb', { left: 180, top: 675, width: 16, height: 16 });
    const advancedBtn = makeElement('button', 'advanced-btn', { left: 170, top: 715, width: 854, height: 40 });
    const all = [password, proxyCheckbox, advancedBtn];

    expect(findAdjacentElement(all, password, 'down')).toBe(proxyCheckbox);
    expect(findAdjacentElement(all, proxyCheckbox, 'down')).toBe(advancedBtn);
    expect(findAdjacentElement(all, advancedBtn, 'up')).toBe(proxyCheckbox);
    expect(findAdjacentElement(all, proxyCheckbox, 'up')).toBe(password);
  });

  it('keeps an exact same-column button ahead of a slightly closer full-width wrapper on the next row', () => {
    const r1Edit = makeElement('button', 'r1-edit', { left: 890, top: 100, width: 30, height: 30 });
    const r2RowWrapper = makeElement('div', 'r2-wrapper', { left: 169, top: 146, width: 856, height: 38 });
    const r2Edit = makeElement('button', 'r2-edit', { left: 890, top: 150, width: 30, height: 30 });
    const all = [r1Edit, r2RowWrapper, r2Edit];

    expect(findAdjacentElement(all, r1Edit, 'down')).toBe(r2Edit);
  });

  it('navigates a dialog overlay down and up across mixed-width fields via navigateInOverlay', () => {
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    const name = makeElement('input', 'name', { left: 169, top: 193, width: 422, height: 36 });
    const group = makeElement('input', 'group', { left: 603, top: 193, width: 422, height: 36 });
    const tags = makeElement('input', 'tags', { left: 178, top: 263, width: 838, height: 36 });
    const host = makeElement('input', 'host', { left: 169, top: 331, width: 422, height: 36 });
    const user = makeElement('input', 'user', { left: 603, top: 331, width: 422, height: 36 });
    dialog.append(name, group, tags, host, user);
    document.body.appendChild(dialog);

    name.focus();
    expect(navigateInOverlay(dialog, 'down')).toBe(true);
    expect(document.activeElement).toBe(tags);

    expect(navigateInOverlay(dialog, 'down')).toBe(true);
    expect(document.activeElement).toBe(host);

    expect(navigateInOverlay(dialog, 'up')).toBe(true);
    expect(document.activeElement).toBe(tags);

    expect(navigateInOverlay(dialog, 'up')).toBe(true);
    expect(document.activeElement).toBe(name);
  });
});
