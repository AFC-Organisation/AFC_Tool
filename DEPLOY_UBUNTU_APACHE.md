# AFC Tool zelf hosten: Ubuntu Server 24.04 LTS + Apache2

Alternatief voor Vercel. De tool bestaat uit twee delen:

| Deel | Op Vercel | Op je eigen server |
|---|---|---|
| Website (React, `frontend/dist`) | statische hosting | **Apache** serveert de bestanden |
| `/api/mail` | serverless function | **Node-servertje** (`frontend/server/api-server.ts`), Apache stuurt `/api/` door |

De database, de login en de opslag blijven bij **Supabase**. Daar verandert niets aan.

```
Browser ──HTTPS──> Apache :443 ─┬─ /api/*  ──> Node 127.0.0.1:3001 ──> Postal / Supabase
                                └─ de rest ──> frontend/dist (index.html als fallback)
```

In de voorbeelden hieronder is `tool.afcgent.be` het domein en `/opt/afc-tool` de installatiemap. Vervang ze door je eigen waarden.

---

## 1. Pakketten installeren

```bash
sudo apt update && sudo apt install -y apache2 git curl ca-certificates
```

Ubuntu 24.04 levert Node 18 mee, en dat is te oud. Installeer **Node 24 LTS** via NodeSource. Die versie voert de TypeScript van het API-servertje rechtstreeks uit.

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs
node --version   # v24.x
```

## 2. Gebruiker en code

Maak een aparte systeemgebruiker aan, zodat de API niet als root draait:

```bash
sudo useradd --system --home /opt/afc-tool --shell /usr/sbin/nologin afc
sudo git clone https://github.com/AFC-Organisation/AFC_Tool.git /opt/afc-tool
sudo chown -R afc:afc /opt/afc-tool
cd /opt/afc-tool/frontend
sudo -u afc npm ci
```

Het repo is privé? Gebruik dan een *deploy key* (alleen lezen) of een fine-grained token.

## 3. `.env` aanmaken

```bash
sudo -u afc cp .env.example .env
sudo -u afc nano .env
sudo chmod 600 .env
```

| Variabele | Waarde |
|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | zoals nu (uit Supabase → Settings → API) |
| `VITE_PUBLIC_SITE_URL` | `https://tool.afcgent.be` (voor de feedback- en ticketlinks in QR-codes) |
| `PUBLIC_SITE_URL` | `https://tool.afcgent.be` (voor de ticketlinks in mails) |
| `POSTAL_BASE_URL`, `POSTAL_API_KEY`, `POSTAL_FROM`, `POSTAL_REPLY_TO` | je Postal-server (HTTP API) |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | mag leeg blijven, valt terug op de `VITE_`-varianten |
| `API_PORT` | optioneel, standaard `3001` |

> **Let op:** `VITE_`-variabelen worden tijdens het builden *in* de website gebakken. Pas je er een aan, dan moet je opnieuw builden (stap 4). De andere variabelen gelden na een herstart van de API (stap 5).

## 4. Website builden

```bash
cd /opt/afc-tool/frontend
sudo -u afc npm run build:web      # = vite build → frontend/dist
```

(`npm run build` voert eerst `tsc -b` uit. Dat faalt momenteel op oude typefouten in de codebase en is niet nodig om te builden.)

## 5. API als systemd-service

`/etc/systemd/system/afc-api.service`:

```ini
[Unit]
Description=AFC Tool API (/api/mail)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=afc
Group=afc
WorkingDirectory=/opt/afc-tool/frontend
ExecStart=/usr/bin/node --env-file=.env server/api-server.ts
Restart=on-failure
RestartSec=3
Environment=NODE_ENV=production
# Beveiliging
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadOnlyPaths=/opt/afc-tool

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now afc-api
sudo systemctl status afc-api           # moet "active (running)" zijn
curl -s -X POST http://127.0.0.1:3001/api/mail -d '{}'   # → {"error":"Niet ingelogd."}
```

De API luistert alleen op `127.0.0.1`, dus van buitenaf kan niemand ze rechtstreeks bereiken. Alle verkeer gaat via Apache.

## 6. Apache configureren

```bash
sudo a2enmod proxy proxy_http headers expires ssl rewrite
```

`/etc/apache2/sites-available/afc-tool.conf`:

```apache
<VirtualHost *:80>
    ServerName tool.afcgent.be
    DocumentRoot /opt/afc-tool/frontend/dist

    # ── API → Node-servertje ──
    ProxyPreserveHost On
    ProxyPass        /api/ http://127.0.0.1:3001/api/ timeout=120
    ProxyPassReverse /api/ http://127.0.0.1:3001/api/

    # ── Website (single-page app) ──
    <Directory /opt/afc-tool/frontend/dist>
        Require all granted
        Options -Indexes
        AllowOverride None
        # Elke onbekende URL (/events/..., /f/..., /dashboard) → index.html
        FallbackResource /index.html
    </Directory>

    # Gebuilde bestanden hebben een hash in hun naam → mogen lang gecachet worden
    <Directory /opt/afc-tool/frontend/dist/assets>
        Header set Cache-Control "public, max-age=31536000, immutable"
    </Directory>
    # index.html nooit cachen, anders zien mensen na een update de oude versie
    <Files "index.html">
        Header set Cache-Control "no-cache"
    </Files>

    # ── Beveiligingsheaders (zelfde als frontend/vercel.json) ──
    ServerSignature Off
    Header always set Strict-Transport-Security "max-age=31536000"
    Header always set X-Content-Type-Options "nosniff"
    Header always set Referrer-Policy "same-origin"
    Header always set Permissions-Policy "camera=(self), microphone=(), geolocation=(), payment=()"
    Header always set Cross-Origin-Opener-Policy "same-origin-allow-popups"

    # Enkel /embed/ mag in een iframe, en enkel op afcgent.be
    # (THE_REQUEST = de originele aanvraag; blijft gelijk na de omleiding naar index.html)
    Header always set X-Frame-Options "DENY" "expr=%{THE_REQUEST} !~ m#^\S+ /embed/#"
    Header always set Content-Security-Policy "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https://*.supabase.co; media-src 'self' blob:; connect-src 'self' data: blob: https://*.supabase.co wss://*.supabase.co; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'" "expr=%{THE_REQUEST} !~ m#^\S+ /embed/#"
    Header always set Content-Security-Policy "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https://*.supabase.co; media-src 'self' blob:; connect-src 'self' data: blob: https://*.supabase.co wss://*.supabase.co; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors https://afcgent.be https://www.afcgent.be" "expr=%{THE_REQUEST} =~ m#^\S+ /embed/#"

    # Ticketlinks bevatten een geheim token: niet in zoekmachines
    Header always set X-Robots-Tag "noindex, nofollow" "expr=%{THE_REQUEST} =~ m#^\S+ /(ticket|uitschrijven)/#"

    ErrorLog  ${APACHE_LOG_DIR}/afc-tool-error.log
    CustomLog ${APACHE_LOG_DIR}/afc-tool-access.log combined
</VirtualHost>
```

Apache (`www-data`) moet de bestanden kunnen lezen:

```bash
sudo chmod o+rx /opt/afc-tool /opt/afc-tool/frontend
sudo chmod -R o+rX /opt/afc-tool/frontend/dist
sudo a2dissite 000-default
sudo a2ensite afc-tool
sudo apache2ctl configtest && sudo systemctl reload apache2
sudo ufw allow 'Apache Full'    # als ufw aan staat
```

## 7. HTTPS (verplicht)

HTTPS is hier niet optioneel:
- **Microsoft-login** werkt alleen via `https://` (behalve op `localhost`);
- de **check-in scanner** krijgt alleen camera-toegang op een beveiligde verbinding.

```bash
sudo apt install -y certbot python3-certbot-apache
sudo certbot --apache -d tool.afcgent.be
```

Certbot maakt de `:443`-vhost aan, op basis van de config hierboven, en verlengt het certificaat automatisch.

> Draai je alleen op het **interne netwerk**, zonder publiek domein? Dan kan Let's Encrypt niet zomaar een certificaat uitgeven. Opties:
> - een DNS-challenge op je eigen domein (`certbot -d intern.afcgent.be --preferred-challenges dns`);
> - een **Cloudflare Tunnel**, waarbij de server geen open poorten nodig heeft.

## 8. Supabase en Microsoft

- **Supabase → Authentication → URL Configuration**
  - *Site URL*: `https://tool.afcgent.be`
  - *Redirect URLs*: voeg `https://tool.afcgent.be/dashboard` toe
- **Azure / Entra-app**: hier hoef je niets te wijzigen. De redirect-URI daar is de callback van Supabase (`https://<project>.supabase.co/auth/v1/callback`), en die blijft dezelfde.

## 9. Updates uitrollen

```bash
cd /opt/afc-tool
sudo -u afc git pull
cd frontend
sudo -u afc npm ci
sudo -u afc npm run build:web
sudo chmod -R o+rX dist
sudo systemctl restart afc-api
```

Bevat de update een databasemigratie? Run die in de Supabase SQL editor vóór de deploy, tenzij bovenaan het SQL-bestand iets anders staat. **v2.0.4 is zo'n uitzondering**: eerst deployen, dan `database/schema-migration-to-v204-security.sql` uitvoeren.

Draai na elke migratie `database/security-check.sql`. Geen rijen betekent dat alles in orde is.

### Database van nul opbouwen

Voer `database/schema-post-v2.sql` uit in de SQL editor van een nieuw, leeg Supabase-project. Dat bestand bevat alles, dus de migraties zijn dan niet nodig. Bovenaan staat wat je daarna zelf nog instelt.

Schrijf je een nieuwe migratie, verwerk ze dan ook in `schema-post-v2.sql` en controleer dat lokaal in `frontend/`:

```bash
npm run db:check
```

Vergelijken met de echte database kan ook: zie `database/schema-inventory.sql`.

## 10. Problemen oplossen

| Symptoom | Kijk hier |
|---|---|
| Mail versturen faalt | `journalctl -u afc-api -f` |
| 404 op `/events/...` na herladen | `FallbackResource` staat niet goed, of `a2ensite` is vergeten |
| 502/503 op `/api/...` | draait `afc-api`? → `systemctl status afc-api` |
| Login stuurt terug naar de Vercel-URL | Supabase *Site URL* / *Redirect URLs* (stap 8) |
| Camera werkt niet bij check-in | de site draait niet via HTTPS |
| Oude versie na een update | browsercache; staat `index.html` op `no-cache`? |
| Apache-fouten | `/var/log/apache2/afc-tool-error.log` |
