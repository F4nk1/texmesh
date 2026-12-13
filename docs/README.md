# Documentación de TeXMesh

Bienvenido a la documentación modular de **TeXMesh**. Cada documento cubre una pieza concreta del sistema para que puedas leer solo lo que necesitas.

## Mapa de Lectura

| Documento | Qué explica | Ideal si... |
| :--- | :--- | :--- |
| [01 — Arquitectura General](./01-arquitectura.md) | Visión global, comparativa con Overleaf CE y stack elegido | Quieres entender la idea completa en 5 minutos |
| [02 — Red, Pool de Hosts y Failover](./02-red-y-failover.md) | Elección de Líder en Cloudflare D1, túneles directos y recuperación ante caídas | Quieres saber cómo funciona el dominio a $0/mes sin punto único de fallo |
| [03 — Sincronización y Datos](./03-sincronizacion-y-datos.md) | Yjs CRDT en 2 niveles, SQLite WAL, Blobs CAS SHA-256 y modo offline | Quieres entender cómo se guardan y fusionan los archivos |
| [04 — Compilación LaTeX y Seguridad](./04-compilacion-y-seguridad.md) | `latexmk` / multi-pasada, SyncTeX, Compile Workers, `bwrap`/Docker y watchdog | Vas a tocar el motor de compilación o el aislamiento |
| [06 — Desarrollo Local y Pruebas](./06-desarrollo-local.md) | Cómo correr 1 nodo, probar failover multi-nodo en local y ejecutar Vitest | Vas a programar o depurar el proyecto |
| [07 — Despliegue en Cloudflare ($0/mes)](./07-despliegue-cloudflare.md) | GoDaddy → Cloudflare Pages + Worker + D1 + Tunnels para el equipo | Vas a poner TeXMesh en producción para tu grupo |

## Documentación por Componente (Paquetes)

| Paquete | Documento | Descripción corta |
| :--- | :--- | :--- |
| `@texmesh/protocol` | [protocol.md](./05-componentes/protocol.md) | Tipos compartidos, framing binario WebSocket y JWT `EdDSA` |
| `@texmesh/latex-core` | [latex-core.md](./05-componentes/latex-core.md) | Gramáticas Lezer LaTeX/BibTeX, parsers de logs, SyncTeX y Outline |
| `@texmesh/edge` | [edge.md](./05-componentes/edge.md) | Cloudflare Worker, esquema D1, endpoints y mock local |
| `@texmesh/node` | [node.md](./05-componentes/node.md) | Servidor único multi-rol (Líder, Réplica, Local Offline y Worker) |
| `@texmesh/web` | [web.md](./05-componentes/web.md) | SPA React 19 + CodeMirror 6 + PDF.js + funcionalidades del IDE |
