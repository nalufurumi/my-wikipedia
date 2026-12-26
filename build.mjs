import { readFile, mkdir, writeFile, copyFile } from 'node:fs/promises';
const css = await readFile('web/style.css', 'utf8');
const questions = await readFile('web/questions.js', 'utf8');
const js = await readFile('web/app.js', 'utf8');
const page = await readFile('web/index.html', 'utf8');
const worker = await readFile('worker/index.mjs', 'utf8');
const document = page.replace('/* STYLES */', () => css).replace('/* CLIENT */', () => questions + "\n" + js);
await mkdir('dist/server', { recursive: true });
await mkdir('dist/.openai', { recursive: true });
await writeFile('dist/server/index.js', 'const html = '+ JSON.stringify(document) + ';\n' + worker.replace("import { html } from './page.mjs';", ''));
try {
  await copyFile('.openai/hosting.json', 'dist/.openai/hosting.json');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
