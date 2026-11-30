# Security policy / Política de seguridad

[English](#english) · [Español](#español)

## English

### Reporting a vulnerability
**Please do not open a public issue for security problems.**
Report them privately through GitHub: **Security → Report a vulnerability**
(<https://github.com/nunez1822/ICCWorship/security/advisories/new>).

Please include the ICCWorship version, your Windows version, and the steps to reproduce.
You can expect a first reply within 7 days. Once a fix is released, we publish a GitHub Security Advisory
and credit you, unless you prefer otherwise.

### Supported versions
Only the **latest release** gets security fixes. Churches should update when a new version is announced
(Settings → About shows your version; the optional update check there can tell you when a new one is out).

ICCWorship is built on Electron, which supports only its latest three major versions. We upgrade Electron at
least every second major version so the app never runs on an unsupported Chromium.

### Threat model (what we protect against)
ICCWorship is an **offline** desktop app. It never needs the internet to run a service and sends no telemetry. Its network
surface is small, and most of it is on the church's local network:

| Surface | Who can reach it | Protection |
|---|---|---|
| Phone remote and stage display server (`http://<pc>:7272`, on by default) | Anyone on the same Wi-Fi/LAN | A 6-digit PIN is required for the phone remote **and** the stage display. PIN guessing is rate-limited and locked out. Requests are answered only for IP addresses, `localhost` and this computer's own name (alone or with a local suffix such as `.local`), never for other domain names, and browsers must come from its own pages, which blocks DNS rebinding and other websites. Phones receive only what their pages show: never file paths. Only slide images currently on screen can be downloaded, through opaque links. Malformed requests are refused without affecting the app. |
| The app itself | Whoever uses the PC | Sandboxed, isolated renderers. A strict content-security policy, no remote content, and no navigation away from the app's pages. Main accepts calls only from the app's own pages, and validates every id, path and setting. The pages load from the app's own `app://` address, never `file://`. Hardened Electron fuses: no "run as Node", no inspector, no extra `file://` privileges, and asar integrity is checked. |
| Optional update check and automatic updates (off by default) | Whoever controls this repository's releases | HTTPS to GitHub only, at most daily, never while something is on screen. Nothing is sent about you or your church (electron-updater's per-install id is replaced by zeros). The installed app downloads the installer named in the release's `latest.yml` and refuses it unless its SHA-512 matches; it installs only when ICCWorship closes with nothing on screen. Releases are built by CI with provenance and are immutable once published. Until the builds are code-signed, the update is only as trustworthy as the maintainer's GitHub account (protected by 2FA); signing will add a publisher check. |
| Optional YouTube downloads (Media → From YouTube; nothing happens until someone uses it) | Whoever controls the yt-dlp, Deno and ffmpeg releases on GitHub | The tools are not shipped: the first download fetches them over HTTPS from GitHub only (every redirect is checked; plain HTTP, other hosts, ports and credentials are refused), stops at the exact size expected, and uses a file only if its SHA-256 matches the one written in the app; installed files are hashed again before their first use in each session. yt-dlp then updates itself at most once a day from the yt-dlp project's own releases (its exact release URL, SHA-256 matching both its `SHA2-256SUMS` and GitHub's digest, never older), so that update **trusts the yt-dlp project's GitHub releases**. yt-dlp runs only when the operator downloads, with a fixed argument list: the pasted text is reduced to an 11-character video id and passed as `https://www.youtube.com/watch?v=<id>` after `--`; no config files, plugins, cookies or self-update; an environment built from scratch (its temp, profile and caches stay in the tools folder); killed with its process tree on Cancel and when the app closes. Logs never contain the link, video id, title or yt-dlp's output. See [ADR 0009](docs/adr/0009-youtube-downloads.md). |

**Known limits.** The LAN server uses plain HTTP, not HTTPS: phones can't trust a self-signed certificate
without warnings that volunteers would have to click through. So the PIN protects against other people on the
Wi-Fi *using* the remote, but someone who can capture traffic on the network could read it. Use a church
Wi-Fi with a password, or turn the server off in **Settings** if you don't use the phone remote or stage display.

Data is stored as plain JSON in `Documents\ICCWorship`. Anyone who can log in to that Windows account can read
it, including people directories and prayer requests. Use a Windows account with a password on the church PC.

## Español

### Cómo reportar una vulnerabilidad
**Por favor no abra un "issue" público para problemas de seguridad.**
Repórtelos en privado en GitHub: **Security → Report a vulnerability**
(<https://github.com/nunez1822/ICCWorship/security/advisories/new>).

Incluya la versión de ICCWorship, su versión de Windows y los pasos para reproducirlo.
Recibirá una primera respuesta en un plazo de 7 días. Cuando la corrección se publique, publicaremos un aviso
de seguridad en GitHub y le daremos crédito, a menos que prefiera lo contrario.

### Versiones con soporte
Solo la **última versión** recibe correcciones de seguridad. Actualice cuando se anuncie una versión nueva
(Ajustes → Acerca de muestra su versión; allí la búsqueda opcional de actualizaciones le avisa cuando hay una nueva).

ICCWorship usa Electron, que solo da soporte a sus tres últimas versiones mayores. Actualizamos Electron al
menos cada dos versiones mayores para que la app nunca use un Chromium sin soporte.

### Modelo de amenazas
ICCWorship es una app de escritorio **sin conexión**. Nunca necesita internet para un servicio y no envía telemetría. Su
superficie de red es pequeña, y casi toda está en la red local de la iglesia:

| Superficie | Quién la alcanza | Protección |
|---|---|---|
| Servidor del control remoto y la pantalla de escenario (`http://<pc>:7272`, activo por defecto) | Cualquiera en la misma Wi-Fi/red | Se necesita un PIN de 6 dígitos para el control remoto **y** la pantalla de escenario. Los intentos de adivinar el PIN tienen límite y bloqueo. Solo responde a las direcciones y nombres de esta computadora, y los navegadores deben venir de sus propias páginas, lo que bloquea "DNS rebinding" y otros sitios web. Los teléfonos reciben solo lo que muestran sus páginas: nunca rutas de archivos. Solo se pueden descargar las imágenes de las diapositivas que están en pantalla, mediante enlaces opacos. Las peticiones malformadas se rechazan sin afectar la app. |
| La app | Quien use la PC | Procesos de interfaz aislados (sandbox). Política de seguridad de contenido estricta, sin contenido remoto y sin navegar fuera de las páginas de la app. El proceso principal solo acepta llamadas de las páginas de la app y valida cada id, ruta y ajuste. Las páginas se cargan desde la dirección propia de la app (`app://`), nunca desde `file://`. "Fuses" de Electron reforzados: sin "ejecutar como Node", sin inspector, sin privilegios extra de `file://`, y se verifica la integridad del asar. |
| Buscar actualizaciones y actualizaciones automáticas (opcional, desactivada) | Quien controle las versiones publicadas de este repositorio | Solo HTTPS a GitHub, como máximo una vez al día, nunca mientras haya algo en pantalla. No se envía nada sobre usted ni su iglesia (el identificador por instalación de electron-updater se reemplaza por ceros). La app instalada descarga el instalador que indica el `latest.yml` de la versión y lo rechaza si su SHA-512 no coincide; solo se instala al cerrar ICCWorship sin nada en pantalla. Las versiones las compila CI con procedencia verificable y no se pueden cambiar una vez publicadas. Mientras las compilaciones no estén firmadas, la actualización es tan confiable como la cuenta de GitHub del responsable (protegida con 2FA); la firma añadirá una comprobación del editor. |
| Descargas de YouTube opcionales (Medios → Desde YouTube; no pasa nada hasta que alguien lo usa) | Quien controle las versiones de yt-dlp, Deno y ffmpeg en GitHub | Las herramientas no vienen con la app: la primera descarga las obtiene por HTTPS solo de GitHub (se revisa cada redirección; se rechazan HTTP, otros servidores, puertos y credenciales), se detiene en el tamaño exacto esperado y usa un archivo solo si su SHA-256 coincide con el escrito en la app; los archivos instalados se verifican de nuevo antes de su primer uso en cada sesión. Después yt-dlp se actualiza como máximo una vez al día desde las versiones del propio proyecto yt-dlp (su dirección exacta, SHA-256 que coincide con su `SHA2-256SUMS` y con el de GitHub, nunca más antigua), así que esa actualización **confía en las versiones de GitHub del proyecto yt-dlp**. yt-dlp solo se ejecuta cuando el operador descarga, con argumentos fijos: el texto pegado se reduce a un id de video de 11 caracteres y se pasa como `https://www.youtube.com/watch?v=<id>` después de `--`; sin archivos de configuración, complementos, cookies ni autoactualización; con un entorno creado desde cero (su temporal, perfil y cachés quedan en la carpeta de herramientas); se detiene con todos sus procesos al cancelar y al cerrar la app. Los registros nunca contienen el enlace, el id del video, el título ni la salida de yt-dlp. Vea el [ADR 0009](docs/adr/0009-youtube-downloads.md). |

**Límites conocidos.** El servidor de la red local usa HTTP, no HTTPS: los teléfonos no confían en un
certificado autofirmado sin advertencias que los voluntarios tendrían que aceptar. El PIN impide que otras
personas en la Wi-Fi *usen* el control remoto, pero alguien que pueda capturar el tráfico de la red podría
leerlo. Use una Wi-Fi con contraseña, o apague el servidor en **Ajustes** si no usa el control remoto ni la
pantalla de escenario.

Los datos se guardan como JSON en `Documentos\ICCWorship`. Cualquiera que entre a esa cuenta de Windows puede
leerlos, incluidos el directorio de personas y las peticiones de oración. Use una cuenta de Windows con
contraseña en la computadora de la iglesia.
