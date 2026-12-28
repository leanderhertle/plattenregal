#!/bin/bash
# Baut beides für Windows und legt es zum Testlauf auf GitHub bereit.
set -e
cd "$(dirname "$0")"
T="--release --target x86_64-pc-windows-gnu"
cargo build $T 2>&1 | grep -E "^(warning|error)|Finished" -A7
(cd pruefstand && cargo build $T 2>&1 | grep -E "^(warning|error)|Finished" -A7)
mkdir -p bin
cp target/x86_64-pc-windows-gnu/release/flaschengeist.exe pruefstand/target/x86_64-pc-windows-gnu/release/pruefstand.exe bin/
ls -la bin
makensis -V2 -DVERSION=$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -1) installer.nsi
