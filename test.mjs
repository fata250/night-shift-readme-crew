import assert from 'node:assert';
import { extractNpmRunScripts, findMissingScripts } from './shift.mjs';

assert.deepEqual(extractNpmRunScripts('npm run demo and npm run demo and npm run build'), ['demo', 'build']);
assert.deepEqual(findMissingScripts(['demo', 'build'], { build: 'x' }), ['demo']);
assert.deepEqual(findMissingScripts(['build'], { build: 'x' }), []);
console.log('tests passed');
