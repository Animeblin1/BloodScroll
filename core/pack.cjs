const fs = require('node:fs');
const code = fs.readFileSync('core/feed.wasm');
const mod = new WebAssembly.Module(code);
if (WebAssembly.Module.imports(mod).length) throw Error('Blood core must be self-contained');
fs.writeFileSync('web/core.js', `// Generated from core/feed.blood by build-core.sh\nwindow.feed = new WebAssembly.Instance(new WebAssembly.Module(Uint8Array.from(atob('${code.toString('base64')}'), c => c.charCodeAt(0)))).exports;\nwindow.feed.__wasm_call_ctors?.();\n`);
