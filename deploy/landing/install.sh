#!/usr/bin/env bash
# Installs (or updates) the public ruvee.space landing page on the rehearsal host, next to the
# private vault, without exposing the vault. Run as root from the staged copy:
#
#   sudo bash ~/ruvee-landing/deploy/landing/install.sh
#
# What it does, in order (it stops at the first failure):
#   1. Copies the site, the waitlist service and the landing Caddyfile to /opt/ruvee-landing.
#   2. Binds the vault's Caddy (ruvee-caddy) to the tailnet addresses only, and checks that
#      nothing listens on 80/443 on every interface any more. Until a release whose
#      deploy/Caddyfile reads RUVEE_CADDY_BIND is installed, a drop-in runs a copy of the
#      release Caddyfile with that one line added (/etc/ruvee/Caddyfile.vault).
#   3. Starts the waitlist service (127.0.0.1:4300) and checks its health endpoint.
#   4. Opens 80/tcp and 443/tcp in ufw for the public address only, on the public interface.
#   5. Starts the landing Caddy on the public address. It obtains the Let's Encrypt
#      certificate once ruvee.space resolves to this host.
#
# Undo: deploy/landing/README.md, "Rolling back".
set -euo pipefail

STAGE=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
DEST=/opt/ruvee-landing
UNITS=/etc/systemd/system

say() { printf '\n== %s\n' "$*"; }
die() { printf 'install: %s\n' "$*" >&2; exit 1; }

[[ $EUID -eq 0 ]] || die "run as root (sudo bash $0)"
for f in public/index.html server/waitlist.mjs deploy/landing/Caddyfile \
  deploy/landing/ruvee-landing-caddy.service deploy/landing/ruvee-waitlist.service; do
  [[ -f $STAGE/$f ]] || die "missing $STAGE/$f"
done
command -v caddy >/dev/null || die 'caddy is not installed'
[[ -x /usr/local/bin/node ]] || die '/usr/local/bin/node not found'
command -v tailscale >/dev/null || die 'tailscale is not installed'
[[ -f /etc/ruvee/caddy.env ]] || die '/etc/ruvee/caddy.env not found (vault not installed?)'

IFACE=$(ip -4 route show default | awk '{print $5; exit}')
PUBLIC_IP=$(ip -4 -o addr show dev "$IFACE" scope global | awk '{split($4,a,"/"); print a[1]; exit}')
TS4=$(tailscale ip -4)
TS6=$(tailscale ip -6)
[[ -n $IFACE && -n $PUBLIC_IP && -n $TS4 ]] || die 'could not work out the addresses'
echo "public: $PUBLIC_IP on $IFACE   tailnet: $TS4 $TS6"

say '1. Site files -> /opt/ruvee-landing'
install -d -m 0755 "$DEST" "$DEST/deploy"
rm -rf "$DEST/public.new" "$DEST/server.new"
cp -R "$STAGE/public" "$DEST/public.new"
cp -R "$STAGE/server" "$DEST/server.new"
chown -R root:root "$DEST/public.new" "$DEST/server.new"
find "$DEST/public.new" "$DEST/server.new" -type d -exec chmod 0755 {} +
find "$DEST/public.new" "$DEST/server.new" -type f -exec chmod 0644 {} +
rm -rf "$DEST/public" "$DEST/server"
mv "$DEST/public.new" "$DEST/public"
mv "$DEST/server.new" "$DEST/server"
install -m 0644 -o root -g root "$STAGE/deploy/landing/Caddyfile" "$DEST/deploy/Caddyfile"

say '2. Vault Caddy -> tailnet addresses only'
ts=$(date -u +%Y%m%dT%H%M%SZ)
cp -p /etc/ruvee/caddy.env "/etc/ruvee/caddy.env.bak-$ts"
bind="$TS4${TS6:+ $TS6}"
if grep -q '^RUVEE_CADDY_BIND=' /etc/ruvee/caddy.env; then
  sed -i "s|^RUVEE_CADDY_BIND=.*|RUVEE_CADDY_BIND=$bind|" /etc/ruvee/caddy.env
else
  printf '\n# Tailnet addresses only: ruvee.space is served publicly by ruvee-landing-caddy.\nRUVEE_CADDY_BIND=%s\n' "$bind" >>/etc/ruvee/caddy.env
fi

release_cf=/opt/ruvee/current/deploy/Caddyfile
install -d -m 0755 "$UNITS/ruvee-caddy.service.d"
if grep -q 'RUVEE_CADDY_BIND' "$release_cf"; then
  vault_cf=$release_cf
  rm -f /etc/ruvee/Caddyfile.vault
else
  vault_cf=/etc/ruvee/Caddyfile.vault
  grep -q '^	admin off$' "$release_cf" || die "unexpected $release_cf (no 'admin off' line)"
  sed 's|^	admin off$|	admin off\n	default_bind {$RUVEE_CADDY_BIND}|' "$release_cf" >"$vault_cf"
  chmod 0644 "$vault_cf"
fi
cat >"$UNITS/ruvee-caddy.service.d/10-tailnet-bind.conf" <<EOF
# Written by deploy/landing/install.sh: the tailnet addresses must exist before Caddy binds them.
[Unit]
After=tailscaled.service
Wants=tailscaled.service

[Service]
ExecStartPre=
ExecStartPre=/usr/bin/caddy validate --config $vault_cf --adapter caddyfile
ExecStart=
ExecStart=/usr/bin/caddy run --config $vault_cf --adapter caddyfile
EOF
systemctl daemon-reload
systemctl restart ruvee-caddy
sleep 3
systemctl is-active --quiet ruvee-caddy || die 'ruvee-caddy did not come back; see journalctl -u ruvee-caddy'
if ss -tlnH | awk '{print $4}' | grep -Eq '^(\*|0\.0\.0\.0|\[::\]):(80|443)$'; then
  ss -tlnp | grep -E ':(80|443) '
  die 'something still listens on 80/443 on every interface; not opening the firewall'
fi
ss -tlnH | awk '{print $4}' | grep -E ':(80|443)$' | sed 's/^/  vault listens on /'

say '3. Waitlist service'
install -m 0644 "$STAGE/deploy/landing/ruvee-waitlist.service" "$UNITS/ruvee-waitlist.service"
systemctl daemon-reload
systemctl enable --quiet ruvee-waitlist
systemctl restart ruvee-waitlist
for _ in 1 2 3 4 5 6 7 8 9 10; do
  curl -fsS http://127.0.0.1:4300/api/waitlist/health >/dev/null 2>&1 && break
  sleep 1
done
curl -fsS http://127.0.0.1:4300/api/waitlist/health >/dev/null || die 'waitlist health check failed'
echo '  waitlist healthy on 127.0.0.1:4300'

say '4. Firewall: 80/443 on the public address only'
ufw allow in on "$IFACE" to "$PUBLIC_IP" port 80 proto tcp comment 'ruvee.space landing' >/dev/null
ufw allow in on "$IFACE" to "$PUBLIC_IP" port 443 proto tcp comment 'ruvee.space landing' >/dev/null
ufw status | grep -E '(80|443)/tcp' | sed 's/^/  /'

say '5. Landing Caddy'
umask 022
printf '# Written by deploy/landing/install.sh\nRUVEE_LANDING_BIND=%s\nRUVEE_LANDING_ROOT=%s/public\n' \
  "$PUBLIC_IP" "$DEST" >/etc/ruvee/landing-caddy.env
install -m 0644 "$STAGE/deploy/landing/ruvee-landing-caddy.service" "$UNITS/ruvee-landing-caddy.service"
systemctl daemon-reload
systemctl enable --quiet ruvee-landing-caddy
systemctl restart ruvee-landing-caddy
sleep 3
systemctl is-active --quiet ruvee-landing-caddy || die 'ruvee-landing-caddy failed; see journalctl -u ruvee-landing-caddy'

say 'Done'
ss -tlnH | awk '{print $4}' | grep -E ':(80|443)$' | sed 's/^/  listening: /'
echo '  Certificate: journalctl -u ruvee-landing-caddy -f   (needs ruvee.space -> '"$PUBLIC_IP"' in DNS)'
