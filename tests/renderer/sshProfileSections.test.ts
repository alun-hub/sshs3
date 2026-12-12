import { describe, it, expect } from 'vitest';
import {
  otherSectionWithProblem,
  sshProfileSectionLabel,
  sshSectionProblems,
  visibleSshProfileSections,
} from '../../src/renderer/src/lib/sshProfileSections';

describe('visibleSshProfileSections', () => {
  it('shows all four sections for normal SSH and hides Advanced for Session Manager shell', () => {
    expect(visibleSshProfileSections(false).map((s) => s.id)).toEqual([
      'connection',
      'organization',
      'network',
      'advanced',
    ]);
    expect(visibleSshProfileSections(true).map((s) => s.id)).toEqual(['connection', 'organization', 'network']);
  });
});

describe('sshSectionProblems & otherSectionWithProblem', () => {
  it('attributes missing name/host/username to connection and offers a jump from other sections', () => {
    const problems = sshSectionProblems({ name: '', host: '', username: '' });
    expect(problems).toEqual({ connection: 'Enter profile name, hostname and username' });
    expect(otherSectionWithProblem(problems, 'connection')).toBeNull();
    expect(otherSectionWithProblem(problems, 'network')).toBe('connection');
    expect(sshProfileSectionLabel('connection')).toBe('Connection');
  });

  it('attributes an invalid SSM instance ID to connection (Hostname field)', () => {
    const problems = sshSectionProblems({
      name: 'EC2',
      host: 'not-an-instance',
      username: 'ec2-user',
      ssm: { enabled: true, region: 'eu-north-1' },
    });
    expect(problems.connection).toMatch(/Instance ID/i);
    expect(problems.network).toBeUndefined();
  });

  it('attributes SSM region/SSO/conflict problems to network when Hostname is a valid instance ID', () => {
    const problems = sshSectionProblems({
      name: 'EC2',
      host: 'i-0123456789abcdef0',
      username: 'ec2-user',
      ssm: { enabled: true, sso: { startUrl: 'https://d-1.awsapps.com/start', region: 'eu-north-1' } },
    });
    expect(problems.connection).toBeUndefined();
    expect(problems.network).toMatch(/region/i);
    expect(otherSectionWithProblem(problems, 'connection')).toBe('network');
    expect(otherSectionWithProblem(problems, 'network')).toBeNull();
  });

  it('returns empty problems for a valid Session Manager shell profile without username', () => {
    const problems = sshSectionProblems({
      name: 'Shell',
      host: 'i-0123456789abcdef0',
      username: '',
      ssm: { enabled: true, mode: 'shell', region: 'eu-north-1' },
    });
    expect(problems).toEqual({});
    expect(otherSectionWithProblem(problems, 'connection')).toBeNull();
  });
});
