#!/usr/bin/env bash
set -euo pipefail
umask 077
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y coturn nodejs python3 certbot curl nftables
systemctl disable --now coturn
install -d -o root -g root -m 755 /opt/d4da-turn
install -d -o root -g turnserver -m 750 /etc/d4da-turn /etc/d4da-turn/tls
curl --fail --silent --show-error -H 'Metadata-Flavor: Google' \
  http://metadata.google.internal/computeMetadata/v1/instance/attributes/d4da-turn-launcher \
  -o /opt/d4da-turn/run-room-turn.mjs
chmod 644 /opt/d4da-turn/run-room-turn.mjs
curl --fail --silent --show-error -H 'Metadata-Flavor: Google' \
  http://metadata.google.internal/computeMetadata/v1/instance/attributes/d4da-turn-installer \
  -o /opt/d4da-turn/install-room-turn.sh
chmod 750 /opt/d4da-turn/install-room-turn.sh
/opt/d4da-turn/install-room-turn.sh

# Fetch only the pinned secret with this VM's dedicated service identity.
# Secret bytes never appear in metadata, process arguments or command output.
python3 <<'PY'
import base64, ipaddress, json, pathlib, pwd, re, urllib.request
def metadata(key):
    req = urllib.request.Request('http://metadata.google.internal/computeMetadata/v1/' + key, headers={'Metadata-Flavor': 'Google'})
    return urllib.request.urlopen(req, timeout=15).read().decode()
project = metadata('project/project-id')
host = metadata('instance/attributes/d4da-turn-host')
version = metadata('instance/attributes/d4da-turn-secret-version')
if project != 'binesc' or not re.fullmatch(r'[a-zA-Z0-9.-]+', host) or not re.fullmatch(r'[1-9][0-9]*', version):
    raise ValueError('Invalid relay metadata')
token = json.loads(metadata('instance/service-accounts/default/token'))['access_token']
req = urllib.request.Request('https://secretmanager.googleapis.com/v1/projects/binesc/secrets/d4da-turn-shared-secret/versions/' + version + ':access', headers={'Authorization': 'Bearer ' + token})
secret = base64.b64decode(json.load(urllib.request.urlopen(req, timeout=20))['payload']['data']).decode()
if not re.fullmatch(r'[a-f0-9]{64}', secret):
    raise ValueError('Unexpected secret encoding')
values = {'D4DA_TURN_HOST': host, 'D4DA_TURN_SHARED_SECRET': secret,
    'D4DA_TURN_LISTENING_IP': metadata('instance/network-interfaces/0/ip'),
    'D4DA_TURN_RELAY_IP': metadata('instance/network-interfaces/0/ip'),
    'D4DA_TURN_PUBLIC_IP': metadata('instance/network-interfaces/0/access-configs/0/external-ip'),
    'D4DA_TURN_CERT_FILE': '/etc/d4da-turn/tls/fullchain.pem', 'D4DA_TURN_KEY_FILE': '/etc/d4da-turn/tls/privkey.pem',
    'D4DA_TURN_ALLOW_SELF_RELAY': '1',
    'D4DA_TURNSERVER': '/opt/d4da-turn/coturn/4.17.2/bin/turnserver'}
relay_ip = str(ipaddress.IPv4Address(values['D4DA_TURN_RELAY_IP']))
relay_uid = pwd.getpwnam('turnserver').pw_uid
# Limit the exact-address coturn exception to this host's UDP allocation ports.
# An allowed peer IP must not expose SSH, DNS or the relay's own control listener.
pathlib.Path('/etc/d4da-turn/firewall.nft').write_text(f'''table inet d4da_turn {{
  chain output {{
    type filter hook output priority 0; policy accept;
    meta skuid {relay_uid} ip daddr {relay_ip} udp dport 49160-49359 counter accept
    meta skuid {relay_uid} ip daddr {relay_ip} counter reject
  }}
}}
''')
pathlib.Path('/etc/d4da-turn/relay.env').write_text(''.join(k + '=' + v + '\n' for k,v in values.items()))
pathlib.Path('/etc/d4da-turn/hostname').write_text(host + '\n')
PY

cat > /opt/d4da-turn/apply-firewall.sh <<'FIREWALL'
#!/usr/bin/env bash
set -euo pipefail
# Replace only our table in one nft transaction. Preserve unrelated host rules.
{ if nft list table inet d4da_turn >/dev/null 2>&1; then echo 'delete table inet d4da_turn'; fi
  cat /etc/d4da-turn/firewall.nft
} | nft -f -
FIREWALL
chmod 750 /opt/d4da-turn/apply-firewall.sh
cat > /etc/systemd/system/d4da-turn-firewall.service <<'UNIT'
[Unit]
Description=Restrict D4DA same-host relay traffic to UDP allocation ports
Before=d4da-turn.service
[Service]
Type=oneshot
ExecStart=/opt/d4da-turn/apply-firewall.sh
RemainAfterExit=yes
UNIT

cat > /etc/systemd/system/d4da-turn.service <<'UNIT'
[Unit]
Description=D4DA bounded TURN relay
After=network-online.target d4da-turn-firewall.service
Requires=d4da-turn-firewall.service
Wants=network-online.target
ConditionPathExists=/etc/d4da-turn/tls/fullchain.pem

[Service]
User=turnserver
Group=turnserver
EnvironmentFile=/etc/d4da-turn/relay.env
ExecStart=/usr/bin/node /opt/d4da-turn/run-room-turn.mjs
Restart=always
RestartSec=5
AmbientCapabilities=CAP_NET_BIND_SERVICE
CapabilityBoundingSet=CAP_NET_BIND_SERVICE
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
LimitNOFILE=4096
MemoryMax=320M
TasksMax=64

[Install]
WantedBy=multi-user.target
UNIT

install -d -m 755 /etc/letsencrypt/renewal-hooks/deploy
cat > /etc/letsencrypt/renewal-hooks/deploy/d4da-turn <<'HOOK'
#!/usr/bin/env bash
set -euo pipefail
relay_host=$(cat /etc/d4da-turn/hostname)
relay_lineage="/etc/letsencrypt/live/${relay_host}"
if [[ "${RENEWED_LINEAGE:-}" != "${relay_lineage}" ]]; then exit 0; fi
install -o root -g turnserver -m 640 "${relay_lineage}/fullchain.pem" /etc/d4da-turn/tls/fullchain.pem
install -o root -g turnserver -m 640 "${relay_lineage}/privkey.pem" /etc/d4da-turn/tls/privkey.pem
systemctl restart d4da-turn
HOOK
chmod 750 /etc/letsencrypt/renewal-hooks/deploy/d4da-turn

cat > /opt/d4da-turn/ensure-certificate.sh <<'CERT'
#!/usr/bin/env bash
set -euo pipefail
relay_host=$(cat /etc/d4da-turn/hostname)
if [[ -f /etc/letsencrypt/live/${relay_host}/fullchain.pem ]]; then exit 0; fi
if ! python3 - <<'PY'
import pathlib, socket, urllib.request
host = pathlib.Path('/etc/d4da-turn/hostname').read_text().strip()
req = urllib.request.Request('http://metadata.google.internal/computeMetadata/v1/instance/network-interfaces/0/access-configs/0/external-ip', headers={'Metadata-Flavor': 'Google'})
expected = urllib.request.urlopen(req, timeout=15).read().decode()
try:
    addresses = {entry[4][0] for entry in socket.getaddrinfo(host, 443)}
except socket.gaierror:
    addresses = set()
if addresses != {expected}:
    print('Waiting for the relay hostname to resolve only to its reserved public IP')
    raise SystemExit(1)
PY
then exit 0; fi
certbot certonly --standalone --non-interactive --agree-tos --register-unsafely-without-email \
  --cert-name "${relay_host}" -d "${relay_host}" \
  --deploy-hook /etc/letsencrypt/renewal-hooks/deploy/d4da-turn
CERT
chmod 750 /opt/d4da-turn/ensure-certificate.sh
cat > /etc/systemd/system/d4da-turn-certificate.service <<'UNIT'
[Unit]
Description=Obtain the D4DA relay certificate after public DNS is bound
After=network-online.target
Wants=network-online.target
[Service]
Type=oneshot
ExecStart=/opt/d4da-turn/ensure-certificate.sh
UNIT
cat > /etc/systemd/system/d4da-turn-certificate.timer <<'UNIT'
[Unit]
Description=Check for initial D4DA relay DNS and certificate readiness
[Timer]
OnBootSec=30s
OnUnitActiveSec=15min
[Install]
WantedBy=timers.target
UNIT
chmod 644 /etc/systemd/system/d4da-turn*.service /etc/systemd/system/d4da-turn*.timer
systemctl daemon-reload
systemctl restart d4da-turn-firewall
systemctl enable d4da-turn
systemctl enable --now certbot.timer d4da-turn-certificate.timer
systemctl start d4da-turn-certificate
if [[ -f /etc/d4da-turn/tls/fullchain.pem ]]; then systemctl restart d4da-turn; fi
