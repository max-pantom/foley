import { promises } from './child-fs.js'; // node:fs/promises for an agent's file
export const { readFile, readdir, stat, writeFile, appendFile, mkdir, rm, unlink, rename, copyFile, open } = promises;
export default promises;
