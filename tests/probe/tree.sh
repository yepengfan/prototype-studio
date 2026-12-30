#!/bin/sh
# Temporary. Each way in a process of its own, started like the walk starts its app.
set -e
cd "$(mktemp -d)"
swiftc -parse-as-library -target arm64-apple-macos26.0 "$1/tree.swift" -o Tree
mkdir -p Tree.app/Contents/MacOS && cp Tree Tree.app/Contents/MacOS/
/usr/libexec/PlistBuddy -c 'Add CFBundleIdentifier string local.design-prototype.tree' -c 'Add CFBundleExecutable string Tree' -c 'Add LSUIElement bool true' -c 'Add CFBundlePackageType string APPL' Tree.app/Contents/Info.plist
for mode in none enhanced allows environment setter ask ask-enhanced none; do
  rm -f out; open -g -n -W --stdout "$PWD/out" --stderr "$PWD/err" Tree.app --args -mode $mode; cat out 2>/dev/null || echo "$mode: nothing"
done
