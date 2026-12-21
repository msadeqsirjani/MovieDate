# SyncTube reference

MovieDate's technical proposal identifies [RblSb/SyncTube](https://github.com/RblSb/SyncTube) as the upstream reference. The reviewed snapshot is commit `8e8df1e3491c1852e84cc36b7efdd799040e4290`.

The reference was cloned outside the production workspace and its MIT license, package lock, server timer, main WebSocket event handlers, raw-file upload paths, client player, and baseline server tests were inspected. Its committed Haxe-generated Node.js runtime was installed and run for baseline checks.

MovieDate implements an original Rust timeline and protocol, SolidJS frontend, and file importer. No SyncTube source code, icons, emotes, artwork, or generated server/client bundles are distributed in this project. SyncTube's leader-based control, timer, raw media and upload behavior informed the migration design. The MIT license is reproduced in `docs/SyncTube-LICENSE.txt` for attribution.

Reproduce the pinned reference separately:

```sh
git clone https://github.com/RblSb/SyncTube.git synctube-reference
cd synctube-reference
git checkout 8e8df1e3491c1852e84cc36b7efdd799040e4290
npm ci
# Set localNetworkOnly to true in user/config.json to test privately.
npm start
```

Dependency provenance for MovieDate is recorded in Cargo.lock and frontend/package-lock.json. The reference assets have independent provenance and are excluded.
