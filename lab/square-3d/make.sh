#!/bin/sh
# Type check, build the page and the builder, then a scene if one is asked for: ./make.sh [scene.mjs arguments]
cd "$(dirname "$0")/../.." || exit 1
npx tsc -p lab/square-3d/tsconfig.json & T=$!
npx vite build --logLevel warn --config lab/square-3d/vite.view.config.ts & V=$!
npx vite build --logLevel warn --config lab/square-3d/vite.node.config.ts & N=$!
wait $T && wait $V && wait $N || exit 1
[ $# -eq 0 ] || node --max-old-space-size=8192 lab/square-3d/scene.mjs "$@"
