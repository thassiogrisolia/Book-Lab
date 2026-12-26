
import {normalizeISBN} from './data.js';

export function canonicalISBN(value) {
    if (typeof value !== 'string') return null;
    const clean = value.replace(/[\s.-]/g, '').toUpperCase();
    if (!/^[\dX]+$/.test(clean)) return null;
    const result = normalizeISBN(clean);
    return result.valid ? result.isbn13 : null;
}
