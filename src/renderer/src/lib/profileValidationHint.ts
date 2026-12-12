import type { SSHConnectionConfig } from '@shared/types/ssh';
import type { S3Config } from '@shared/types/storage';
import { ssmProblem, usernameOk } from './ssmProfile';

function formatMissingList(items: readonly string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/**
 * Visible explanation of why "Save Profile" is disabled in the SSH profile form, or null when valid.
 * Respects SSM rules (instance ID / SSO problems first; Session Manager shell does not require username).
 */
export function sshMissingFieldsHint(
  config: Pick<SSHConnectionConfig, 'name' | 'host' | 'username' | 'ssm'> &
    Partial<Pick<SSHConnectionConfig, 'proxy' | 'proxyJump' | 'proxyJumpProfileId'>>
): string | null {
  const problem = ssmProblem(config);
  if (problem) return problem;

  const missing: string[] = [];
  if (!config.name.trim()) missing.push('profile name');
  if (!config.host.trim()) missing.push('hostname');
  if (!usernameOk(config)) missing.push('username');

  return missing.length > 0 ? `Enter ${formatMissingList(missing)}` : null;
}

/**
 * Visible explanation of why "Save Profile" is disabled in the S3 profile form, or null when valid.
 * Matches the form's static vs AWS SSO and Team Vault `canEditSecret` rules.
 */
export function s3MissingFieldsHint(
  config: Pick<S3Config, 'name' | 'region' | 'authMode' | 'accessKeyId' | 'secretAccessKey' | 'sso'>,
  canEditSecret: boolean
): string | null {
  const authMode = config.authMode ?? 'static';
  const missing: string[] = [];
  if (!config.name.trim()) missing.push('profile name');
  if (!config.region.trim()) missing.push('region');

  if (authMode === 'sso') {
    if (!config.sso?.startUrl?.trim()) missing.push('AWS SSO start URL');
    if (!config.sso?.accountId?.trim()) missing.push('account');
    if (!config.sso?.roleName?.trim()) missing.push('role');
  } else {
    if (!config.accessKeyId.trim()) missing.push('access key ID');
    if (canEditSecret && !config.secretAccessKey.trim()) missing.push('secret access key');
  }

  return missing.length > 0 ? `Enter ${formatMissingList(missing)}` : null;
}
