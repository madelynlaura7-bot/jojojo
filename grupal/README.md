# Happy Warmi Spa – PWA offline-first

Página de una sola pantalla (sin scroll) para reservas de spa. Funciona sin internet, se puede instalar como app y guarda las citas en el dispositivo.

## Archivos

| Archivo | Para qué sirve |
|---|---|
| `index.html` | La app completa (HTML + CSS + JS) |
| `manifest.webmanifest` | Datos de instalación (nombre, colores, íconos) |
| `sw.js` | Service Worker: guarda la app en caché para uso offline |
| `icons/` | Íconos 192, 512, maskable, Apple y SVG |
| `.nojekyll` | Evita que GitHub Pages procese los archivos con Jekyll |

## Subir a GitHub (sin comandos)

1. Crea un repositorio nuevo en github.com (por ejemplo `Happy_Warmi_Spa`).
2. Pulsa **Add file → Upload files** y arrastra **el contenido** de esta carpeta (no la carpeta en sí), incluida `icons/`.
3. Pulsa **Commit changes**.
4. Ve a **Settings → Pages**, elige **Deploy from a branch**, rama `main`, carpeta `/ (root)` y guarda.
5. En 1–2 minutos tu página estará en `https://TU-USUARIO.github.io/Happy_Warmi_Spa/`.

## Subir a GitHub (con comandos)

```bash
git init
git add .
git commit -m "Happy Warmi Spa PWA"
git branch -M main
git remote add origin https://github.com/TU-USUARIO/Happy_Warmi_Spa.git
git push -u origin main
```

Luego activa Pages como en el paso 4.

## Cómo funciona el offline-first

- La primera visita (con internet) guarda toda la app en caché; desde ahí abre aunque no haya conexión.
- Las citas y eventos se guardan en `localStorage` del dispositivo, por eso reservar funciona sin red.
- Con internet, el Service Worker revisa en segundo plano si hay archivos nuevos y avisa al usuario.
- Las tipografías de Google se guardan al cargarlas una vez; sin ellas se usa una fuente del sistema.

## Probar

1. Abre la URL de GitHub Pages con Chrome.
2. DevTools → **Application** → *Service Workers* (debe aparecer activado) y *Manifest* (sin errores).
3. Marca **Offline** en *Network* y recarga: debe seguir funcionando.
4. Instala con el botón **Instalar App** o el ícono de instalar en la barra del navegador.

Para probar en local necesitas un servidor (los Service Workers no funcionan con `file://`): `python3 -m http.server 8080` y abre `http://localhost:8080`.

## Publicar cambios

Cada vez que edites un archivo, cambia `VERSION` en `sw.js` (`v1` → `v2`). Así los clientes descargan la versión nueva.

## Notas importantes

- **Datos locales:** cada dispositivo guarda sus propias citas. Para centralizarlas, pon la URL de tu API en `SYNC_URL` dentro de `index.html`; las citas pendientes se enviarán al volver la conexión (POST JSON).
- **Respaldo:** en el panel Admin, el botón *Respaldo JSON* descarga todas las citas y eventos.
- **Admin:** usuario `admin`, clave `warmi2026`. Es solo de demostración y es visible en el código; cámbiala y no la uses para proteger datos reales.
- Si borras los datos del navegador, se pierden las citas locales.
