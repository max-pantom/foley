// What an agent's file gets when it imports node:fs: reading inside the project folder, nothing else. Started as: node child.js <project folder>
import fs from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = process.argv[2], { readFileSync: read, readdirSync: list, statSync: stat, existsSync: exists, realpathSync: real } = fs;
const refuse = (message) => { throw Object.assign(new Error(message), { blocked: true }); };
const inside = (p) => { const r = relative(ROOT, p); return r === '' || (r !== '..' && !r.startsWith('..' + sep) && !isAbsolute(r)); };
const allowed = (path) => { // links are followed first, so a link cannot lead outside
  if (typeof path === 'number') refuse('Reading open file numbers is blocked. Give a path inside the project folder');
  let p = path instanceof URL ? fileURLToPath(path) : resolve(ROOT, String(path));
  try { p = real(p); } catch (e) { if (inside(p) && e.code !== 'ERR_ACCESS_DENIED' && e.code !== 'EPERM') throw e; }
  if (!inside(p)) refuse(`Reading ${path} is blocked: the code may only read files in its own project folder (${ROOT})`);
  return p;
};
export const readFileSync = (p, o) => read(allowed(p), o);
export const readdirSync = (p, o) => list(allowed(p), o?.withFileTypes ? { withFileTypes: true } : undefined);
export const statSync = (p) => { const { size, mtimeMs } = stat(allowed(p)), dir = stat(allowed(p)).isDirectory(); return { size, mtimeMs, isFile: () => !dir, isDirectory: () => dir }; };
export const existsSync = (p) => { try { return exists(allowed(p)); } catch (e) { if (e.blocked) throw e; return false; } };
export const readFile = (p, o, done) => { const f = done ?? o; try { const y = readFileSync(p, done ? o : undefined); queueMicrotask(() => f(null, y)); } catch (e) { queueMicrotask(() => f(e)); } };
export const promises = { readFile: async (p, o) => readFileSync(p, o), readdir: async (p, o) => readdirSync(p, o), stat: async (p) => statSync(p) };
const no = (name) => (path) => refuse(`fs.${name}(${typeof path === 'string' ? `'${path}'` : ''}) is blocked: the code may not write or change files. Return the sound with \`export default\` and it is written for you`);
export const writeFileSync = no('writeFileSync'), writeFile = no('writeFile'), appendFileSync = no('appendFileSync'), appendFile = no('appendFile'), createWriteStream = no('createWriteStream'), mkdirSync = no('mkdirSync'), mkdir = no('mkdir'), rmSync = no('rmSync'), rm = no('rm'), unlinkSync = no('unlinkSync'), unlink = no('unlink'), renameSync = no('renameSync'), rename = no('rename'), copyFileSync = no('copyFileSync'), copyFile = no('copyFile'), symlinkSync = no('symlinkSync'), linkSync = no('linkSync'), openSync = no('openSync'), open = no('open'), createReadStream = no('createReadStream'), writeSync = no('writeSync');
Object.assign(promises, { writeFile: async (p) => writeFile(p), appendFile: async (p) => appendFile(p), mkdir: async (p) => mkdir(p), rm: async (p) => rm(p), unlink: async (p) => unlink(p), rename: async (p) => rename(p), copyFile: async (p) => copyFile(p), open: async (p) => open(p) });
export default { readFileSync, readdirSync, statSync, existsSync, readFile, promises, writeFileSync, writeFile, appendFileSync, appendFile, createWriteStream, mkdirSync, mkdir, rmSync, rm, unlinkSync, unlink, renameSync, rename, copyFileSync, copyFile, symlinkSync, linkSync, openSync, open, createReadStream, writeSync };
