// Turns the build into what a claude.ai Artifact needs: page content without the
// <html>, <head> and <body> tags (the publisher supplies those), plus the list of
// asset files to publish beside it. Run after `npm run build`.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const built = readFileSync(join(root, 'dist/index.html'), 'utf8');

// Lift the script out first, so the minified code is never searched for tags.
const open = built.indexOf('<script type="module"');
const close = built.indexOf('</script>', open) + '</script>'.length;
if (open < 0 || close < open) throw new Error('No inline script found; run the build first.');
const script = built.slice(open, close);
const shell = built.slice(0, open) + built.slice(close);

const title = shell.match(/<title>[\s\S]*?<\/title>/)[0];
const styles = shell.match(/<style[\s\S]*?<\/style>/g).join('\n');
const body = shell.match(/<body[^>]*>([\s\S]*)<\/body>/)[1].trim();

// The gallery card and link previews use this picture (public/thumb.jpg).
const thumb = existsSync(join(root, 'dist/thumb.jpg'));
const cover = thumb ? '<link rel="artifact-thumbnail" href="thumb.jpg">' : '';

const page = [title, cover, styles, body, script, ''].join('\n');
mkdirSync(join(root, 'publish'), { recursive: true });
writeFileSync(join(root, 'publish/the-jade-creek.html'), page);

// Published path -> source file, for everything the page fetches.
const files = {};
let bytes = 0;
const walk = (folder) => {
  for (const name of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, name.name);
    if (name.isDirectory()) walk(path);
    else {
      files[relative(join(root, 'dist'), path).replaceAll('\\', '/')] = relative(root, path).replaceAll('\\', '/');
      bytes += statSync(path).size;
    }
  }
};
walk(join(root, 'dist/assets'));
if (thumb) files['thumb.jpg'] = 'dist/thumb.jpg';
writeFileSync(join(root, 'publish/files.json'), JSON.stringify(files, null, 1));
console.log(`publish/the-jade-creek.html  ${(Buffer.byteLength(page) / 1024).toFixed(0)} kB`);
console.log(`publish/files.json  ${Object.keys(files).length} asset files, ${(bytes / 1048576).toFixed(1)} MB`);
