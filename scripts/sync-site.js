'use strict';
// Keeps the download site's theme/font identical to the app's.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
fs.copyFileSync(path.join(root, 'src/renderer/theme.css'), path.join(root, 'site/theme.css'));
fs.copyFileSync(path.join(root, 'src/renderer/fonts/nunito.woff2'), path.join(root, 'site/fonts/nunito.woff2'));
console.log('site theme synced');
