# Cazadescargas

Extensión para Chrome que encuentra los botones de descarga de cada página y descarga por ti.

## Qué hace

- **Encuentra las descargas.** Reconoce la palabra (descargar, download, bajar…), el icono de la flecha con bandeja y los enlaces directos a archivos. Los marca en la página y los lista en el panel.
- **Descarga sola en tus webs de confianza.** Activas el interruptor en una web y baja los archivos al entrar. En las demás, tú decides cuáles bajar.
- **Va a la opción que elijas.** Pulsa Mega, MediaFire, Google Drive, 1080p, 720p, MP4 o PDF, o escribe otra palabra. La extensión pulsa esa opción y sigue los pasos hasta el archivo.

## Instalar

1. Descarga `cazadescargas.zip` desde [la última versión](https://github.com/rubenx1303/cazadescargas/releases/latest) y descomprímelo en una carpeta que no vayas a borrar.
2. Abre `chrome://extensions` y activa **Modo de desarrollador**.
3. Pulsa **Cargar descomprimida** y elige la carpeta `cazadescargas`.
4. Recarga las pestañas que ya tuvieras abiertas.

Para actualizar, reemplaza los archivos de la carpeta y pulsa la flecha circular de Cazadescargas en `chrome://extensions`.

## Protecciones

- Cuando descarga sola, con «Bajar todo» o siguiendo una opción, solo admite vídeos, PDF, imágenes, audio, documentos y archivos comprimidos. Los programas (`.exe`, `.msi`…) quedan bloqueados.
- En automático baja 10 archivos por página como máximo (se puede cambiar) y no repite los ya descargados.
- No pulsa sola botones que también compren, suscriban o borren.
- Al seguir una opción, evita los botones que llevan a otra web, que suelen ser publicidad. Alguno puede colarse: revisa lo que descargas.
- Si aparece un captcha o un inicio de sesión, se para, te avisa y continúa cuando lo resuelves.

## Límites

- No descarga vídeos que solo se reproducen en la página (YouTube, Netflix y similares).
- No mira dentro de los marcos incrustados (`iframe`) de una página.
- Descarga solo contenido que tengas derecho a descargar.

## Privacidad

No envía datos a ningún servidor propio ni de terceros. Los ajustes, las webs de confianza y la lista de archivos ya descargados se guardan en tu navegador.

Permisos que pide:

| Permiso | Para qué |
| --- | --- |
| Acceso a las páginas web | Buscar los botones de descarga |
| Descargas | Bajar los archivos y bloquear los no permitidos |
| Pestañas | Seguir una descarga que se abre en otra pestaña |
| Almacenamiento | Guardar tus ajustes |

## Licencia

[MIT](LICENSE)
