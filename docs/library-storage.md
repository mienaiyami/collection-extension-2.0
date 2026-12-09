# Library storage and operations

How collection data is stored, who is allowed to change it, and what happens on edit, migration, and sync.

The first picture is the layout that shipped before per-collection records. Everything after that is the current layout.

## Contents

- [Storage shape](#storage-shape)
- [One edit](#one-edit)
- [Write queue](#write-queue)
- [Keys](#keys)
- [Migration](#migration)
- [After production has moved](#after-production-has-moved)
- [What the page reads](#what-the-page-reads)
- [Opening links and copying](#opening-links-and-copying)
- [Sync](#sync)
- [Delete](#delete)
- [Backup and restore](#backup-and-restore)
- [What must not lose a library](#what-must-not-lose-a-library)

## Storage shape

Before, every collection and every link lived in one `storage.local` value. A change rewrote that whole value, and every open extension page received the previous value and the new value.

Now the list screen can load an index that has no link bodies. An edit writes the index and the one collection that changed.

```mermaid
flowchart LR
  subgraph before [Before]
    blob["collectionData<br/>every collection and every link"]
    backupOld["backup<br/>second full copy"]
    blob --- backupOld
  end

  subgraph now [Now]
    version["storageVersion"]
    index["collectionIndex<br/>id, title, counts, timestamps"]
    one["collection:id<br/>one collection and its links"]
    tomb["deletedCollectionData<br/>ids that must stay deleted"]
    backupNew["backup<br/>legacy snapshot, written rarely"]
    version --> index
    index --> one
    one --> tomb
    tomb --> backupNew
  end
```

`modifiedAt` on an index row is filled when that collection is written. It is the latest of the collection's `updatedAt`, `orderUpdatedAt`, and each link's `createdAt` and `orderUpdatedAt`. The page sorts with that stored number. It does not walk every link.

## One edit

The page does not write collection keys. It sends a runtime message. The worker waits for the write queue, changes memory, then stores only what changed.

```mermaid
sequenceDiagram
  participant Page
  participant Queue as Worker queue
  participant Storage as storage.local

  Page->>Queue: runtime message
  Queue->>Queue: wait until the previous write finishes
  Queue->>Queue: change the one collection in the cache
  Queue->>Storage: set collectionIndex, that collection, and tombstones if any
  Storage-->>Page: onChanged for those keys only
  Note over Page: list state replaces the index<br/>item screen replaces the open collection
```

Unchanged collection records are not in that `set`. Firefox reports every key passed to a `set`, even when the value did not change, so leaving them out keeps the change event small on both browsers.

Record keys are removed only after the index write. A crash can leave an unused record. It cannot leave an index row whose record is already gone.

## Write queue

Two operations used to read the whole library, edit their own copy, and write back. The second write dropped the first edit. The queue makes the second operation wait.

```mermaid
flowchart TD
  msg1[Message: rename]
  msg2[Message: add link]
  queue[Single write queue]
  disk[(storage.local)]

  msg1 --> queue
  msg2 --> queue
  queue -->|"rename finishes first"| disk
  queue -->|"add link then reads the renamed library"| disk
```

The cache in the worker is not the source of truth. It is dropped when the service worker stops. The next operation reads storage again. If storage changes outside the queue, the next queued operation reloads the index before it runs.

## Keys

| Key | When it exists | What it holds |
| --- | --- | --- |
| `storageVersion` | After a successful migration, value `2` | Marks the index layout as committed |
| `collectionIndex` | Version `2` | Ordered rows. No link bodies |
| `collection:<collection id>` | Version `2` | That collection, including links |
| `collectionData` | Until version `2` is committed, or forever if the blob cannot be parsed | Legacy array of every collection |
| `deletedCollectionData` | Always, when something has been deleted | `{ id, deletedAt, isItem? }` so sync does not resurrect it |
| `backup` | After a timed or manual backup | `{ collectionData, deletedCollectionData }` in the legacy shape |

Any `storageVersion` other than `2`, including a missing key, means `collectionData` is still the source of truth. The page can still show that blob.

## Migration

Migration runs in the worker the first time the queue runs after an update. Browser startup and alarms count. The user does not have to open the extension.

```mermaid
stateDiagram-v2
  [*] --> Look
  Look --> Already: storageVersion is 2
  Look --> Empty: no collectionData array
  Look --> Parse: blob is present

  Already --> Done: drop a leftover blob
  Empty --> Done: write version 2 and an empty index

  Parse --> Stay: parse fails
  Parse --> Chunks: parse succeeds
  Chunks --> Check: records written, then the index
  Check --> Stay: index ids do not match the blob
  Check --> Commit: ids match
  Commit --> Done: set storageVersion to 2, then remove the blob

  Stay --> [*]: blob stays the source of truth
  Done --> [*]: index layout is in use
```

Until `storageVersion` is `2`, the blob is authoritative. A worker killed mid-migration retries from the blob. Records from the failed attempt are overwritten on the next try.

Zod runs where data comes from outside the app: import, restore, sync download, and this migration. An extension update does not parse and rewrite the whole library on its own.

## After production has moved

This release does not learn when every install has committed. There is no report of `storageVersion`. A later release can drop the blob path only after an outside estimate says the remaining blob installs are the ones whose array cannot be parsed, and those people have been told their data will stay on that array.

Do not treat "the update shipped" as that estimate. A person can install the update and not open the browser again for months. Startup and the backup alarm still migrate them. An unparseable array never commits, so those installs need the blob path for as long as they are supported.

When that estimate is accepted, the code to remove is the live blob fallback:

- `migrateStoredLibrary`, and the worker branch that stays on the blob when parsing fails
- Blob reads and writes in the worker store (`loadBlob`, and `persist` writing `collectionData`)
- The page read that still builds the list from `collectionData` when version 2 is absent
- The page listener for `collectionData` changes

After that, a missing version or a failed parse is an empty index, not a hidden array. Do that only if giving up on unparseable arrays is an explicit decision.

Keep these. They are not the live blob:

- The backup key still stores one assembled array plus the deleted-id list. Restore writes that snapshot back through the index. A backup from 2.4.2 or earlier is still a bare array and restores with an empty deleted-id list.
- Drive files with no `libraryVersion`. An older installed copy strips unknown fields and uploads the file again without a version. The unversioned merge stays until those copies are gone.
- The legacy `date` string on import, restore, and sync download. Stored numbers stay as they are. A missing number uses that string, then 0.

```mermaid
flowchart TD
  shipped[This release is in production]
  shipped --> wait[Wait on an outside estimate]
  wait --> still{Unparseable arrays still supported?}
  still -->|yes| keep[Keep the blob read and the migration]
  still -->|no| drop[Remove the live blob path]
  drop --> keepOther[Keep backup arrays, unversioned Drive files, and the legacy date string]
```

## What the page reads

The collection screen does not hold link bodies. The item screen holds the one collection that is open.

```mermaid
flowchart TD
  storage[(storage.local)]

  storage --> indexRead["collectionIndex"]
  storage --> oneRead["collection:id of the open collection"]

  indexRead --> list["Collection list<br/>title search and sorts"]
  oneRead --> items["Item list"]

  list -->|"deep search query"| worker[Worker]
  worker -->|"matching collection ids"| list
```

Title search filters the index in the page. Deep search sends the query to the worker, which scans link titles and URLs and returns ids. The scan runs after a short locked copy, so it does not hold the write queue for the whole scan.

Every list mounts the visible window. A short list still mounts every row, because they all fit. Drag-reorder moves the saved id order, and it stays off while search is set or the sort is not the manual order. Shift-range selection uses the ordered ids, not which rows happen to be on screen.

## Opening links and copying

Opening links from the collection list used to run in the page, because every URL was already in memory. A read on the page can die when the popup closes. The worker keeps going after the message arrives.

```mermaid
sequenceDiagram
  participant Page
  participant Worker
  participant Browser as tabs or windows

  Page->>Worker: collection ids and target
  Note over Page: popup may close here
  Worker->>Worker: load those collection records
  Worker->>Browser: create tabs or a window
```

Copy still needs the page, because the worker has no clipboard. The worker builds the text and returns it. The page writes the clipboard.

The item screen already holds the open collection. Opening or copying a selection there uses that list and does not wait on another storage read.

## Sync

The file on Drive is one JSON object: `libraryVersion`, `collectionData`, `deletedCollectionData`, and `timestamp`. Drive does not store the index or the per-collection keys. Files written before versions existed have no `libraryVersion`.

A committed local library may merge that unversioned file, then upload it stamped with the committed version. A Drive file whose `libraryVersion` is any other number is not merged and is not replaced. A local library that has not committed (the blob is still authoritative) does not sync, so a file written by an already-updated device is not applied onto the blob.

```mermaid
flowchart TD
  start[Download remote file] --> version{Committed locally, and Drive version matches or is absent?}
  version -->|no| blocked[Do not upload. Do not write local. Status error]
  version -->|yes| snap[Clone local library and record generation]
  snap --> merge[Merge]
  merge --> gate1{Generation still the same?}
  gate1 -->|no| stop[Do not upload. Leave local data. Status unsynced]
  gate1 -->|yes| upload[Upload the merge stamped with the committed version]
  upload --> gate2{Generation still the same?}
  gate2 -->|no| behind[Do not write the merge locally. Status unsynced]
  gate2 -->|yes| save[Write changed collections, dropped ids, tombstones, and syncState synced]

  stop --> later[The local edit already scheduled another sync]
  behind --> later
```

Merge rules are unchanged. The newer `updatedAt` wins the collection shell. Link ids are merged. Ids in the deleted list are dropped. Order follows `orderUpdatedAt`.

The local write after a successful upload stores only collections whose JSON changed. An untouched collection keeps its index entry. Ids the merge dropped are removed after the index write.

A library write that includes `syncState` with status `synced` does not schedule another sync. That is how a sync write is told apart from a user edit.

If the generation moved during the upload, Drive may be one edit behind. The next sync reads the current local library and merges again. The local edit is not replaced.

## Delete

A delete used to write the library, then append tombstones in a second write. Sync could read the gap and upload the removal without the tombstone. The next merge could put the record back.

The tombstone list is now part of the same `set` as the library change.

```mermaid
sequenceDiagram
  participant Worker
  participant Storage as storage.local
  participant Sync as Later sync

  Worker->>Storage: one set: index, changed records, deletedCollectionData
  Note over Storage: no gap for sync to read
  Sync->>Storage: read library and deleted ids together
```

## Backup and restore

The timed backup still stores one legacy snapshot built by assembling the current records. Restore parses that snapshot (or the older array shape) and writes it through the same diff as sync. Records that are already identical are not rewritten.

```mermaid
flowchart LR
  records["collection:id records"] --> assemble[Assemble collectionData array]
  assemble --> backup["backup key"]
  backup --> restore[Parse snapshot]
  restore --> diff[Write only records whose JSON changed]
```

## What must not lose a library

```mermaid
flowchart TD
  fail{What failed?}
  fail -->|"blob cannot be parsed"| keepBlob[Stay on collectionData]
  fail -->|"worker dies before storageVersion is 2"| retry[Next start retries from the blob]
  fail -->|"local edit during sync"| keepEdit[Do not upload or do not overwrite that edit]
  fail -->|"Drive libraryVersion does not match"| blockSync[Do not upload and do not write local]
  fail -->|"delete"| sameSet[Library change and tombstones commit together]

  keepBlob --> safe[Existing library still loads]
  retry --> safe
  keepEdit --> safe
  blockSync --> safe
  sameSet --> safe
```

## Item notes

An item may store optional `content` (a note document) and `color` (a row tint). Both are omitted when empty. Library version stays 2. Existing rows are not rewritten.
