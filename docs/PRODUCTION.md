# Bus Logger rollout for db.losmi.rs

On 15 December 2026 the public [health check](https://db.losmi.rs/api/health) returned 200, the [Novi Sad manifest](https://db.losmi.rs/api/findmybus/catalog/manifest) reported `novi-sad-bc55ceae8b04411fc49da3c8`, and both city capability requests returned 404. These responses do not establish the installed binary or migration history. The local previous deployment copy ends at `1794009603_exit_next_day.js`.

## 1. Prepare and rehearse

Check the running service paths with `systemctl cat findmybus-pocketbase` and run its executable with `--version`. The tested pin is [PocketBase 0.39.11](https://github.com/pocketbase/pocketbase/releases/tag/v0.39.11). If versions differ, review intervening releases and test compatibility on a restored staging copy. Avoid a blind binary downgrade. Back up PocketBase, the old release and service configuration, including the original encryption key stored separately. Verify the restore and [storage limits](NETWORK-ROLLOUT.md#check-storage-limits-on-staging).

Use the [verified commit](NETWORK-ROLLOUT.md#1-verify-a-candidate) from this repository. Run the following from its root and replace `HOST` with the SSH destination. Start with an empty staging directory on the server. Git archives only the committed backend files, keeping local databases, executables and environment settings out of the transfer.

```sh
stage=$(mktemp -d)
git archive HEAD:pocketbase | tar -x -C "$stage"
rsync -a "$stage/" HOST:buslogger-stage/
```

## 2. Install the backend first

Pause public traffic. Repeat the rehearsed procedure with a fresh production backup. These commands assume the repository systemd layout. Keep any unrelated custom hooks and existing migrations. Compare any same-name files before replacing them.

```sh
cd ~/buslogger-stage
target=/opt/findmybus-pocketbase
sudo systemctl stop findmybus-pocketbase
sudo rsync -a --chown=root:root pb_hooks/ "$target/pb_hooks/"
sudo rsync -a --chown=root:root pb_migrations/ "$target/pb_migrations/"
sudo install -d -m 0755 /srv/buslogger-account
sudo install -m 0644 deploy/account/index.html deploy/account/confirm.js /srv/buslogger-account/
```

Move the old `pb_hooks/nearby.pb.js` and `pb_hooks/lib/nearby.js`, if present, outside the hooks tree. Remove `NSMART_API_KEY` from the service environment. Keep the original `pb_data`, ownership and `PB_ENCRYPTION_KEY`. Confirm the service user can read the installed files. Start with `sudo systemctl start findmybus-pocketbase` and check `sudo journalctl -u findmybus-pocketbase -n 80`. [PocketBase applies pending migrations on startup](https://pocketbase.io/docs/js-migrations/). Expect networks, public sharing, fleet and open logs through `1794009607_open_logs.js` if upgrading from 9603.

## 3. Restrict the public origin

Use the [Caddy site block](../pocketbase/deploy/Caddyfile.example) in place of the existing catch-all for this hostname. Keep unrelated sites intact. Bind PocketBase only to `127.0.0.1:8090`. Keep 8090 closed externally. The [method and path matchers](https://caddyserver.com/docs/caddyfile/matchers) allow only app operations. Native journal sync still needs GET and POST on `/api/realtime`. Browser traffic uses the same-origin Next.js proxy.

Set PocketBase's application URL to `https://db.losmi.rs` if using the default email templates. The included static files handle verification and password resets at `/_/#/auth/…` without exposing the dashboard. Review custom templates separately. Use the [PocketBase production settings](https://pocketbase.io/docs/going-to-production/) for rate limits, SMTP, backups, superuser IP restrictions and MFA. With Caddy directly facing the internet, configure PocketBase to use Caddy's [X-Forwarded-For](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy#defaults). If Next.js proxies the web app, check rate limits against its shared IP.

```sh
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

## 4. Verify and release

Use `ssh -N -L 127.0.0.1:18090:127.0.0.1:8090 HOST` for the private dashboard at `http://127.0.0.1:18090/_/` and catalog writes. The apps bundle both maps and station lists. For matching server refreshes publish [Novi Sad](TRANSIT-CATALOG-DEPLOYMENT.md) and [Belgrade](NETWORK-ROLLOUT.md#3-stage-and-activate-the-selector) through that tunnel. Keep the previous versions available.

Check health, both city capabilities and fleet reads, verification and reset emails, and a verified test account sync with `supportsOpenLogs: true` in the response. Confirm that direct collection reads, superuser login and public catalog writes return 404. Start a log, reopen it on another device, close it and verify only one entry exists. Release web and mobile clients after these checks. If migration fails before writes resume, restore the database and matching prior release together. After new writes, pause traffic, preserve the latest data and reconcile before rollback.
