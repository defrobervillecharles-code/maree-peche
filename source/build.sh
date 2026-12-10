set -e
cd /home/claude/peche
npx esbuild src/main.js --bundle --minify --format=iife --target=es2020 --loader:.json=json --outfile=dist/app.js --log-level=warning
cat node_modules/leaflet/dist/leaflet.css src/app.css > dist/app.css
cp src/index.html src/sw.js src/manifest.webmanifest dist/
ls -la dist | awk '{print $5, $9}'
