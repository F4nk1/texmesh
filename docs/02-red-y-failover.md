# 02 — Red, Pool de Hosts y Failover ($0/mes)

El reto principal de alojar el sistema en máquinas del grupo sin pagar un VPS es simple: **¿qué pasa si se apaga la PC que estaba atendiendo el dominio?**

TeXMesh resuelve esto separando el **Plano de Control** (siempre vivo en Cloudflare Free) del **Plano de Datos** (servido directamente por el túnel del Líder activo).

---

## Separación Control Plane vs. Data Plane

1. **Cloudflare Pages (`latex.tudominio.com`):** sirve el HTML/JS/CSS estático. Aunque se apaguen todas las PCs del grupo, el dominio **nunca da Error 502**: la página sigue abriendo en modo offline.
2. **Cloudflare Worker + D1 (`packages/edge`):** guarda únicamente datos pequeños y críticos:
   - Usuarios, proyectos, miembros e invitaciones (cero *split-brain* de permisos).
   - Tabla de nodos activos (`nodes`) y la fila única `leader_lease`.
3. **Cloudflare Tunnel directo por nodo (`node-X.tudominio.com`):** el navegador consulta `GET /api/leader` (1 petición HTTP), recibe la URL del Líder actual y abre el **WebSocket Yjs y las descargas de PDF/imágenes directamente contra ese túnel**, sin pasar por el Worker.

> **¿Por qué no hacer proxy del WebSocket dentro del Worker?**
> Evita consumir la cuota gratuita de 100,000 requests/día del Worker, evita límites de CPU en tráfico binario grande y elimina desconexiones por recarga del Worker.

---

## Ciclo de Elección de Líder y Failover Automático

```mermaid
sequenceDiagram
    participant NA as Nodo A (Líder)
    participant NB as Nodo B (Réplica)
    participant D1 as Cloudflare Worker + D1
    participant WEB as Navegadores

    NA->>D1: POST /api/nodes/heartbeat (renueva lease cada 20s)
    NB->>D1: POST /api/nodes/heartbeat (recibe isLeader=false, leader=A)
    NB->>NA: Conecta /ws/replica + /ws/worker (replica Yjs/Blobs en vivo)
    WEB->>NA: WS /ws/project/:id (edición colaborativa en tiempo real)

    Note over NA: PC A se apaga o pierde internet abruptamente
    Note over D1: Expira leader_lease (TTL 60s)

    NB->>D1: POST /api/nodes/heartbeat (UPDATE atómico WHERE lease_expires_at < now)
    D1-->>NB: isLeader=true, term=term+1
    WEB->>D1: Al cerrarse WS, vuelve a consultar GET /api/leader
    D1-->>WEB: leaderUrl = node-b.tudominio.com (nuevo term)
    WEB->>NB: Reconecta WS + SyncStep1/SyncStep2 (0 pérdida de texto)
```

### Garantías del mecanismo
- **Elección atómica en D1:** si 5 réplicas detectan a la vez que el Líder cayó, solo **una** logra actualizar `leader_lease` donde `lease_expires_at < now`; el `term` sube en `+1`.
- **Step-down ordenado:** si el Líder se cierra normalmente (`SIGINT`/`SIGTERM`), llama a `POST /api/nodes/step-down` para expirar su lease de inmediato y el relevo ocurre en segundos.
- **Reincorporación sin conflictos:** cuando el viejo Líder vuelve a encenderse, detecta un `term` mayor, baja automáticamente a `REPLICA`, se conecta al nuevo Líder y fusiona cualquier cambio local vía **Yjs CRDT**.
- **Si llegan a apagarse TODAS las PCs (0 nodos activos):** la web en Cloudflare Pages avisa *"Offline (IndexedDB)"*, guarda las ediciones en el navegador y las sincroniza al volver la primera máquina.

---

## Verificación de cuotas gratuitas de Cloudflare

| Servicio | Límite gratuito | Uso típico (≤ 50 personas, ~10 hosts) |
| :--- | :--- | :--- |
| **Cloudflare Pages** | Tráfico ilimitado | SPA estática (~420 kB gzip) |
| **Cloudflare Workers** | 100,000 req/día | ~15k – 25k req/día (heartbeats + discovery + auth) |
| **Cloudflare D1** | 5M reads / 100k writes / 5 GB | < 30k reads, < 25k writes, < 5 MB |
| **Cloudflare Tunnel** | Gratis | 1 túnel nombrado por máquina del pool |

---

Siguiente lectura: [03 — Sincronización y Datos](./03-sincronizacion-y-datos.md)
