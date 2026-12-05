#!/bin/bash
# TEMPORARY diagnostics for "Session ended (code 127)" on the CI runner. Delete before merge.
export HOME=$(mktemp -d); cd "$HOME"
WRAP='for fd in $(ls /proc/self/fd 2>/dev/null); do case "$fd" in ""|*[!0-9]*) continue ;; esac; if [ "$fd" -gt 2 ]; then eval "exec $fd>&-" 2>/dev/null; fi; done; exec "$@"'
echo "== whoami=$(whoami) SHELL=$SHELL BASH_ENV=[$BASH_ENV] ENV=[$ENV] PROMPT_COMMAND=[$PROMPT_COMMAND]"
echo "== env var names"; env | cut -d= -f1 | sort | tr '\n' ' '; echo
echo "== A: bash directly under a pty"
script -qec "/bin/bash" /dev/null <<< $'echo A-hi\nexit\n'; echo "rc=$?"
echo "== B: wrapper under a pty"
script -qec "/bin/sh -c '$WRAP' -- /bin/bash" /dev/null <<< $'echo B-hi\nexit\n'; echo "rc=$?"
echo "== C: wrapper, bash -c (no interactive)"
/bin/sh -c "$WRAP" -- /bin/bash -c 'echo C-hi'; echo "rc=$?"
echo "== C2: open fds seen by sh"; /bin/sh -c 'ls -l /proc/self/fd'
echo "== C3: wrapper with sh -x"; /bin/sh -x -c "$WRAP" -- /bin/bash -c 'echo C3-hi' 2>&1 | head -40; echo "rc=${PIPESTATUS[0]}"
echo "== C4: which dash/ls"; ls -l /bin/sh /bin/ls /usr/bin/ls; type ls; alias | head -3
echo "== D: bash -i verbose startup files"
script -qec "/bin/bash -i -x" /dev/null <<< $'exit\n' 2>&1 | head -30; echo "rc=$?"
