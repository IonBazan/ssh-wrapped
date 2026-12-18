# SSH Wrapped

Spotify Wrapped, but for the bots hammering your SSH port.

![SSH Wrapped](site/og.png)

It reads your sshd logs, works out who tried to get in, when, with which usernames and from where, and turns all of that into a story-style page you can tap through. The jokes depend on your actual numbers, so a quiet Raspberry Pi gets different punchlines than a VPS that gets hit a few thousand times a day. Hit "Remix" if you don't like the ones you got.

Inspired by [this post on r/selfhosted](https://www.reddit.com/r/selfhosted/comments/1ymj25w/did_you_check_your_ssh_wrapped_yet_s/) by [u/Far_Gate_3629](https://www.reddit.com/user/Far_Gate_3629/).

![A few of the slides](docs/preview.png)

## Make yours in the browser

The easiest way: **[ionbazan.github.io/ssh-wrapped](https://ionbazan.github.io/ssh-wrapped/)**

1. Pack up the logs on your server:

   ```sh
   # Debian, Ubuntu
   sudo tar czf ~/ssh-logs.tgz /var/log/auth.log* /var/log/fail2ban.log*
   # RHEL, Fedora, Alma, Rocky
   sudo tar czf ~/ssh-logs.tgz /var/log/secure* /var/log/fail2ban.log*
   # journald only
   sudo journalctl -t sshd -t sshd-session -t sshd-auth -o short-iso | gzip > ~/ssh-logs.gz
   ```

   No fail2ban? tar will complain about the missing file, which is fine.

2. Copy the file to your computer or phone (`scp you@server:ssh-logs.tgz .`).
3. Drop it on the page. `.tgz`, `.zip`, `.gz`, plain log files and whole folders all work.

The page reads the files in your browser and builds the report right there. Nothing is uploaded: the only things it loads are its own scripts, the font and the IP database, all from the same site, and its Content Security Policy blocks requests to anywhere else. You can also tap through the example reports there.

## Run it locally

Rather not move logs around, or want to script it? The same report can be made on the server itself. You need Node.js 18 or newer:

```sh
sudo npx github:IonBazan/ssh-wrapped
```

That writes `ssh-wrapped-2026.html` to the current directory. Copy it to your laptop or phone and open it in a browser. When run through sudo, the file is handed back to your own user.

Auth logs are normally only readable by root. On Debian and Ubuntu, members of the `adm` group can read them too, so this works without sudo:

```sh
sudo usermod -aG adm $USER   # log out and back in after this
npx github:IonBazan/ssh-wrapped
```

If `sudo npx` says the command is not found (common with nvm), use `sudo "$(which npx)" github:IonBazan/ssh-wrapped`.

### With Docker

Don't want Node on the server? This runs it in a throwaway container and drops the page in the current directory:

```sh
docker run --rm -v /var/log:/var/log:ro -v "$PWD":/out -w /out -e PUID=$(id -u) -e PGID=$(id -g) node:22-alpine npx -y https://codeload.github.com/IonBazan/ssh-wrapped/tar.gz/main
```

Logs are mounted read-only, and `PUID`/`PGID` make sure the page belongs to you instead of root. Any option works at the end of the line, for example `--year 2025`.

If your logs only live in journald, pipe them in instead (note the `-i`):

```sh
journalctl -t sshd -t sshd-session -o short-iso | docker run --rm -i -v "$PWD":/out -w /out -e PUID=$(id -u) -e PGID=$(id -g) node:22-alpine npx -y https://codeload.github.com/IonBazan/ssh-wrapped/tar.gz/main --stdin
```

### The browser version, on your own machine

`--serve` runs the same page as the website, IP database included, without needing anything from the internet afterwards:

```sh
npx github:IonBazan/ssh-wrapped --serve        # http://localhost:8022
```

Add `--host 0.0.0.0` to open it from other devices on your network (handy for phones), and `--port` to pick another port. In Docker:

```sh
docker run --rm -p 8022:8022 node:22-alpine npx -y https://codeload.github.com/IonBazan/ssh-wrapped/tar.gz/main --serve --host 0.0.0.0
```

Logs dropped into the page are still only read by the browser, not sent to the server.

## Try it without your own logs

There are a few made-up scenarios built in:

```sh
npx github:IonBazan/ssh-wrapped --demo siege --open
```

| Demo       | What it looks like                                                    |
|------------|-----------------------------------------------------------------------|
| `homelab`  | A home server for a few months, one ISP doing most of the damage      |
| `siege`    | A busy public VPS for a full year, fail2ban, and one login that should not have worked |
| `fortress` | Key-only logins on port 2222, so not a single password was ever tried |
| `lan`      | Every failed login comes from your own network                       |
| `friendly` | Almost all logins are yours, plus a few typos                        |
| `perfect`  | Only successful logins, nothing else                                  |
| `empty`    | No SSH activity at all                                                |

The same scenarios are in [`examples/`](examples) as real log files (rotated and gzipped like logrotate would leave them), together with the pages built from them. Download the repo and open `examples/index.html` to click through them.

## Where it reads from

With no options it looks for `/var/log/auth.log*` (Debian, Ubuntu) or `/var/log/secure*` (RHEL, Fedora, Alma, Rocky), including rotated and `.gz` files. If neither exists it asks journald instead. If `/var/log/fail2ban.log*` is readable, bans are counted too.

You can point it somewhere else:

```sh
ssh-wrapped -f /mnt/backup/logs/              # a directory
ssh-wrapped -f '/var/log/auth.log*'          # a wildcard
ssh-wrapped -f old.log -f older.log.gz       # several files
ssh-wrapped --journal                        # journald only
ssh-wrapped --fail2ban /var/log/fail2ban.log # fail2ban log elsewhere
journalctl -u ssh | ssh-wrapped --stdin      # anything you can pipe
```

Classic syslog lines (`Dec 16 20:01:02 ...`) don't include a year. It's guessed from the file date, which is fine for logs younger than a year. For older copies, pass `--log-year 2025`.

## Time frame

By default you get the calendar year of your most recent log entry (or last year, if it's the first week of January). To change it:

```sh
ssh-wrapped --year 2025
ssh-wrapped --since 2026-06-01 --until 2026-08-31
ssh-wrapped --last 90d        # also 12w, 6m, 1y
ssh-wrapped --all
```

Most distros only keep a few weeks of auth logs, so "the year" is often a lot shorter. The page shows the real date range it found.

## Countries and ISPs

Lookups are done offline with the free [DB-IP Lite](https://db-ip.com/db/lite.php) databases, which are bundled in [`geo/`](geo) (gzipped, about 10 MB). Nothing is looked up online. A GitHub Action refreshes them every month from the [ip-location-db](https://github.com/sapics/ip-location-db) releases and checks them against the published checksums. `npm run update-geo` does the same by hand.

You can use any MaxMind-format database instead, GeoLite2 included:

```sh
ssh-wrapped --geo-country GeoLite2-Country.mmdb --geo-asn GeoLite2-ASN.mmdb
```

Or skip it with `--no-geo`. Private and local addresses (LAN, Docker, VPN, Tailscale) are never looked up and get their own slide.

## Sharing

The page has a small toolbar:

- **Remix** picks different jokes for the same numbers
- **IPs** hides the last two parts of every attacker address
- **Save** saves the current slide as a 1080x1920 PNG
- **Save all** saves every slide, as a zip on desktop or straight to the share sheet on phones

Viewers that don't run JavaScript, like the preview in the iPhone Files app, show a still version instead: all the slides stacked as cards you can scroll through and screenshot. Open the file in a real browser for the animations and the buttons above.

The images are drawn by your browser from the page itself. There is no server, no upload and no tracking. Arrow keys, swipes and taps all work for moving between slides.

## Privacy

- Everything runs on your machine, or in your browser tab for the web version. The HTML file is fully self-contained (even the font) and makes no network requests.
- Only aggregated numbers end up in the page, not your log lines.
- Your own usernames and the server hostname are replaced with "your username" and "your hostname" if attackers tried them. Use `--no-redact` to show them.
- Addresses you successfully logged in from are never shown. The one exception is the "plot twist" slide: an outside address that failed at least 10 times and then got in. That one you probably want to know about.

## How things are counted

- **Failed login attempt**: one connection that tried to log in and didn't get in. A bot trying three passwords in one connection is one attempt and three guessed passwords.
- **Drive-by**: a connection that never got as far as a username (port scanners, banner grabbers, old clients that can't agree on a cipher).
- Hours and days use the server's local time, as written in the log.

Works with OpenSSH from the last decade or so, including the `sshd-session` process name used since OpenSSH 9.8, and with `message repeated N times` lines.

## All options

Run `ssh-wrapped --help` for the full list. A few more worth knowing:

- `-o, --out <file>` where to write the page
- `--json` also write the raw numbers as JSON
- `--open` open the page in your browser when done
- `--serve`, `--host`, `--port` run the browser version locally
- `-q` less output

## Development

```sh
git clone https://github.com/IonBazan/ssh-wrapped.git
cd ssh-wrapped
npm test
node bin/ssh-wrapped.js --demo homelab --open
node bin/ssh-wrapped.js --serve
```

There are no dependencies and no build step, just plain JavaScript, HTML and CSS:

- `src/` is shared by the CLI and the browser: parsing, analysis, the `.mmdb` reader and the archive reader. Only `cli.js`, `sources.js`, `geo.js`, `render.js`, `site.js` and `serve.js` use Node.
- `src/web/` is the report page itself.
- `site/` is the landing page. `npm run build-site` writes it to `_site/`, which is what GitHub Pages serves.

`npm run examples` regenerates the dummy logs and example pages in `examples/`.

## Credits

- The original idea and slide design: [u/Far_Gate_3629](https://www.reddit.com/user/Far_Gate_3629/) and their [SSH Wrapped post](https://www.reddit.com/r/selfhosted/comments/1ymj25w/did_you_check_your_ssh_wrapped_yet_s/) on r/selfhosted.
- IP to country and ASN data: [DB-IP](https://db-ip.com) Lite, licensed under CC BY 4.0.
- Font: [Montserrat](https://github.com/JulietaUla/Montserrat), SIL Open Font License (see `assets/`).

## License

MIT
