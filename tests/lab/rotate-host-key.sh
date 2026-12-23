#!/bin/bash
set -euo pipefail

rm -f /etc/ssh/host_keys/ssh_host_ed25519_key /etc/ssh/host_keys/ssh_host_ed25519_key.pub
ssh-keygen -q -t ed25519 -N '' -f /etc/ssh/host_keys/ssh_host_ed25519_key
chmod 0600 /etc/ssh/host_keys/ssh_host_ed25519_key

if [[ -f /run/sshd.pid ]]; then
  kill -HUP "$(cat /run/sshd.pid)"
fi

ssh-keygen -lf /etc/ssh/host_keys/ssh_host_ed25519_key.pub
