'use strict';
// Empaqueta la app para macOS (Intel y Apple Silicon) desde cualquier sistema y arma los .zip de entrega.
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const out = path.join(root, 'dist');

async function main() {
  const { packager } = require('@electron/packager');
  fs.mkdirSync(out, { recursive: true });
  const universal = process.argv.includes('--universal'); // solo funciona compilando en una Mac
  const archs = universal ? 'universal' : process.argv.includes('--arm64') ? ['arm64'] : process.argv.includes('--x64') ? ['x64'] : ['x64', 'arm64'];
  const paths = await packager({
    dir: root,
    out,
    name: 'Control Remoto iPhone',
    platform: 'darwin',
    arch: archs,
    ...(universal ? { osxUniversal: {} } : {}),
    overwrite: true,
    asar: false, // el motor de entrada (osascript) necesita leer sus archivos de verdad
    icon: path.join(root, 'assets', 'icon.icns'),
    appBundleId: 'com.valen.controlremotoiphone',
    appCategoryType: 'public.app-category.utilities',
    extendInfo: {
      NSAppleEventsUsageDescription: 'Control Remoto iPhone usa Automatización para escribir texto cuando el método directo no está disponible.',
      LSUIElement: false,
    },
    ignore: [
      /^\/dist($|\/)/, /^\/tools($|\/)/, /^\/\.cache($|\/)/, /^\/\.github($|\/)/, /^\/\.git($|\/)/, /^\/\.gitignore$/,
      /^\/testout($|\/)/, /^\/README\.md$/, /^\/assets\/icon-\d+\.png$/,
      /^\/node_modules\/\.cache($|\/)/, /\.map$/,
    ],
    prune: true,
  });
  console.log('Generado:', paths.join('\n'));
}
main().catch((e) => { console.error(e); process.exit(1); });
