#!/bin/sh
/bin/sh "$(dirname "$0")/launch-linux.sh"
status=$?
if [ "$status" -ne 0 ] && [ -t 0 ]; then
    printf 'Press Return to close. '
    read -r reply
fi
exit "$status"
