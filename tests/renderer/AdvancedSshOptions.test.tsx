// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { AdvancedSshOptions } from '../../src/renderer/src/components/ConnectionModal/AdvancedSshOptions';

describe('AdvancedSshOptions', () => {
  beforeEach(() => {
    window.multissh = {
      checkX11Server: vi.fn().mockResolvedValue({ running: true, display: '127.0.0.1:0.0', platform: 'linux' }),
    } as unknown as typeof window.multissh;
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('starts collapsed and expands to reveal agent forwarding, compression, keepalive and algorithms', () => {
    const update = vi.fn();
    render(<AdvancedSshOptions config={{}} update={update} />);

    expect(screen.queryByLabelText(/Forward SSH Agent/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Advanced SSH Options/i }));

    fireEvent.click(screen.getByLabelText(/Forward SSH Agent/i));
    expect(update).toHaveBeenCalledWith('forwardAgent', true);

    fireEvent.click(screen.getByLabelText(/Enable Compression/i));
    expect(update).toHaveBeenCalledWith('compression', true);

    fireEvent.change(screen.getByLabelText(/ServerAliveInterval/i), { target: { value: '30' } });
    expect(update).toHaveBeenCalledWith('serverAliveInterval', 30);

    fireEvent.change(screen.getByLabelText(/Custom Ciphers/i), { target: { value: 'aes256-gcm@openssh.com' } });
    expect(update).toHaveBeenCalledWith('ciphers', 'aes256-gcm@openssh.com');

    fireEvent.change(screen.getByLabelText(/Custom KEX Algorithms/i), { target: { value: 'curve25519-sha256' } });
    expect(update).toHaveBeenCalledWith('kexAlgorithms', 'curve25519-sha256');

    fireEvent.change(screen.getByLabelText(/Custom MACs/i), { target: { value: 'hmac-sha2-256' } });
    expect(update).toHaveBeenCalledWith('macs', 'hmac-sha2-256');
  });

  it('shows the security advisory when Forward SSH Agent is enabled', () => {
    render(<AdvancedSshOptions config={{ forwardAgent: true }} update={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /Advanced SSH Options/i }));
    expect(screen.getByText(/Security Advisory: SSH Agent Forwarding/i)).toBeInTheDocument();
  });

  it('checks the local X11 server status and shows detected vs missing guidance', async () => {
    const { rerender } = render(
      <AdvancedSshOptions config={{ x11Forwarding: true, x11Display: ':0' }} update={vi.fn()} />
    );

    fireEvent.click(screen.getByRole('button', { name: /Advanced SSH Options/i }));
    expect(await screen.findByText(/Local X11 server detected on 127\.0\.0\.1:0\.0/)).toBeInTheDocument();
    expect(window.multissh.checkX11Server).toHaveBeenCalledWith(':0');

    window.multissh.checkX11Server = vi
      .fn()
      .mockResolvedValue({ running: false, display: ':1', platform: 'linux' }) as any;

    rerender(<AdvancedSshOptions config={{ x11Forwarding: true, x11Display: ':1' }} update={vi.fn()} />);
    expect(await screen.findByText(/No local X11 server listening on :1/)).toBeInTheDocument();
  });
});
