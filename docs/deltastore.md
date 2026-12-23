# DeltaStore

Generic file API for incremental JSON updates and raw file uploads. It has no knowledge of games, maps or assets.

Test page: `http://localhost:5173/deltastore` (`pnpm dev`). Files are stored under `deltastore/` at the project root.

## Revisions

Every file has an incremental integer revision starting at `1`. A mutation must provide the base revision it started from. If the stored revision differs, the server returns `409` with the current revision.

JSON files use an envelope:

```json
{ "revision": 3, "content": {} }
```

The API exposes only `content`; `revision` stays at the root. JSON bodies use `{ baseRevision, ... }` where `baseRevision` is an integer or `null` for creation.

Binary files are stored with a companion JSON file. The companion always has `binary: true`; `content` is optional metadata and is preserved by binary updates.

```json
{
  "revision": 3,
  "binary": true,
  "content": {
    "format": "codefun-audio@1",
    "id": "bensound_acousticbreeze"
  }
}
```

Raw uploads use the `If-Match` header with an integer revision. A missing `If-Match` means an unconditional write.

## JSON

```text
GET    /api/deltastore/json?path=relative/file.json
PUT    /api/deltastore/json?path=relative/file.json
       body: { baseRevision: integer | null, content: any }
PATCH  /api/deltastore/json?path=relative/file.json
       body: { baseRevision: integer, operations: Operation[] }
DELETE /api/deltastore/json?path=relative/file.json
```

An operation is `{ op: "set", path, value }` or `{ op: "delete", path }`. Paths are JSON Pointers (`/cells/1,6,0/decor`). A `PATCH` is applied atomically under a per-file lock.

Responses: `{ path, revision, applied? }`. `PUT` returns `201` on creation, `200` otherwise. `DELETE` removes the file and any empty parent directories up to `deltastore/`.

## Files

```text
GET    /api/deltastore/file?path=relative/file.bin
HEAD   /api/deltastore/file?path=relative/file.bin
PUT    /api/deltastore/file?path=relative/file.bin
       raw bytes, optional If-Match: <integer revision>
DELETE /api/deltastore/file?path=relative/file.bin
```

Responses: `{ path, revision, size, created? }`. `GET`/`HEAD` expose the revision in `ETag`.

## Directories

```text
GET /api/deltastore/list?path=demo
GET /api/deltastore/list?path=          // root
```

Returns direct children only:

```json
{
  "path": "demo",
  "entries": [
    { "name": "doc.json", "path": "demo/doc.json", "kind": "file", "revision": 2, "size": 251 },
    { "name": "upload.bin", "path": "demo/upload.bin", "kind": "file", "revision": 1, "size": 1572 },
    { "name": "sub", "path": "demo/sub", "kind": "directory", "revision": null }
  ]
}
```

Binary companions such as `upload.bin.json` are hidden when the matching binary is present.

## Socket.IO

After each successful mutation, the server emits `deltastore-updated` on the existing Socket.IO connection with `{ resource, method, path, revision, ... }`.

## Socket.IO watch

Subscriptions are scoped to the socket and are removed automatically on disconnect. Directory watching is non-recursive. API mutations emit semantic change events directly.

```text
client -> deltastore-watch
  { path: "demo/doc.json" }                 // file
  { path: "demo" }                          // direct children only
  ack: { ok: true, subscriptionId, path }

server -> deltastore-changed
  {
    subscriptionId,
    path,
    revision,
    change: { type, ... },
    actor,
    at
  }

client -> deltastore-unwatch
  { subscriptionId }
  { all: true }
  ack: { ok: true }
```

Change types: `json.create`, `json.replace`, `json.patch` with `operations`, `json.delete`, `file.create`, `file.replace` with `size`, `file.delete`, and `external` for manual edits observed by the local development watcher.

The `fs.watch` fallback only runs when the server is loopback and the Socket.IO origin is `http://localhost:5173` or `http://127.0.0.1:5173`. It is disabled on dev/prod sites.

## Security

DeltaStore API routes require the existing bearer token on remote requests. An unauthenticated bypass is accepted only when both the Host is loopback and the TCP peer is loopback, which covers local Vite development.

HTTP endpoints are admin-only: an authenticated non-admin player receives `403`, and remote anonymous requests receive `401`. The local loopback bypass remains for development on `localhost:5173`.

The DeltaStore class is also a server-side library: internal server code is expected to call its methods directly (`getJson`, `patchJson`, `putFile`, `listDirectory`, etc.) without going through HTTP or the admin HTTP policy. Business validation stays in the calling server code.

## Storage ownership

`deltastore/` is written exclusively through DeltaStore methods. Application code must not use `fs.writeFile`, `rename` or any other direct write inside this directory; it must call the DeltaStore instance directly. The former `data/` tree was migrated once: JSON documents were wrapped in the `{ revision, content }` envelope, binaries received a `.json` companion with `binary: true`, and adjacent asset metadata was merged into that companion.
