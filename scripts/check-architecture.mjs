import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

// Parse and link every application module without evaluating application code.
// This catches missing paths/exports without starting workers or connecting to services.
const root = fileURLToPath(new URL('../', import.meta.url));
const files = [];
async function walk(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (['node_modules', '.git', 'tests', 'scripts'].includes(entry.name)) continue;
    const filename = path.join(directory, entry.name);
    if (entry.isDirectory()) await walk(filename);
    else if (entry.name.endsWith('.js')) files.push(filename);
  }
}
await walk(root);
const modules = new Map();
for (const filename of files) {
  const source = await readFile(filename, 'utf8');
  const relative = path.relative(root, filename).replaceAll('\\', '/');
  assert(!/^(controller|services|repositories|route|models|worker)\//.test(relative), `Legacy module remains: ${relative}`);
  if (/^features\/[^/]+\/controller\//.test(relative)) {
    assert(!/from\s+['"][^'"]*\/(?:model|repository)\//.test(source), `Controller bypasses service: ${relative}`);
  }
  if (/^features\/[^/]+\/service\//.test(relative)) {
    assert(!/from\s+['"][^'"]*\/model\//.test(source), `Service bypasses repository: ${relative}`);
  }
  assert(!/export const \w+Service\s*=\s*\{\s*name:/.test(source), `Placeholder service: ${relative}`);
  modules.set(path.resolve(filename), new vm.SourceTextModule(source, { identifier: filename }));
}
const external = new Map();
async function linker(specifier, referencingModule) {
  if (specifier.startsWith('.')) {
    const filename = path.resolve(path.dirname(referencingModule.identifier), specifier);
    assert(modules.has(filename), `Missing module ${specifier} imported by ${referencingModule.identifier}`);
    return modules.get(filename);
  }
  if (!external.has(specifier)) {
    external.set(specifier, import(specifier).then(namespace =>
      new vm.SyntheticModule(Object.keys(namespace), function () {
        for (const [key, value] of Object.entries(namespace)) this.setExport(key, value);
      }, { identifier: specifier })));
  }
  return external.get(specifier);
}
for (const module of modules.values()) {
  if (module.status === 'unlinked') await module.link(linker);
}
console.log(`Architecture check passed: ${modules.size} modules parsed and linked; no legacy modules or placeholder services.`);
