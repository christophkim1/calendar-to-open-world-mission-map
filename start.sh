#!/bin/sh
# Run the mission map (Mac and Linux). Keep this window open while you use it.
cd "$(dirname "$0")"
if command -v python3 >/dev/null 2>&1; then exec python3 server.py "$@"; fi
if command -v python >/dev/null 2>&1; then exec python server.py "$@"; fi
echo "Python isn't installed. Get it free from https://www.python.org/downloads/ then run this again."
