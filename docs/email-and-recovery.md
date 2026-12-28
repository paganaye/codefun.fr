# Email delivery and account recovery

This document covers how Codefun sends recovery emails and how the production
setup works on the server. The short API summary and the SMTP environment
variables also live in [server.md](server.md).

## Recovery flow

- `players/p<uid>/secret.json` holds `email` and `recoveryCodes`. `player.json`
  stays public; `publicPlayer` strips auth fields.
- A signed-in player sets the address from the in-game Options menu
  (`User settings > Recovery email`), which sends `PUT /api/me` with `{ email }`.
  The address is trimmed, lowercased, validated, and must be unique across all
  `players/p*` accounts (`409 email already used` when taken).
- Email verification was explicitly skipped for now. An account can therefore
  claim an address it does not control. This is a known limitation.
- The `Forgot password?` button on the `Existing player` screen calls
  `POST /api/recovery/request` with `{ email }`. The response is always
  `200 { ok: true }` for a valid address when mail is configured, whether or
  not an account matches, to avoid account enumeration.
- When an account matches, the server creates a 32-byte single-use code, keeps
  only its SHA-256 hash and a 30-minute expiry in `secret.json`, and emails
  `CODEFUN_PUBLIC_URL/?recover=<code>`.
- Opening that link is handled by `PlayerLogin` when signed out and by
  `AccountSwitcher` when signed in. The client calls
  `POST /api/recovery/:code`; a valid code is removed, a fresh token is issued,
  and the identity is stored in local storage. Existing tokens are kept valid.
- A code is accepted once. Expired or unknown codes return `404`.

| Method | Route | Notes |
|---|---|---|
| GET | `/api/me` | includes the caller's own `email` |
| PUT | `/api/me` | `{ email }` saves the recovery address |
| POST | `/api/recovery/request` | `{ email }`, no auth; `503` if mail is not configured |
| POST | `/api/recovery/:code` | consumes a link and returns `{ token, player }` |

## SMTP configuration

`server/mailer.mjs` uses `nodemailer`. See the environment table in
[server.md](server.md) for `CODEFUN_SMTP_*`, `CODEFUN_MAIL_FROM`, and
`CODEFUN_PUBLIC_URL`.

- `CODEFUN_MAIL_FROM` and an SMTP host are required; otherwise
  `createMailer()` returns `null` and recovery requests answer
  `503 email unavailable`.
- The current mailer has one transport. It does not implement the fallback
  relay that `formulairebleu.fr` uses.
- The actual From header and envelope sender both use `CODEFUN_MAIL_FROM`.
- The local Hestia/Exim SMTP server uses a self-signed certificate. Codefun
  therefore sets `CODEFUN_SMTP_TLS_REJECT_UNAUTHORIZED=false`.

## Production setup (codefun.fr)

Connection: `ssh debian@ganaye.com` (the deploy account has passwordless sudo).

- checkout: `~/apps/codefun-main`
- data: `~/data/codefun-main/deltastore`
- service: `codefun-main` (port 3004, `127.0.0.1`)
- deploy: pushing `main` to GitHub runs the `Deploy` workflow, which executes
  `ssh debian@ganaye.com "deploy main"`. That runs `~/deploy-codefun.sh main`:
  fetch/reset, `pnpm install --frozen-lockfile`, `pnpm build`, restart the
  service, then poll `/api/health`.
- direct data edits are possible but must respect the
  `{ revision, content }` envelope: increment `revision` and write atomically.
  Read `~/.bash_history` / the checkout only for procedures, never credentials.

The same server runs Hestia/Exim for several domains (including `codefun.fr`
and `formulairebleu.fr`) and a separate Mailu instance for `ganaye.com`.
`formulairebleu.fr` sends through the local relay with a fallback provider;
Codefun currently uses only the local relay.

### codefun mailbox

`codefun.fr` already existed as a Hestia mail domain with zero accounts. Create
the technical sender with:

```bash
sudo /usr/local/hestia/bin/v-add-mail-account pascalfr codefun.fr notification <password>
sudo /usr/local/hestia/bin/v-change-mail-account-password pascalfr codefun.fr notification <password>
```

`codefun.fr` MX points to OVH, not to this server. The local mailbox is used
for sending and local bounces; replies and inbound mail go to OVH. There is no
`@codefun.fr` mailbox on OVH by default.

### systemd setup

SMTP credentials and options live in a root-only file, not in the checkout:

```text
/etc/codefun/smtp.env         # root:root, mode 600
```

The service reads it through a drop-in:

```ini
# /etc/systemd/system/codefun-main.service.d/smtp.conf
[Service]
EnvironmentFile=/etc/codefun/smtp.env
```

The file contains (password omitted here):

```text
CODEFUN_SMTP_HOST=127.0.0.1
CODEFUN_SMTP_PORT=587
CODEFUN_SMTP_SECURE=false
CODEFUN_SMTP_TLS_REJECT_UNAUTHORIZED=false
CODEFUN_SMTP_USER=notification@codefun.fr
CODEFUN_SMTP_PASS=<generated password>
CODEFUN_MAIL_FROM="Codefun <notification@codefun.fr>"
CODEFUN_PUBLIC_URL=https://codefun.fr
```

Apply changes with:

```bash
sudo systemctl daemon-reload
sudo systemctl restart codefun-main
```

Verify that the running process sees the variables without printing secrets:

```bash
pid=$(systemctl show codefun-main -p MainPID --value)
sudo tr '\0' '\n' < /proc/$pid/environ | grep '^CODEFUN_SMTP_' | cut -d= -f1
```

### Testing delivery

Trigger a recovery email:

```bash
curl -sS -X POST https://codefun.fr/api/recovery/request \
  -H 'content-type: application/json' \
  --data '{"email":"<address>"}'
```

Follow the service and Exim:

```bash
sudo journalctl -u codefun-main -n 50 --no-pager
sudo tail -f /var/log/exim4/mainlog
```

A successful send from the local relay shows `<= notification@codefun.fr` and
then `=> <recipient> ... 250 ... OK`. A Gmail `550-5.7.26 ... sender is
unauthenticated` means SPF/DKIM are missing or wrong.

## Setting a recovery email directly in production data

Normally the player sets the address from the in-game Options menu. For a bootstrap
account such as the admin `p1`, or when the account is locked out, an operator
can set it directly:

1. Open `~/data/codefun-main/deltastore/store/players/p<uid>/secret.json`.
2. Check that no other `players/p*/secret.json` already uses the address.
3. Set `content.email` to the normalized address, increment the top-level
   `revision`, and write the file atomically (temp file in the same directory,
   then rename). Preserve the existing formatting and permissions.
4. Check `systemctl is-active codefun-main` and `/api/health`.

This is how `p1` received its recovery address before the recovery UI was
deployed. Do not put the owner's personal address or any SMTP password in the
repository.

## DNS authentication

Gmail rejects mail whose sender domain is not authenticated. On the first
attempt it returned `DKIM = did not pass` and `SPF [codefun.fr] = did not
pass`. Publishing the DKIM record fixed delivery; the SPF record is still worth
updating.

DNS for `codefun.fr` is managed at OVH (`ns17.ovh.net` / `dns17.ovh.net`). Add
or update these records in the OVH DNS zone:

```dns
@               IN TXT "v=spf1 include:mx.ovh.com ip4:51.210.242.173 ip6:2001:41d0:404:200::9295 -all"
mail._domainkey IN TXT "<DKIM value from Hestia>"
```

Rules and pitfalls:

- Keep only one SPF TXT record at `@`. Do not leave the old
  `v=spf1 include:mx.ovh.com -all` next to the new one.
- The DKIM selector is `mail`, so the record name is `mail._domainkey`.
- The DKIM value is longer than 255 bytes. In a zone file, split it into
  several quoted strings of at most 255 bytes each; DNS concatenates them.
  OVH rejected a single 410-byte TXT value with `dns_rdata_fromtext ... syntax
  error`.
- Get the DNS-ready value with:
  `sudo /usr/local/hestia/bin/v-list-mail-domain-dkim-dns pascalfr codefun.fr`.
  Do not use `v-list-mail-domain-dkim`: it prints the private key.
- If a private DKIM key is printed or leaked, rotate it with
  `v-delete-mail-domain-dkim` followed by `v-add-mail-domain-dkim`, then publish
  the new `v-list-mail-domain-dkim-dns` value.
- Check propagation with `dig +short TXT mail._domainkey.codefun.fr` and
  `dig +short TXT codefun.fr`.
- DKIM alone was enough for Gmail to accept the recovery email, even while the
  SPF record still pointed only to OVH. Add the SPF modification anyway.
