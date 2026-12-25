# ruvee.space landing page

The public landing page (`apps/landing/public`) and its waitlist service
(`apps/landing/server/waitlist.mjs`) run on the rehearsal host next to the private vault.

| Piece                       | Listens on                         | Notes                                      |
| --------------------------- | ---------------------------------- | ------------------------------------------ |
| `ruvee-landing-caddy`       | public address, 80 and 443         | Let's Encrypt certificate for ruvee.space  |
| `ruvee-waitlist`            | 127.0.0.1:4300                     | emails in `/var/lib/ruvee-waitlist/`       |
| `ruvee-caddy` (the vault)   | tailnet addresses only, 80 and 443 | `RUVEE_CADDY_BIND` in `/etc/ruvee/caddy.env` |

The vault's Caddy used to listen on every interface and relied on `ufw` dropping the internet.
Opening 443 for the landing page would have let anyone reach the vault on the public address by
asking for its `*.ts.net` name (which is in the public certificate logs). `install.sh` therefore
binds the vault to the tailnet first, checks that nothing listens on every interface, and only
then opens the firewall.

## DNS (Namecheap)

| Type  | Host | Value           |
| ----- | ---- | --------------- |
| A     | @    | `<public-ip>`   |
| CNAME | www  | ruvee.space.    |

No AAAA record: the host has no public IPv6 address.

## Install or update

From the Mac, with `host` set to the operator login on the host's tailnet name:

```sh
host='ops@<host>.<tailnet>.ts.net'
rsync -a --delete apps/landing/public apps/landing/server "$host:ruvee-landing/"
rsync -a deploy/landing "$host:ruvee-landing/deploy/"
ssh -t "$host" 'sudo bash ~/ruvee-landing/deploy/landing/install.sh'
```

The script is safe to run again for every site update.

## Checks

- `curl -sI https://ruvee.space` answers 200 with the CSP and HSTS headers.
- From outside the tailnet the vault must not answer on the public address:
  `curl -m 5 --resolve <host>.<tailnet>.ts.net:443:<public-ip> https://<host>.<tailnet>.ts.net/`
  fails to connect.
- Waitlist count: `sudo wc -l /var/lib/private/ruvee-waitlist/waitlist.jsonl`.

## Rolling back

```sh
sudo systemctl disable --now ruvee-landing-caddy ruvee-waitlist
sudo ufw delete allow in on <iface> to <public-ip> port 80 proto tcp
sudo ufw delete allow in on <iface> to <public-ip> port 443 proto tcp
```

`<iface>` and `<public-ip>` are the values `install.sh` printed on its `public:` line.
The vault stays on the tailnet addresses, which is safe to keep. To restore its previous
behaviour as well, delete `/etc/systemd/system/ruvee-caddy.service.d/10-tailnet-bind.conf`,
restore the newest `/etc/ruvee/caddy.env.bak-*`, then `sudo systemctl daemon-reload` and
`sudo systemctl restart ruvee-caddy`.
