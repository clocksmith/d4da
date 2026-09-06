#!/usr/bin/env bash
set -euo pipefail
umask 077

# Pin the upstream archive; Debian 12's 4.6.1 package lacks CVE-2026-73215's fix.
relay_version=4.17.2
relay_source_hash=645a1beaeeba2684139d9b342d30320ac57a415577b6356dad9df20025cf5315
relay_prefix="/opt/d4da-turn/coturn/${relay_version}"
if [[ -f "${relay_prefix}/receipt.json" ]]; then
  if python3 - "${relay_prefix}" "${relay_source_hash}" <<'PY'
import hashlib, json, pathlib, sys
prefix = pathlib.Path(sys.argv[1])
receipt = json.loads((prefix / 'receipt.json').read_text())
assert receipt['sourceSha256'] == sys.argv[2]
assert receipt['binarySha256'] == hashlib.sha256((prefix / 'bin/turnserver').read_bytes()).hexdigest()
PY
  then exit 0; fi
  echo 'Installed relay differs from its receipt; refusing an implicit overwrite' >&2
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y build-essential pkg-config cmake git libssl-dev libevent-dev libsqlite3-dev libmicrohttpd-dev
relay_build="/opt/d4da-turn/builds/${relay_version}"
install -d -m 700 "${relay_build}"
curl --fail --location --silent --show-error \
  "https://github.com/coturn/coturn/archive/refs/tags/${relay_version}.tar.gz" \
  -o "${relay_build}/source.tar.gz"
echo "${relay_source_hash}  ${relay_build}/source.tar.gz" | sha256sum --check -
tar -xzf "${relay_build}/source.tar.gz" -C "${relay_build}"
cd "${relay_build}/coturn-${relay_version}"
./configure --prefix="${relay_prefix}"
make -j2
make check
make -j2 unit-tests
make install
test "$("${relay_prefix}/bin/turnserver" --version)" = "${relay_version}"
# The running identity needs executable directory traversal, never write access.
chmod 755 /opt/d4da-turn/coturn "${relay_prefix}" "${relay_prefix}/bin"
python3 - "${relay_prefix}" "${relay_source_hash}" <<'PY'
import datetime, hashlib, json, pathlib, platform, subprocess, sys
prefix = pathlib.Path(sys.argv[1])
receipt = {'version': '4.17.2', 'sourceSha256': sys.argv[2],
    'binarySha256': hashlib.sha256((prefix / 'bin/turnserver').read_bytes()).hexdigest(),
    'installedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(),
    'architecture': platform.machine(), 'compiler': subprocess.check_output(['cc', '--version'], text=True),
    'libraries': subprocess.check_output(['ldd', str(prefix / 'bin/turnserver')], text=True),
    'unityCommit': subprocess.check_output(['git', '-C', 'build/unit-tests/_deps/unity-src', 'rev-parse', 'HEAD'], text=True).strip(),
    'checks': ['make check', 'make -j2 unit-tests']}
(prefix / 'receipt.json').write_text(json.dumps(receipt, indent=2) + '\n')
print(json.dumps(receipt))
PY
