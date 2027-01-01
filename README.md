# Charly-EvoBot

Bot de WhatsApp multi-dispositivo construido con **Node.js ESM (>=20)**, **@whiskeysockets/baileys** y la API de **EvoGB** (`https://api.evogb.org`).

## Requisitos

- Node.js `>= 20.0.0`
- Dependencias de npm (`npm install`)
- Una clave válida en `.env` (`EVO_API_KEY`)

## Instalación

```bash
cd charly-evobot
npm install
cp .env.example .env
```

Edita `.env` y configura:

- `EVO_API_URL`: URL base de EvoGB (por defecto `https://api.evogb.org`).
- `EVO_API_KEY`: Tu API key de EvoGB.
- `BOT_NAME`: Nombre del bot (por defecto `Charly-EvoBot`).
- `BOT_NUMBER`: Número del bot con código de país (opcional, para pairing code).
- `BOT_OWNER`: Número(s) de owner separados por coma (ej. `521234567890`).

## Arranque

```bash
# Arranque estándar (detecta sesión o pregunta QR / código)
npm start

# Vincular con código QR
npm run qr

# Vincular con código de 8 dígitos (pairing code)
npm run code

# Modo desarrollo con recarga automática
npm run dev

# Verificar sintaxis ESM de todos los archivos
npm run check
```

## Comandos incluidos

### Bot / Principal
- `.ping` / `.p` — Estado y latencia del bot.
- `.menu` / `.help` — Menú principal de comandos.

### Owner
- `.evocheck` / `.evohealth` — Verifica conectividad con la API de EvoGB (`/tools/brat`).

### Descargas (EvoGB)
- `.play <búsqueda|url>` / `.play2 <búsqueda|url>` — Audio o video de YouTube (`/dl/youtubeplay` con `x-api-key`).
- `.tiktok <url>` / `.tt` / `.tk` / `.tiktokv2` / `.tt2` — Descarga de TikTok (`/dl/tiktok` y `/dl/tiktokv2`).
- `.ytmp3 <búsqueda|url>` — Audio MP3 de YouTube (`/dl/ytmp3`).
- `.ytmp4 <búsqueda|url>` — Video MP4 480p de YouTube (`/dl/ytmp4`).
- `.instagram <url>` / `.ig <url>` — Descarga de Instagram (`/dl/instagram`).
- `.facebook <url>` / `.fb <url>` — Descarga de Facebook (`/dl/facebookv2`).
- `.spotify <búsqueda|url>` — Descarga de Spotify (`/dl/spotify`).
- `.mediafire <url>` / `.mf <url>` — Descarga de MediaFire (`/dl/mediafire`, sin apikey).
- `.drive <url>` — Descarga de Google Drive (`/dl/google-drive`).
- `.pinterest <búsqueda|url>` / `.pin` — Búsqueda o descarga de Pinterest (`/dl/pinterest`).

### Herramientas (EvoGB)
- `.brat <texto>` — Genera imagen/sticker estilo Brat (`/tools/brat`).
- `.ssweb <url>` — Captura de pantalla de sitio web (`/tools/ssweb`).
- `.translate [idioma] <texto>` / `.trad` — Traducción de texto (`/tools/translate`, sin apikey).

### Configuración / Moderación
- **Anti-link** (`config-antilink.js`): Hook `before` que bloquea enlaces externos de WhatsApp cuando `chat.antiLink` está activo, ignorando admins, `fromMe`, `isBaileys` y el enlace propio del grupo.
