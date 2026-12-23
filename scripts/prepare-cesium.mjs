import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { build, version as esbuildVersion } from 'esbuild';

const packageRoot = resolve('node_modules/cesium');
const version = JSON.parse(readFileSync(resolve(packageRoot, 'package.json'), 'utf8')).version;
const dompurifyVersion = JSON.parse(readFileSync('node_modules/dompurify/package.json', 'utf8')).version;
const source = resolve(packageRoot, 'Build/Cesium');
const target = resolve('vendor/cesium', version);
const assets = ['Assets', 'ThirdParty', 'Widgets', 'Workers'];
const licenses = ['LICENSE.md', 'ThirdParty.json', 'ThirdParty.extra.json'];
const marker = resolve(target, 'sdk-version.json');
const state = { version, dompurifyVersion, esbuildVersion, assetLayoutRevision: 2 };
let prepared = false;
try {
  const previous = JSON.parse(readFileSync(marker, 'utf8'));
  prepared = Object.keys(state).every(key => previous[key] === state[key]) &&
    ['Cesium.js', ...assets, ...licenses].every(name => existsSync(resolve(target, name)));
} catch { /* Prepare a new or incomplete SDK. */ }
if (prepared) console.log(`Versioned Cesium ${version} SDK already prepared`);
else {
  if (!existsSync(resolve(source, 'Cesium.js'))) throw new Error('Installed Cesium standalone SDK is missing');
  mkdirSync(target, { recursive: true });
  for (const name of assets) cpSync(resolve(source, name), resolve(target, name), { recursive: true });
  for (const name of licenses) cpSync(resolve(packageRoot, name), resolve(target, name));
  const thirdPartyPath = resolve(target, 'ThirdParty.json');
  const thirdParty = JSON.parse(readFileSync(thirdPartyPath, 'utf8'));
  const dompurify = thirdParty.find(item => item.name === 'dompurify');
  if (!dompurify) throw new Error('Cesium third-party license metadata is missing DOMPurify');
  dompurify.version = dompurifyVersion;
  writeFileSync(thirdPartyPath, JSON.stringify(thirdParty, null, 2) + '\n');
  await build({
    entryPoints: [resolve(packageRoot, 'Source/Cesium.js')],
    bundle: true,
    format: 'iife',
    globalName: 'Cesium',
    platform: 'browser',
    target: 'es2020',
    minify: true,
    legalComments: 'inline',
    outfile: resolve(target, 'Cesium.js'),
  });
  writeFileSync(marker, JSON.stringify(state) + '\n');
  console.log(`Prepared Cesium ${version} SDK with DOMPurify ${dompurifyVersion}, assets, workers and licenses for Pages`);
}
