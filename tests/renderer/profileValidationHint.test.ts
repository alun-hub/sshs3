import { describe, it, expect } from 'vitest';
import { sshMissingFieldsHint, s3MissingFieldsHint } from '../../src/renderer/src/lib/profileValidationHint';

describe('sshMissingFieldsHint', () => {
  it('lists all missing required fields for an empty standard SSH profile', () => {
    expect(sshMissingFieldsHint({ name: '', host: '', username: '' })).toBe(
      'Enter profile name, hostname and username'
    );
  });

  it('lists only the fields that are still missing', () => {
    expect(sshMissingFieldsHint({ name: 'Prod', host: '', username: '' })).toBe('Enter hostname and username');
    expect(sshMissingFieldsHint({ name: 'Prod', host: 'prod.internal', username: '   ' })).toBe('Enter username');
    expect(sshMissingFieldsHint({ name: 'Prod', host: 'prod.internal', username: 'deploy' })).toBeNull();
  });

  it('does not ask for username on a Session Manager shell profile', () => {
    expect(
      sshMissingFieldsHint({
        name: '',
        host: 'i-0123456789abcdef0',
        username: '',
        ssm: { enabled: true, mode: 'shell', region: 'eu-north-1' },
      })
    ).toBe('Enter profile name');

    expect(
      sshMissingFieldsHint({
        name: 'App shell',
        host: 'i-0123456789abcdef0',
        username: '',
        ssm: { enabled: true, mode: 'shell', region: 'eu-north-1' },
      })
    ).toBeNull();
  });

  it('surfaces SSM validation errors when SSM is enabled with invalid settings', () => {
    expect(
      sshMissingFieldsHint({
        name: 'App',
        host: 'not-an-instance',
        username: 'ec2-user',
        ssm: { enabled: true, region: 'eu-north-1' },
      })
    ).toMatch(/Instance ID/i);
  });
});

describe('s3MissingFieldsHint', () => {
  it('lists missing static credential fields respecting canEditSecret', () => {
    expect(
      s3MissingFieldsHint(
        { name: '', region: 'us-east-1', authMode: 'static', accessKeyId: '', secretAccessKey: '' },
        true
      )
    ).toBe('Enter profile name, access key ID and secret access key');

    expect(
      s3MissingFieldsHint(
        { name: 'Logs', region: 'us-east-1', authMode: 'static', accessKeyId: 'AKIA', secretAccessKey: '' },
        false
      )
    ).toBeNull();
  });

  it('lists missing AWS SSO fields when authMode is sso', () => {
    expect(
      s3MissingFieldsHint(
        {
          name: 'Logs',
          region: 'eu-north-1',
          authMode: 'sso',
          accessKeyId: '',
          secretAccessKey: '',
          sso: { startUrl: 'https://d-123.awsapps.com/start', region: 'eu-north-1' },
        },
        true
      )
    ).toBe('Enter account and role');

    expect(
      s3MissingFieldsHint(
        {
          name: 'Logs',
          region: 'eu-north-1',
          authMode: 'sso',
          accessKeyId: '',
          secretAccessKey: '',
          sso: {
            startUrl: 'https://d-123.awsapps.com/start',
            region: 'eu-north-1',
            accountId: '123456789012',
            roleName: 'ReadOnly',
          },
        },
        true
      )
    ).toBeNull();
  });
});
