#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
label=app.forwardview.cctv
base="$HOME/Library/Application Support/$label"
plist="$HOME/Library/LaunchAgents/$label.plist"
domain="gui/$(id -u)"
mkdir -p "$base"/{server,data} "$HOME/Library/LaunchAgents"
node --env-file=.env --input-type=module > "$base/config.tmp" <<'JS'
if (!process.env.ITS_API_KEY?.trim()) throw new Error('ITS_API_KEY missing');
for (const name of ['ITS_API_KEY','ITS_ROAD_TYPES','ITS_CCTV_TYPE','ITS_EMBED_ENABLED']) {
  if (process.env[name]) console.log(name+'='+JSON.stringify(process.env[name]));
}
JS
node_modules/.bin/esbuild server/cctv-agent.ts --bundle --platform=node --format=esm --target=node22 \
  --banner:js="import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" \
  --outfile="$base/server/agent.mjs"
for file in data/highways.sqlite data/overview.sqlite; do
  if [[ -f "$file" ]]; then cp -p "$file" "$base/data/"; fi
done
mv "$base/config.tmp" "$base/.env"
python3 - "$base" "$label" "$plist" "$(command -v node)" <<'PY'
import plistlib, sys
base,label,path,node=sys.argv[1:]
with open(path,'wb') as out:
    plistlib.dump(dict(Label=label,WorkingDirectory=base,RunAtLoad=True,KeepAlive=True,
        ThrottleInterval=20,ProgramArguments=[node,'--env-file=.env','server/agent.mjs'],
        StandardOutPath=base+'/agent.log',StandardErrorPath=base+'/agent.log'),out)
PY
if launchctl print "$domain/$label" >/dev/null 2>&1; then
  launchctl bootout "$domain/$label"
  for i in {1..30}; do
    launchctl print "$domain/$label" >/dev/null 2>&1 || break
    sleep 0.5
  done
fi
launchctl bootstrap "$domain" "$plist"
