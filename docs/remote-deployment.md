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

Before making the clone root read-only, have an administrator create
`.nexus/` and assign it to the service UID. This does not grant the service
UID write access to the clone root:

```bash
sudo install -d -m 0700 -o "$SERVICE_USER" -- "$CLONE/.nexus"
```

After making the clone root read-only to the service UID, verify the
permissions as that UID:

```bash
sudo -u "$SERVICE_USER" test -w "$CLONE/.nexus"
sudo -u "$SERVICE_USER" test ! -w "$CLONE"
```

Keep `.nexus/` writable by that UID. The storage ownership system creates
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
