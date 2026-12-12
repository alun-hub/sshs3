import { isValidInstanceId } from '@shared/ssm';
import type { SSHConnectionConfig } from '@shared/types/ssh';
import { sshMissingFieldsHint } from './profileValidationHint';
import { ssmProblem, usernameOk } from './ssmProfile';

export type SshProfileSectionId = 'connection' | 'organization' | 'network' | 'advanced';

export interface SshProfileSectionDef {
  id: SshProfileSectionId;
  label: string;
}

const ALL_SECTIONS: readonly SshProfileSectionDef[] = [
  { id: 'connection', label: 'Connection' },
  { id: 'organization', label: 'Organization & Session' },
  { id: 'network', label: 'Network' },
  { id: 'advanced', label: 'Advanced' },
];

const SECTION_ORDER: readonly SshProfileSectionId[] = ['connection', 'network', 'organization', 'advanced'];

/** Sections shown in the SSH profile form's vertical tablist. Session Manager shells hide Advanced SSH options. */
export function visibleSshProfileSections(ssmShell: boolean): readonly SshProfileSectionDef[] {
  return ssmShell ? ALL_SECTIONS.filter((s) => s.id !== 'advanced') : ALL_SECTIONS;
}

export function sshProfileSectionLabel(id: SshProfileSectionId): string {
  return ALL_SECTIONS.find((s) => s.id === id)?.label ?? id;
}

type ValidatableConfig = Pick<SSHConnectionConfig, 'name' | 'host' | 'username' | 'ssm'> &
  Partial<Pick<SSHConnectionConfig, 'proxy' | 'proxyJump' | 'proxyJumpProfileId'>>;

/**
 * Maps active save-blocking problems to the section whose fields can fix them.
 * Missing name/host/username (or a malformed SSM instance ID in Hostname) belong to `connection`;
 * SSM region/credentials/conflict problems belong to `network`.
 */
export function sshSectionProblems(config: ValidatableConfig): Partial<Record<SshProfileSectionId, string>> {
  const problems: Partial<Record<SshProfileSectionId, string>> = {};
  const ssmErr = ssmProblem(config);
  const badInstanceId = Boolean(config.ssm?.enabled) && !isValidInstanceId(config.host.trim());

  const missingConnection = !config.name.trim() || !config.host.trim() || !usernameOk(config);
  if (badInstanceId && ssmErr) {
    problems.connection = ssmErr;
  } else if (missingConnection) {
    // Pass without ssm so we still get the exact missing-fields phrasing for Connection even if Network also has an SSM issue.
    const connectionHint = sshMissingFieldsHint({
      name: config.name,
      host: config.host,
      username: config.username,
      ssm: config.ssm?.enabled && config.ssm.mode === 'shell' ? { enabled: true, mode: 'shell' } : undefined,
    });
    if (connectionHint) problems.connection = connectionHint;
  }

  if (ssmErr && !badInstanceId) {
    problems.network = ssmErr;
  }

  return problems;
}

/**
 * When another section (not the active one) has a save-blocking problem, returns that section so
 * the footer can offer a direct jump button. Returns null when the active section already holds
 * the problem or the profile is valid.
 */
export function otherSectionWithProblem(
  problems: Partial<Record<SshProfileSectionId, string>>,
  activeSection: SshProfileSectionId
): SshProfileSectionId | null {
  if (problems[activeSection]) return null;
  for (const id of SECTION_ORDER) {
    if (id !== activeSection && problems[id]) return id;
  }
  return null;
}
