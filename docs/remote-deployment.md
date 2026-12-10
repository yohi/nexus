# Remote Deployment

This guide covers the filesystem prerequisites for `nexus serve-remote`. The
remote runtime writes its index only to the configured external storage area;
the approved source clone remains read-only while the service runs.

## Prepare the source clone

Before making the clone read-only, ensure its local Git exclude rules ignore
`.nexus/`. Run this as the clone owner while `.git` is still writable:

```bash
grep -qxF '/.nexus/' "$CLONE/.git/info/exclude" || printf '%s\n' '/.nexus/' >> "$CLONE/.git/info/exclude"
git -C "$CLONE" check-ignore -q .nexus/worktree-witness
```

Then create `.nexus/` as the service UID:

```bash
install -d -m 0700 -- "$CLONE/.nexus"
```

Keep `.nexus/` writable by that UID when the rest of the clone is made
read-only. The storage ownership system creates
`.nexus/worktree-witness` on the first service startup.

The clone and its `.git` directory should remain operator-owned and read-only
to the service UID. Do not make the source writable to the service to work
around a missing witness directory.

## Prepare external storage

Set `storageRoot` to a dedicated writable directory owned by the service UID.
Nexus keeps the `remote-binding.json` ownership marker at that directory's
root and places runtime data in its `runtime/` child. Keep the root reserved
for the marker and the runtime child; do not place unrelated files there.

The service must also have a private, writable storage-ownership coordination
root, as required by the storage ownership system.
