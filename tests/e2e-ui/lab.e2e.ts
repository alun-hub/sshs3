import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { DeleteObjectCommand, GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { expect, installIsolatedSshEnv, test, type LabEndpoints } from './helpers/labFixture';
import { seedSandbox, type Sandbox } from './helpers/launchApp';

function sshProfile(lab: LabEndpoints, overrides: Record<string, unknown> = {}) {
  return {
    id: 'lab-ssh-1',
    name: 'lab-ssh',
    host: lab.ssh.host,
    port: lab.ssh.port,
    username: lab.ssh.username,
    authType: 'privateKey',
    privateKeyPath: lab.ssh.privateKeyPath,
    ...overrides,
  };
}

function sshPasswordProfile(lab: LabEndpoints, overrides: Record<string, unknown> = {}) {
  return {
    id: 'lab-ssh-pw-1',
    name: 'lab-ssh',
    host: lab.ssh.host,
    port: lab.ssh.port,
    username: lab.ssh.username,
    authType: 'password',
    password: lab.ssh.password,
    ...overrides,
  };
}

function s3Profile(lab: LabEndpoints, overrides: Record<string, unknown> = {}) {
  return {
    id: 'lab-s3-1',
    name: 'lab-s3',
    endpoint: lab.s3.endpoint,
    region: lab.s3.region,
    accessKeyId: lab.s3.accessKeyId,
    secretAccessKey: lab.s3.secretAccessKey,
    forcePathStyle: true,
    initialPath: '',
    ...overrides,
  };
}

function createS3Client(lab: LabEndpoints): S3Client {
  return new S3Client({
    region: lab.s3.region,
    endpoint: lab.s3.endpoint,
    forcePathStyle: true,
    credentials: {
      accessKeyId: lab.s3.accessKeyId,
      secretAccessKey: lab.s3.secretAccessKey,
    },
  });
}

async function deleteS3Key(client: S3Client, bucket: string, key: string): Promise<void> {
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key })).catch(() => undefined);
}

function readRemoteFile(lab: LabEndpoints, sandbox: Sandbox, remotePath: string): string {
  const knownHosts = path.join(sandbox.home, '.ssh', 'known_hosts');
  const res = spawnSync(
    'ssh',
    [
      '-F',
      '/dev/null',
      '-o',
      `UserKnownHostsFile=${knownHosts}`,
      '-o',
      'GlobalKnownHostsFile=/dev/null',
      '-o',
      'StrictHostKeyChecking=yes',
      '-o',
      'IdentitiesOnly=yes',
      '-o',
      'BatchMode=yes',
      '-p',
      String(lab.ssh.port),
      '-i',
      lab.ssh.privateKeyPath,
      `${lab.ssh.username}@${lab.ssh.host}`,
      `cat -- ${remotePath}`,
    ],
    { encoding: 'utf-8' }
  );
  if (res.status !== 0) {
    throw new Error(`ssh cat ${remotePath} failed (exit ${res.status}): ${res.stderr}`);
  }
  return res.stdout;
}

test('lab SSH + TOFU: accepts unknown host and blocks rotated host key', async ({ lab, sandbox, launch }) => {
  seedSandbox(sandbox, { profiles: { ssh: [sshProfile(lab)], s3: [] } });
  const { page } = await launch(sandbox, { extraEnv: installIsolatedSshEnv(sandbox) });

  await page.getByTestId('landing-connections-btn').click();
  const dialog = page.getByRole('dialog', { name: 'Connection Manager' });
  await dialog.getByRole('button', { name: 'Connect', exact: true }).click();

  // OpenSSH terminal handles TOFU directly in xterm (never writing to the host's real ~/.ssh/known_hosts).
  const terminal = page.locator('.xterm');
  await expect(page.locator('.xterm-rows')).toContainText("can't be established");
  await terminal.click();
  await page.keyboard.type('yes');
  await page.keyboard.press('Enter');

  await expect(page.locator('.xterm-rows')).toContainText('Welcome to Alpine!');
  await page.keyboard.type('echo LAB_SSH_OK');
  await page.keyboard.press('Enter');
  await expect(page.locator('.xterm-rows > div', { hasText: /^LAB_SSH_OK$/ })).toBeVisible();

  // Close the terminal tab, rotate the container's host key, and verify reconnection warns and blocks.
  await page.keyboard.press('Control+Shift+w');
  lab.ssh.rotateHostKey();

  await page.getByTestId('landing-connections-btn').click();
  await dialog.locator('button[title="Connect (SSH Terminal)"]').click();
  await expect(page.locator('.xterm-rows')).toContainText('REMOTE HOST IDENTIFICATION HAS CHANGED');
  await expect(page.locator('.xterm-rows')).toContainText('Host key verification failed');
  await expect(page.locator('.xterm-rows')).not.toContainText('Welcome to Alpine!');
});

test('lab SFTP dual-pane: symlinks, upload, edit, conflict overwrite, rename and delete', async ({
  lab,
  sandbox,
  launch,
}) => {
  const folderName = `e2e-${Date.now()}`;
  writeFileSync(path.join(sandbox.home, 'upload.txt'), 'from local\n', 'utf-8');
  // Uses password auth because unencrypted privateKey SFTP does not start AskpassServer yet (known gap in OpenSshSftpProcess).
  seedSandbox(sandbox, { profiles: { ssh: [sshPasswordProfile(lab)], s3: [] } });
  const { page } = await launch(sandbox, { extraEnv: installIsolatedSshEnv(sandbox) });

  await page.getByTestId('landing-connections-btn').click();
  const dialog = page.getByRole('dialog', { name: 'Connection Manager' });
  await dialog.getByRole('button', { name: 'SFTP' }).click();

  const hostKeyModal = page.getByTestId('hostkey-trust-modal');
  await expect(hostKeyModal).toContainText('Unknown Host');
  await hostKeyModal.getByTestId('hostkey-trust-accept').click();

  const local = page.getByTestId('file-pane-left');
  const remote = page.getByTestId('file-pane-right');
  await expect(remote.getByRole('row', { name: /seed/ })).toBeVisible();
  await expect(local.getByRole('row', { name: /upload\.txt/ })).toBeVisible();

  // Check seeded file and symlinks (both valid and dangling).
  await remote.getByRole('row', { name: /seed/ }).dblclick();
  await expect(remote.getByRole('row', { name: /hello\.txt/ })).toBeVisible();
  await expect(remote.locator('[role="row"][data-entry-kind="file-symlink"]', { hasText: 'valid-link.txt' })).toBeVisible();
  await expect(remote.locator('[role="row"][data-entry-kind="file-symlink"]', { hasText: 'broken-link.txt' })).toBeVisible();

  // Back to /home/labuser, create an isolated test directory, and upload upload.txt.
  await remote.getByRole('button', { name: 'Up one level (Alt+Up)' }).click();
  await expect(remote.getByRole('row', { name: /seed/ })).toBeVisible();
  await remote.getByRole('button', { name: 'New Folder' }).click();
  await page.getByPlaceholder('New folder name').fill(folderName);
  await page.keyboard.press('Enter');
  await remote.getByRole('row', { name: new RegExp(folderName) }).dblclick();

  await local.getByRole('row', { name: /upload\.txt/ }).click();
  await page.keyboard.press('Control+c');
  await remote.locator('[data-file-list="true"]').focus();
  await page.keyboard.press('Control+v');
  const remoteRow = remote.getByRole('row', { name: /upload\.txt/ });
  await expect(remoteRow).toBeVisible();

  // Edit remote file in FileEditorModal and save.
  await remoteRow.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'View / Edit...' }).click();
  const editorDialog = page.getByRole('dialog', { name: 'Editing upload.txt' });
  await expect(editorDialog.locator('.cm-content')).toContainText('from local');
  await editorDialog.locator('.cm-content').click();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('edited remotely');
  await editorDialog.getByRole('button', { name: 'Save' }).click();
  await expect(editorDialog.getByText(/Saved at/)).toBeVisible();
  expect(readRemoteFile(lab, sandbox, `${folderName}/upload.txt`)).toBe('edited remotely');
  await editorDialog.getByRole('button', { name: 'Close editor' }).click();
  await expect(editorDialog).toHaveCount(0);

  // Copy again to trigger TransferConflictModal and overwrite.
  await local.getByRole('row', { name: /upload\.txt/ }).click();
  await page.keyboard.press('Control+c');
  await remote.locator('[data-file-list="true"]').focus();
  await page.keyboard.press('Control+v');
  const conflictModal = page.getByTestId('transfer-conflict-modal');
  await expect(conflictModal).toBeVisible();
  await conflictModal.getByTestId('transfer-conflict-overwrite').click();
  await expect(conflictModal).toHaveCount(0);
  await expect.poll(() => readRemoteFile(lab, sandbox, `${folderName}/upload.txt`)).toBe('from local\n');

  // Rename with F2 and delete both file and temporary folder.
  await remote.getByRole('row', { name: /upload\.txt/ }).click();
  await page.keyboard.press('F2');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('renamed.txt');
  await page.keyboard.press('Enter');
  await expect(remote.getByRole('row', { name: /renamed\.txt/ })).toBeVisible();

  await remote.getByRole('button', { name: 'Up one level (Alt+Up)' }).click();
  await remote.getByRole('row', { name: new RegExp(folderName) }).click();
  await page.keyboard.press('Delete');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(remote.getByRole('row', { name: new RegExp(folderName) })).toHaveCount(0);
});

test('lab S3 dual-pane: browse bucket, upload from local disk and delete', async ({ lab, sandbox, launch }) => {
  const fileName = `e2e-s3-${Date.now()}.txt`;
  writeFileSync(path.join(sandbox.home, fileName), 'hello s3 lab\n', 'utf-8');
  seedSandbox(sandbox, { profiles: { ssh: [], s3: [s3Profile(lab)] } });
  const s3 = createS3Client(lab);

  try {
    const { page } = await launch(sandbox, { extraEnv: installIsolatedSshEnv(sandbox) });
    await page.getByTestId('landing-connections-btn').click();
    const dialog = page.getByRole('dialog', { name: 'Connection Manager' });
    await dialog.getByRole('tab', { name: 'S3 Object Storage' }).click();
    await dialog.getByRole('button', { name: 'Connect', exact: true }).click();

    const local = page.getByTestId('file-pane-left');
    const remote = page.getByTestId('file-pane-right');
    await expect(remote.getByRole('row', { name: new RegExp(lab.s3.bucket) })).toBeVisible();
    await remote.getByRole('row', { name: new RegExp(lab.s3.bucket) }).dblclick();
    await expect(local.getByRole('row', { name: new RegExp(fileName) })).toBeVisible();

    await local.getByRole('row', { name: new RegExp(fileName) }).click();
    await page.keyboard.press('Control+c');
    await remote.locator('[data-file-list="true"]').focus();
    await page.keyboard.press('Control+v');
    await expect(remote.getByRole('row', { name: new RegExp(fileName) })).toBeVisible();

    const got = await s3.send(new GetObjectCommand({ Bucket: lab.s3.bucket, Key: fileName }));
    expect(await got.Body?.transformToString()).toBe('hello s3 lab\n');

    await remote.getByRole('row', { name: new RegExp(fileName) }).click();
    await page.keyboard.press('Delete');
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
    await expect(remote.getByRole('row', { name: new RegExp(fileName) })).toHaveCount(0);
  } finally {
    await deleteS3Key(s3, lab.s3.bucket, fileName);
    s3.destroy();
  }
});

test('lab cross-transfer: copy a file from SFTP directly into S3', async ({ lab, sandbox, launch }) => {
  seedSandbox(sandbox, { profiles: { ssh: [sshPasswordProfile(lab)], s3: [s3Profile(lab)] } });
  const s3 = createS3Client(lab);

  try {
    const { page } = await launch(sandbox, { extraEnv: installIsolatedSshEnv(sandbox) });
    await page.getByTestId('landing-connections-btn').click();
    const dialog = page.getByRole('dialog', { name: 'Connection Manager' });
    await dialog.getByRole('button', { name: 'SFTP' }).click();
    await page.getByTestId('hostkey-trust-modal').getByTestId('hostkey-trust-accept').click();

    const left = page.getByTestId('file-pane-left');
    const right = page.getByTestId('file-pane-right');
    await expect(right.getByRole('row', { name: /seed/ })).toBeVisible();
    await right.getByRole('row', { name: /seed/ }).dblclick();
    await expect(right.getByRole('row', { name: /hello\.txt/ })).toBeVisible();

    // Switch the left pane to the seeded S3 profile and enter the lab bucket.
    await left.getByRole('button', { name: 'S3 Object Storage' }).click();
    await dialog.getByRole('tab', { name: 'S3 Object Storage' }).click();
    await dialog.getByRole('button', { name: 'Connect', exact: true }).click();
    await expect(left.getByRole('row', { name: new RegExp(lab.s3.bucket) })).toBeVisible();
    await left.getByRole('row', { name: new RegExp(lab.s3.bucket) }).dblclick();

    await right.getByRole('row', { name: /hello\.txt/ }).click();
    await page.keyboard.press('Control+c');
    await left.locator('[data-file-list="true"]').focus();
    await page.keyboard.press('Control+v');
    await expect(left.getByRole('row', { name: /hello\.txt/ })).toBeVisible();

    const got = await s3.send(new GetObjectCommand({ Bucket: lab.s3.bucket, Key: 'hello.txt' }));
    expect(await got.Body?.transformToString()).toBe('hello from sshs3 lab\n');
  } finally {
    await deleteS3Key(s3, lab.s3.bucket, 'hello.txt');
    s3.destroy();
  }
});

test('lab live provider: metadata-only profile edit keeps an active SFTP pane connected', async ({
  lab,
  sandbox,
  launch,
}) => {
  seedSandbox(sandbox, { profiles: { ssh: [sshPasswordProfile(lab)], s3: [] } });
  const { page } = await launch(sandbox, { extraEnv: installIsolatedSshEnv(sandbox) });

  await page.getByTestId('landing-connections-btn').click();
  const dialog = page.getByRole('dialog', { name: 'Connection Manager' });
  await dialog.getByRole('button', { name: 'SFTP' }).click();
  await page.getByTestId('hostkey-trust-modal').getByTestId('hostkey-trust-accept').click();

  const remote = page.getByTestId('file-pane-right');
  await expect(remote.getByRole('row', { name: /seed/ })).toBeVisible();

  // Edit only the profile's display name (metadata) and save.
  await page.keyboard.press('Control+Shift+o');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Edit profile' }).click();
  await dialog.getByLabel('Profile Name').fill('lab-ssh-renamed');
  await dialog.getByRole('button', { name: 'Save Profile' }).click();
  await expect(dialog.getByText('lab-ssh-renamed')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  // The active SFTP pane must stay connected with no new host-key prompt.
  await expect(page.getByTestId('hostkey-trust-modal')).toHaveCount(0);
  await expect(remote.getByRole('row', { name: /seed/ })).toBeVisible();
  await remote.getByRole('row', { name: /seed/ }).dblclick();
  await expect(remote.getByRole('row', { name: /hello\.txt/ })).toBeVisible();
});
