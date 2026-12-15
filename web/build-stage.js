/* Bundles web/stage.src.js and three.js into web/stage.js.
   From the repository root:  npm install --no-save three@0.187.0 esbuild  then  node web/build-stage.js */
const path = require('path');
require('esbuild').build({
  entryPoints: [path.join(__dirname, 'stage.src.js')], bundle: true, minify: true, format: 'iife', target: ['es2020'],
  nodePaths: (process.env.NODE_PATH || '').split(path.delimiter).filter(Boolean),
  outfile: path.join(__dirname, 'stage.js'), legalComments: 'none',
  banner: { js: '/* Testriq 3D stage for the web app, built from web/stage.src.js. Includes three.js (MIT licence, (c) 2010-2026 three.js authors, https://threejs.org). */' },
  logLevel: 'info',
}).catch(() => process.exit(1));
