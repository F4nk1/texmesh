# 03 — Sincronización y Datos

TeXMesh evita sincronizar archivos sueltos con *file watchers* frágiles y centraliza el almacenamiento de cada nodo en **SQLite WAL + disco CAS**, combinándolo con **Yjs CRDT en 2 niveles**.

---

## Modelo de Sincronización en 2 Niveles (Yjs)

Para evitar cargar en memoria proyectos enteros con decenas de archivos o imágenes, cada proyecto se divide en dos capas:

| Nivel | Identificador (`docId`) | Qué contiene | Cuándo se carga |
| :--- | :--- | :--- | :--- |
| **Nivel 1 — Manifiesto** | `__manifest__` | `Y.Map('files')` indexado por `fileId` (UUID inmutable) + `Y.Array('comments')` con anclas `Y.RelativePosition` | Al entrar al proyecto |
| **Nivel 2 — Documentos** | `doc_<id>` | `Y.Text('source')` con el texto de un archivo (`.tex`, `.bib`, `.sty`, etc.) | Perezosamente al abrir el archivo (y `.bib` en segundo plano para `\cite`) |
| **Capa Volátil** | `Awareness` / `ROOM_EVENT` | Cursores, selecciones, nombres, estado de compilación | Solo en memoria (no se persiste) |
| **Binarios (Fuera del CRDT)** | `blobHash` (SHA-256) | Imágenes (`.png`, `.pdf`, `.eps`), PDF compilado, `.synctex.gz` | Por HTTP binario bajo demanda |

### Por qué indexar por `fileId` inmutable
Si Ana renombra `intro.tex` → `chapters/intro.tex` offline mientras Carlos edita el texto de `intro.tex`, ambos trabajan sobre el mismo `docId` / `fileId`. Al reconectar, el archivo queda renombrado **y** conserva todas las ediciones de ambos sin duplicados.

---

## Persistencia en SQLite WAL (`node:sqlite`)

Cada nodo (`packages/node`) guarda su base local en `<DATA_DIR>/node.db` usando el módulo nativo `node:sqlite` (`DatabaseSync`) en modo **WAL**:

- `local_projects`: caché de metadatos del proyecto (`main_file`, `compiler`).
- `yjs_docs`: estado binario compacto `(project_id, doc_id, state BLOB)`.
- `snapshots`: versiones guardadas con etiqueta, autor y contenido para restauración.
- `compile_results`: historial de compilaciones (PDF hash, SyncTeX hash, log, duración, nodo ejecutor).
- `kv_meta`: clave pública JWKS del Edge cacheada para poder verificar JWTs incluso **offline**.

### Flush agrupado (sin escribir por cada tecla)
Los `Y.Doc` activos viven en RAM en `YjsHub` y marcan un flag `dirty = true` al cambiar. Un temporizador persiste en bloque (`BEGIN IMMEDIATE ... COMMIT`) cada **1.5 segundos** (o al desconectarse un cliente), manteniendo latencia < 2 ms sin saturar disco.

---

## Almacenamiento Binario CAS (`/data/blobs`)

Todos los binarios se guardan direccionados por su hash SHA-256:
```text
data/blobs/
└── a3/
    └── 9f/
        └── a39f...64chars...
```

- **Deduplicación automática:** subir la misma imagen en 3 proyectos ocupa espacio una sola vez.
- **Integridad verificada:** cada transferencia verifica el SHA-256 antes de mover el archivo temporal atómicamente (`rename`).
- **Cache HTTP inmutable:** `GET /api/blobs/:hash` responde con `ETag` y `Cache-Control: public, max-age=31536000, immutable`.

---

## Reconciliación Offline y Anti-Eco

1. **Prevención de bucles infinitos (`origin`):**
   - Cuando llega un update desde el Líder hacia una Réplica, se aplica con `origin = 'upstream-leader'`.
   - `YjsHub` propaga el update a las pestañas locales (`localhost`), pero **no** lo devuelve al Líder.
2. **Handshake bidireccional al reconectar:**
   - Al reconectar tras trabajar offline, el cliente (navegador o Réplica) envía `SYNC_STEP_1(stateVector)`.
   - El servidor responde con `SYNC_STEP_2(diff servidor → cliente)` **y** envía su propio `SYNC_STEP_1` si el documento no estaba abierto en esa conexión, provocando que el cliente responda `SYNC_STEP_2(diff cliente → servidor)`.
3. **Reconciliación de blobs offline:**
   - Al reconectar, la Réplica compara los `blobHash` del manifiesto contra su CAS local: descarga del Líder lo que le falta y usa `POST /api/blobs/missing` + `PUT /api/blobs/:hash` para subir al Líder los binarios creados offline.

---

Siguiente lectura: [04 — Compilación LaTeX y Seguridad](./04-compilacion-y-seguridad.md)
