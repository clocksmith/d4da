# d4da

Private monorepo for private github projects.

TODO: organize.

```
you're traveling through another dimension, nearing a sharp cusp
principal quantum rules vanish, 64-orbital atoms resonate gently
shadow and substance conspire, and diffuse thoughts through mind
repetitive lucid dreaming is fundamental, reason without concept
```

## Deploy

### Initial setup

```sh
npm install -g firebase-tools
firebase login
# firebase init; do not need to do this again.
```

### Deploy public/ files to hosting.

```sh
firebase login
firebase deploy --only hosting:d4da-21169
```
