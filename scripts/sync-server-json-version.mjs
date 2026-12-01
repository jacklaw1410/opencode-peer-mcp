#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';

const packagePath = new URL('../package.json', import.meta.url);
const serverPath = new URL('../server.json', import.meta.url);

const pkg = JSON.parse(await readFile(packagePath, 'utf8'));
const server = JSON.parse(await readFile(serverPath, 'utf8'));

server.version = pkg.version;
for (const entry of server.packages ?? []) {
  entry.version = pkg.version;
}

await writeFile(serverPath, `${JSON.stringify(server, null, 2)}\n`);
