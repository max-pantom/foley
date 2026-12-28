// Node only: lets samples.js read the recordings from the samples folder the moment they are asked for.
import { readFileSync } from 'node:fs';
import { setReader } from './samples.js';

setReader((file) => readFileSync(new URL(`../samples/${file}`, import.meta.url)));
