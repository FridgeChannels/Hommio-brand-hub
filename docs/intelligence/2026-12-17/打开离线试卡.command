#!/bin/zsh
set -e
cd -- "$(dirname -- "$0")/../../.."
exec node docs/intelligence/2026-12-17/p0a-demo-browser.cjs --try
