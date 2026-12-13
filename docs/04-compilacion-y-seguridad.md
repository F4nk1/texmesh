# 04 — Compilación LaTeX, Delegación y Seguridad

La compilación es el único componente realmente intensivo en CPU y disco (~5–6 GB de TeXLive). TeXMesh la desacopla para que **solo las máquinas que quieran instalar LaTeX compilen**, mientras el resto del equipo disfruta el mismo botón **Compilar**.

---

## Flujo de Compilación (Local vs. Delegada)

```mermaid
flowchart LR
    REQ["POST /api/projects/:id/compile"] --> BROKER["CompileBroker (en el Líder)"]
    BROKER -->|"Dueño en localhost\ny tiene TeXLive"| LOCAL["LatexCompileRunner local"]
    BROKER -->|"Usuario web o nodo\nsin TeXLive"| PICK["Elegir Compile Worker\n(afinidad de caché + menor carga)"]
    PICK -->|"WS /ws/worker"| WORKER["PC Compañero (SHARE_COMPILER=true)"]
    WORKER -->|"1. GET blobs faltantes"| CAS["CAS del Líder"]
    WORKER -->|"2. Compila en bwrap/Docker"| SBX["Sandbox Aislado"]
    WORKER -->|"3. PUT PDF + .synctex.gz"| CAS
    BROKER -->|"Broadcast compile:finished"| ROOM["Todos los clientes en la sala"]
```

### Optimizaciones clave
- **Materialización incremental:** en `<DATA_DIR>/work/<projectId>` solo se reescriben los archivos cuyo hash SHA-256 cambió desde la última compilación, preservando `.aux`/`.bbl` para compilaciones de ~1–2 segundos.
- **Afinidad de caché en delegación:** `CompileBroker` recuerda qué Worker compiló recientemente cada `projectId` y prioriza enviarle las siguientes compilaciones mientras siga conectado y con capacidad libre.
- **Auto-detección de `latexmk` con fallback nativo:**
  - Si `latexmk` está instalado, se usa directamente (`-pdf` / `-xelatex` / `-lualatex`).
  - Si no está instalado (p. ej. instalaciones mínimas de TeXLive), `LatexCompileRunner` ejecuta automáticamente un **pipeline multi-pasada nativo**: primera pasada de `pdflatex`/`xelatex`/`lualatex` → detección y ejecución de `biber` o `bibtex` si aplica → hasta 3 re-pasadas si el `.log` pide recalcular referencias cruzadas.
- **Purga defensiva:** ante cualquier error fatal, se eliminan archivos auxiliares (`.aux`, `.toc`, `.out`, `.bbl`, `.fdb_latexmk`) para que el siguiente intento no quede atrapado en caché corrupta.

---

## SyncTeX Bidireccional

Cada compilación pasa `-synctex=1`, generando `<main>.synctex.gz` que se guarda en CAS junto al PDF:

- **Código → PDF (`POST /api/projects/:id/synctex/forward`):** ejecuta `synctex view -i <line>:<col>:<file> -o <main>.pdf`, parsea las cajas `(page, h, v, width, height)` y resalta la región exacta en `PdfViewer`.
- **PDF → Código (`POST /api/projects/:id/synctex/inverse`):** al hacer doble clic en cualquier página del visor PDF, calcula las coordenadas en puntos `(page, x, y)`, ejecuta `synctex edit` y abre el archivo/línea exacta en CodeMirror 6.

---

## Modelo de Seguridad y Aislamiento

LaTeX puede ejecutar comandos arbitrarios (`\write18`), leer archivos del host (`\input{/etc/passwd}`) o entrar en bucles infinitos (`\loop\iftrue\repeat`).

> **Nota crítica sobre TeX Live 2026:** A partir de TeX Live 2026, `openin_any = p` en `texmf.cnf` dejó de tener efecto (*no-op*). Por lo tanto, el aislamiento a nivel de sistema operativo (**Bubblewrap** o **Docker**) es obligatorio para proteger los archivos del host.

### Defensas aplicadas en capas
1. **Regla estricta de trabajos compartidos (`isSharedJob: true`):** cuando `SHARE_COMPILER=true`, el runner **rechaza** ejecutar compilaciones si no hay un sandbox real disponible (`bwrap` funcional o Docker).
2. **Bubblewrap (`SANDBOX_DRIVER=bwrap`, recomendado en Linux):**
   - Arranque en ~5–10 ms sin daemon ni `/var/run/docker.sock`.
   - `--unshare-net` (sin acceso a red) y `--unshare-pid` + `--die-with-parent`.
   - Monta en solo lectura únicamente `/usr`, `/bin`, `/lib`, `/lib64`, `/etc/texmf`, `/etc/fonts`, `/etc/ld.so.cache`, `/etc/localtime` y `/var/lib/texmf`. **No monta `/etc/passwd` ni `/home`.**
   - Solo `<workDir>` está en lectura/escritura como `/work`, más un `/tmp` efímero en `tmpfs`.
3. **Docker (`SANDBOX_DRIVER=docker`, portable a macOS/Windows):**
   - `--network=none --read-only --tmpfs /tmp --memory=1024m --cpus=2 --pids-limit=128 --cap-drop=ALL --security-opt=no-new-privileges`.
4. **Endurecimiento de TeX:**
   - Siempre se pasa `-no-shell-escape` y un `texmf.cnf` propio con `shell_escape = f` y `shell_escape_commands =`.
   - Validación anti *path-traversal* (`resolveSafeProjectPath`) en todas las rutas de archivos y ZIPs.
5. **Protección de recursos:**
   - **Watchdog `SIGKILL`** al grupo de procesos (`-pid`) tras `COMPILE_TIMEOUT_MS` (por defecto 60 s).
   - **Logs acotados a 2 MiB** en RAM para evitar ataques de memoria por salida infinita.

---

Siguiente lectura: [Documentación por Componentes](./05-componentes/protocol.md)
