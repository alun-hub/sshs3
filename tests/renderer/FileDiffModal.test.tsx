// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { FileDiffModal } from '../../src/renderer/src/components/FileManager/FileDiffModal';

describe('FileDiffModal', () => {
  beforeEach(() => {
    window.multissh = {
      fileRead: vi.fn().mockImplementation((providerId: string, filePath: string) => {
        if (providerId === 'sftp-src' && filePath === '/var/www/index.html') {
          return Promise.resolve({
            content: '<h1>Example Shop</h1>\n<p>Staging build 2026-12-15</p>',
            isBinary: false,
            truncated: false,
          });
        }
        if (providerId === 's3-tgt' && filePath === 'site/index.html') {
          return Promise.resolve({
            content: '<h1>Example Shop</h1>\n<p>build 2026-12-01</p>',
            isBinary: false,
            truncated: false,
          });
        }
        return Promise.reject(new Error(`Unexpected fileRead(${providerId}, ${filePath})`));
      }),
    } as unknown as typeof window.multissh;
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('shows target content as removed (-) and source content as added (+)', async () => {
    render(
      <FileDiffModal
        open={true}
        onClose={() => {}}
        relativePath="index.html"
        sourceProviderId="sftp-src"
        sourcePath="/var/www/index.html"
        targetProviderId="s3-tgt"
        targetPath="site/index.html"
      />
    );

    const removedLine = await screen.findByText(/build 2026-12-01/);
    const addedLine = await screen.findByText(/Staging build 2026-12-15/);

    expect(removedLine.textContent).toBe('- <p>build 2026-12-01</p>');
    expect(addedLine.textContent).toBe('+ <p>Staging build 2026-12-15</p>');

    // Header labels which side is removed (target) and which is added (source)
    await waitFor(() => {
      expect(screen.getByText(/-\s*Target/)).toBeInTheDocument();
      expect(screen.getByText(/\+\s*Source/)).toBeInTheDocument();
    });
  });
});
