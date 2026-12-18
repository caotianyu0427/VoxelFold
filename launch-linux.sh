#!/bin/sh
# Also called by the macOS launcher. Some desktop sessions have a minimal PATH.
set -eu
here=$(CDPATH= cd -P "$(dirname "$0")" && pwd)
for ver in 3.12 3.11; do
    for py in "python$ver" "/Library/Frameworks/Python.framework/Versions/$ver/bin/python$ver" \
        "/opt/homebrew/bin/python$ver" "/usr/local/bin/python$ver" \
        "$HOME/.pyenv/versions/$ver".*/bin/"python$ver" python3; do
        if "$py" -I -B -c 'import sys; sys.exit(sys.version_info[:2] not in [(3,11),(3,12)])' 2>/dev/null; then
            exec "$py" -I -B "$here/native/setup.py"
        fi
    done
done
echo 'Install 64-bit Python 3.11 or 3.12 with venv, then try again. See native/SETUP.md.'
exit 1
