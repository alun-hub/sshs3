#!/bin/bash
set -euo pipefail

# Generate an initial ephemeral Ed25519 host key on container start.
if [[ ! -f /etc/ssh/host_keys/ssh_host_ed25519_key ]]; then
  ssh-keygen -q -t ed25519 -N '' -f /etc/ssh/host_keys/ssh_host_ed25519_key
fi

# Configure test user credentials from the mounted ephemeral state directory (never baked into the image).
if [[ -f /lab/ssh_password ]]; then
  pw="$(cat /lab/ssh_password)"
  printf 'labuser:%s\n' "$pw" | chpasswd
fi

if [[ -f /lab/id_ed25519.pub ]]; then
  cp /lab/id_ed25519.pub /home/labuser/.ssh/authorized_keys
  chown labuser:labuser /home/labuser/.ssh/authorized_keys
  chmod 0700 /home/labuser/.ssh
  chmod 0600 /home/labuser/.ssh/authorized_keys
fi

# Seed predictable files and symlinks (including a dangling symlink) for SFTP tests.
printf 'hello from sshs3 lab\n' > /home/labuser/seed/hello.txt
ln -sfn hello.txt /home/labuser/seed/valid-link.txt
ln -sfn does-not-exist.txt /home/labuser/seed/broken-link.txt
chown -h labuser:labuser /home/labuser/seed/hello.txt /home/labuser/seed/valid-link.txt /home/labuser/seed/broken-link.txt

cat > /etc/ssh/sshd_config <<'EOF'
Port 2222
ListenAddress 0.0.0.0
PidFile /run/sshd.pid
HostKey /etc/ssh/host_keys/ssh_host_ed25519_key
PermitRootLogin no
AllowUsers labuser
PasswordAuthentication yes
KbdInteractiveAuthentication no
PubkeyAuthentication yes
AuthorizedKeysFile .ssh/authorized_keys
Subsystem sftp internal-sftp
AllowTcpForwarding yes
LogLevel VERBOSE
EOF

exec /usr/sbin/sshd -D -e
