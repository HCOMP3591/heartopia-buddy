'use strict';
// electron-builder afterPack hook: ship the Visual C++ runtime next to onnxruntime ("app-local" deployment,
// allowed by the Visual C++ redistributable licence) so MP3 -> MIDI also works on a fresh Windows install.
// The DLLs are taken from the official Visual Studio redist folder, or System32 as a fallback.
const fs = require('fs');
const path = require('path');

const DLLS = ['msvcp140.dll', 'msvcp140_1.dll', 'vcruntime140.dll', 'vcruntime140_1.dll'];

function redistDirs() {
  const out = [];
  for (const root of [process.env['ProgramFiles(x86)'], process.env.ProgramFiles].filter(Boolean)) {
    const vs = path.join(root, 'Microsoft Visual Studio');
    if (!fs.existsSync(vs)) continue;
    for (const ver of fs.readdirSync(vs)) {
      for (const ed of safeList(path.join(vs, ver))) {
        const msvc = path.join(vs, ver, ed, 'VC', 'Redist', 'MSVC');
        for (const v of safeList(msvc).sort().reverse()) {
          for (const crt of safeList(path.join(msvc, v, 'x64'))) {
            if (/^Microsoft\.VC\d+\.CRT$/i.test(crt)) out.push(path.join(msvc, v, 'x64', crt));
          }
        }
      }
    }
  }
  out.push(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32'));
  return out;
}
function safeList(d) { try { return fs.readdirSync(d); } catch { return []; } }

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;
  const target = path.join(context.appOutDir, 'resources', 'app.asar.unpacked', 'node_modules', 'onnxruntime-node', 'bin', 'napi-v6', 'win32', 'x64');
  if (!fs.existsSync(target)) throw new Error('onnxruntime binaries not found at ' + target);
  const src = redistDirs().find((d) => DLLS.every((f) => fs.existsSync(path.join(d, f))));
  if (!src) throw new Error('Visual C++ runtime DLLs not found (install the VS Build Tools or the VC++ redistributable)');
  for (const f of DLLS) fs.copyFileSync(path.join(src, f), path.join(target, f));
  console.log('  • bundled Visual C++ runtime from', src);
};
