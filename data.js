/** Book Lab: private, device-local catalogue and import/export. No personal seed data. */
const SCHEMA_VERSION = 1;
const DB_NAME = 'book-lab-private-catalog-v1';
const DB_STORE = 'catalog';
const DB_KEY = 'private-catalog';
const LOCAL_KEY = 'book-lab/private-catalog/v1';

const obj = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const has = (o, k) => Object.prototype.hasOwnProperty.call(obj(o), k);
const first = (...values) => values.find(v => v !== undefined && v !== null);
const str = v => v === undefined || v === null ? '' : String(v).trim();
const clone = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
const arr = v => Array.isArray(v) ? v.slice() : (str(v) ? [v] : []);
const cleanStrings = v => [...new Set(arr(v).map(str).filter(Boolean))];
const positiveNumber = v => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) && n > 0 ? n : null; };
const textList = value => Array.isArray(value) ? value.map(str).filter(Boolean).join('; ') : str(value);
const compareText = (a, b) => str(a).localeCompare(str(b), 'pt-BR', { sensitivity: 'base', numeric: true });
const searchable = v => str(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const isEmpty = v => v === '' || v === null || v === undefined || (Array.isArray(v) && v.length === 0);
const ownField = (o, k, fallback) => has(o, k) ? o[k] : fallback;

/** Preserve the original printed/anotated number, even when invalid. */
export function normalizeISBN(value) {
  const raw=str(value).replace(/^ISBN(?:[- ]?(?:10|13))?\s*[:：]?\s*/i,'');
  const s=raw.replace(/[\s.-]/g,'').toUpperCase();
  const invalidResult = { original: str(value), isbn10: '', isbn13: '', valid: false };
  if(!/^[\dXx\s.-]+$/.test(raw))return invalidResult;
  if (s.length === 10 && /^\d{9}[\dX]$/.test(s)) {
    const check = [...s].reduce((sum, ch, i) => sum + (ch === 'X' ? 10 : Number(ch)) * (10 - i), 0);
    if (check % 11 !== 0) return invalidResult;
    const p = '978' + s.slice(0, 9);
    const digit = (10 - [...p].reduce((sum, n, i) => sum + Number(n) * (i % 2 ? 3 : 1), 0) % 10) % 10;
    return { original: str(value), isbn10: s, isbn13: p + digit, valid: true };
  }
  if (s.length === 13 && /^97[89]\d{10}$/.test(s)) {
    const check = [...s].reduce((sum, n, i) => sum + Number(n) * (i % 2 ? 3 : 1), 0);
    if (check % 10 !== 0) return invalidResult;
    let isbn10 = '';
    if (s.startsWith('978')) {
      const p = s.slice(3, 12);
      const d = (11 - [...p].reduce((sum, n, i) => sum + Number(n) * (10 - i), 0) % 11) % 11;
      isbn10 = p + (d === 10 ? 'X' : d);
    }
    return { original: str(value), isbn10, isbn13: s, valid: true };
  }
  return invalidResult;
}

function idOf(record) {
  const id = str(first(record.id, record.codigo, record.code));
  if (!id || id.length > 200 || ['__proto__', 'prototype', 'constructor'].includes(id)) throw new Error('Ficha sem código válido.');
  return id;
}

function deriveVolume(notes) {
  // Numeric volume only when explicitly written in an original note.
  const match = str(notes).match(/\b(?:vol(?:ume)?\.?|tomo)\s*(\d+)\b/i);
  return match ? Number(match[1]) : '';
}

function assignMissingFields(work, edition) {
  let wanted = [ ['Título', work.title], ['Autor/crédito', work.authors], ['Editora', edition.publisher],
    ['Ano', edition.year], ['ISBN/ISSN', edition.isbn13 || edition.isbn10 || edition.issn],
    ['Páginas', edition.pages], ['Idioma confirmado', work.language && !searchable(work.language).includes('provavel') ? work.language : ''],
    ['Assuntos', work.subjects], ['Encadernação', edition.binding],
    ['Altura', edition.dimensions.heightCm], ['Largura', edition.dimensions.widthCm], ['Espessura', edition.dimensions.thicknessCm] ];
  return wanted.filter(([, value]) => isEmpty(value)).map(([name]) => name);
}

export function normalizeBook(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Ficha de livro inválida.');
  const r = clone(input);
  const id = idOf(r);
  const work = obj(r.work), edition = obj(r.edition), dimensions = obj(edition.dimensions), ownership = obj(r.ownership), loan = obj(ownership.loan), media = obj(r.media), workflow = obj(r.workflow), candidate = obj(r.candidate), provenance = obj(r.provenance);
  const notes = str(ownField(workflow, 'notes', first(r.observacoes, r.notes)));
  const isbnReference = str(first(r.isbn_referencia, r.isbn_anotado_original, ''));
  const isbn = normalizeISBN(isbnReference || str(first(r.isbn13_normalizado, '')));
  const approval = str(ownField(workflow, 'approval', first(r.aprovacao, r.approval, 'Pendente'))) || 'Pendente';
  const editionStatus = str(ownField(workflow, 'editionStatus', first(r.situacao, 'Edição a conferir'))) || 'Edição a conferir';
  const local = str(ownField(ownership, 'local', first(r.local, r.location, ''))) || 'A confirmar';
  const coverType = str(ownField(media, 'coverType', first(r.tipo_de_capa, '')));
  const frontPhotoRef = ownField(media, 'frontPhotoRef', first(r.foto_frontal, r.foto_frontal === 0 ? 0 : null));
  const candidateImage = str(ownField(media, 'candidateImage', first(r.imagem_candidata, candidate.image, '')));
  const coverData = str(ownField(media, 'coverData', first(r.coverData, r.coverDataUrl, '')));
  const coverReview = str(ownField(media, 'coverReview', first(r.capa_aprovacao, 'Pendente'))) || 'Pendente';
  const defaultCoverStatus = searchable(coverType).includes('recriacao') && !['aprovada','aprovado'].includes(searchable(coverReview))
    ? 'Recriação para aprovar' : coverData || frontPhotoRef !== null && frontPhotoRef !== undefined && frontPhotoRef !== ''
      ? 'Foto do exemplar' : candidateImage ? 'Candidata para conferência' : 'Capa pendente';
  const coverStatus = str(ownField(media, 'coverStatus', first(r.capa_status, defaultCoverStatus))) || defaultCoverStatus;
  const loanStatus = searchable(editionStatus).includes('emprest') ? 'Emprestado' : 'No acervo';
  const newWork = {
    ...work,
    title: str(ownField(work, 'title', first(r.titulo, r.title))),
    subtitle: str(ownField(work, 'subtitle', first(r.subtitulo, r.subtitle))),
    originalTitle: str(ownField(work, 'originalTitle', first(r.titulo_original, r.originalTitle))),
    titleTranslation: str(ownField(work,'titleTranslation',first(r.titulo_traduzido,r.titleTranslation))),
    titleTranslationNote: str(ownField(work,'titleTranslationNote',first(r.nota_titulo_traduzido,r.titleTranslationNote))),
    originalYear: str(ownField(work,'originalYear',first(r.ano_original,''))),
    translator: cleanStrings(ownField(work,'translator',first(r.tradutores,r.tradutor,r.traducao))),
    authors: cleanStrings(ownField(work, 'authors', first(r.autores, r.autor_ou_credito, r.author))),
    language: str(ownField(work, 'language', first(r.idioma, r.idioma_referencia))),
    subjects: cleanStrings(ownField(work, 'subjects', first(r.assuntos, r.temas))),
    genres: cleanStrings(ownField(work, 'genres', first(r.generos, r.categorias, r.categoria))),
    collection: str(ownField(work, 'collection', first(r.colecao, r.serie))),
    universe: str(ownField(work, 'universe', first(r.universo, r.saga))),
    volume: ownField(work, 'volume', first(r.volume, deriveVolume(notes))),
    group: str(ownField(work, 'group', first(r.grupo, r.group, 'Sem grupo'))) || 'Sem grupo',
    synopsis: str(ownField(work, 'synopsis', first(r.sinopse, r.synopsis))),
  };
  const newEdition = {
    ...edition,
    publisher: str(ownField(edition, 'publisher', first(r.editora, r.publisher))),
    imprint: str(ownField(edition, 'imprint', first(r.selo, r.imprint))),
    city: str(ownField(edition, 'city', first(r.cidade, r.city))),
    country: str(ownField(edition, 'country', first(r.pais, r.country))),
    edition: str(ownField(edition, 'edition', first(r.edicao, r.numero_edicao))),
    printing: str(ownField(edition, 'printing', first(r.impressao, r.reimpressao))),
    year: str(ownField(edition, 'year', first(r.ano, r.year))),
    isbn10: str(ownField(edition, 'isbn10', first(r.isbn10, isbn.isbn10))),
    isbn13: str(ownField(edition, 'isbn13', first(r.isbn13_normalizado, r.isbn13, isbn.isbn13))),
    isbnReference: str(ownField(edition, 'isbnReference', isbnReference)),
    issn: str(ownField(edition, 'issn', first(r.issn, r.ISSN))),
    pages: ownField(edition, 'pages', first(r.paginas, r.pages, '')),
    binding: str(ownField(edition, 'binding', first(r.encadernacao, r.binding))),
    dimensions: {
      ...dimensions,
      heightCm: positiveNumber(ownField(dimensions, 'heightCm', first(r.altura_cm, r.altura))),
      widthCm: positiveNumber(ownField(dimensions, 'widthCm', first(r.largura_cm, r.largura))),
      thicknessCm: positiveNumber(ownField(dimensions, 'thicknessCm', first(r.espessura_cm, r.espessura))),
    },
    cdd: str(ownField(edition, 'cdd', first(r.cdd, r.CDD))),
    cdu: str(ownField(edition, 'cdu', first(r.cdu, r.CDU))),
  };
  // The ISBN notes are retained even if they fail checksum. Never infer that a candidate
  // is the one physically owned just because the title matches.
  newEdition.isbnValid = !!(normalizeISBN(newEdition.isbn13).valid || normalizeISBN(newEdition.isbn10).valid || normalizeISBN(newEdition.isbnReference).valid);
  const newOwnership = {
    ...ownership,
    local, position: str(ownField(ownership, 'position', first(r.posicao, r.position))),
    quantity: positiveNumber(ownField(ownership, 'quantity', first(r.quantidade, r.exemplares, 1))) ?? 1,
    status: str(ownField(ownership, 'status', first(r.status_posse, loanStatus))) || loanStatus,
    condition: str(ownField(ownership, 'condition', first(r.conservacao, r.condition))),
    loan: { ...loan, borrower: str(first(loan.borrower, r.emprestado_para)), notes: str(first(loan.notes, r.emprestimo_observacoes)), loanDate: str(first(loan.loanDate, r.data_emprestimo)), dueDate: str(first(loan.dueDate, r.data_devolucao)) },
  };
  const newMedia = {
    ...media, frontPhotoRef: frontPhotoRef ?? null,
    photoRefs: arr(ownField(media, 'photoRefs', r.referencias_fotograficas)),
    sourceFiles: cleanStrings(ownField(media, 'sourceFiles', r.arquivos_de_origem)),
    coverType, coverStatus, coverReview, coverData,
    coverSource: str(ownField(media, 'coverSource', first(r.fonte_capa, ''))),
    candidateImage,
    candidatePage: str(ownField(media, 'candidatePage', first(r.pagina_imagem_candidata, candidate.page, ''))),
    backPhotoRef: ownField(media, 'backPhotoRef', first(r.foto_contracapa, null)),
    spinePhotoRef: ownField(media, 'spinePhotoRef', first(r.foto_lombada, null)),
  };
  const newCandidate = {
    ...candidate,
    isbn: str(ownField(candidate, 'isbn', r.isbn_candidato)),
    publisher: str(ownField(candidate, 'publisher', r.editora_candidato)),
    year: str(ownField(candidate, 'year', r.ano_candidato)),
    pages: ownField(candidate, 'pages', first(r.paginas_candidato, '')),
    image: candidateImage, page: newMedia.candidatePage,
    source: str(ownField(candidate, 'source', first(r.fonte_para_conferencia, ''))),
  };
  const newWorkflow = { ...workflow, approval, editionStatus, notes, missingFields: assignMissingFields(newWork, newEdition) };
  const sources = cleanStrings([...arr(provenance.sources), r.fonte_para_conferencia, r.outra_fonte].filter(Boolean));
  const newProvenance = { ...provenance, sources, fields: obj(provenance.fields) };
  const original = r.raw && typeof r.raw === 'object' ? obj(r.raw) : (() => { const source = { ...r }; delete source.raw; return source; })();
  return {
    ...r, id, codigo: id,
    work: newWork, edition: newEdition, ownership: newOwnership, media: newMedia,
    candidate: newCandidate, workflow: newWorkflow, provenance: newProvenance, raw: original,
    // Compatibility aliases keep prior Book Lab imports and exports usable.
    local, titulo: newWork.title, subtitulo: newWork.subtitle, titulo_original: newWork.originalTitle, titulo_traduzido:newWork.titleTranslation, nota_titulo_traduzido:newWork.titleTranslationNote,
    autor_ou_credito: textList(newWork.authors), idioma_referencia: newWork.language,
    assuntos: newWork.subjects, generos: newWork.genres, colecao: newWork.collection, universo: newWork.universe,
    volume: newWork.volume, grupo: newWork.group, sinopse: newWork.synopsis,
    editora: newEdition.publisher, selo: newEdition.imprint, cidade: newEdition.city, pais: newEdition.country,
    edicao: newEdition.edition, impressao: newEdition.printing, ano: newEdition.year,
    isbn_referencia: newEdition.isbnReference, isbn10: newEdition.isbn10, isbn13_normalizado: newEdition.isbn13,
    issn: newEdition.issn, paginas: newEdition.pages, encadernacao: newEdition.binding,
    altura_cm: newEdition.dimensions.heightCm, largura_cm: newEdition.dimensions.widthCm, espessura_cm: newEdition.dimensions.thicknessCm,
    cdd: newEdition.cdd, cdu: newEdition.cdu,
    posicao: newOwnership.position, quantidade: newOwnership.quantity, status_posse: newOwnership.status,
    conservacao: newOwnership.condition, foto_frontal: newMedia.frontPhotoRef, referencias_fotograficas: newMedia.photoRefs,
    arquivos_de_origem: newMedia.sourceFiles, tipo_de_capa: newMedia.coverType,
    capa_status: newMedia.coverStatus, capa_aprovacao: newMedia.coverReview,
    imagem_candidata: newCandidate.image, pagina_imagem_candidata: newCandidate.page,
    isbn_candidato: newCandidate.isbn, editora_candidato: newCandidate.publisher, ano_candidato: newCandidate.year,
    paginas_candidato: newCandidate.pages, aprovacao: newWorkflow.approval, situacao: newWorkflow.editionStatus, observacoes: newWorkflow.notes,
  };
}

export function normalizeCatalog(input) {
  const parsed = typeof input === 'string' ? JSON.parse(input) : input;
  if (!parsed || typeof parsed !== 'object') throw new Error('Arquivo de acervo inválido.');
  const source = Array.isArray(parsed) ? parsed : first(parsed.books, parsed.acervo, parsed.catalog, parsed.records);
  if (!Array.isArray(source)) throw new Error('O arquivo não contém uma lista de fichas (books/acervo).');
  const seen = new Set();
  const books = source.map(row => {
    const book = normalizeBook(row);
    if (seen.has(book.id)) throw new Error(`Código de ficha duplicado: ${book.id}. Corrija o arquivo antes de importar.`);
    seen.add(book.id);
    return book;
  });
  const metadata = Array.isArray(parsed) ? {} : { ...parsed };
  delete metadata.books; delete metadata.acervo; delete metadata.catalog; delete metadata.records; delete metadata.meta;
  const meta = { ...metadata, ...obj(parsed.meta), schemaVersion: SCHEMA_VERSION };
  return { books, meta };
}

export const getBookTitle = book => str(first(book?.work?.title, book?.titulo)) || 'Título não identificado';
export const getBookAuthor = book => textList(first(book?.work?.authors, book?.autor_ou_credito)) || 'Autoria a confirmar';
export const getBookPublisher = book => str(first(book?.edition?.publisher, book?.editora));
export const getBookGroup = book => str(first(book?.work?.group, book?.grupo)) || 'Sem grupo';
export const getBookLocal = book => str(first(book?.ownership?.local, book?.local)) || 'A confirmar';
export const getBookApproval = book => str(first(book?.workflow?.approval, book?.aprovacao)) || 'Pendente';
export const getBookCoverStatus = book => str(first(book?.media?.coverStatus, book?.capa_status)) || 'Capa pendente';
export const isApproved = book => ['aprovado', 'aprovada', 'confirmado', 'confirmada', 'homologado', 'homologada'].includes(searchable(getBookApproval(book)));
export const isTrashed = book => typeof book?.workflow?.trashedAt === 'string' && book.workflow.trashedAt.trim() !== '';
export const isLoaned = book => searchable(first(book?.ownership?.status, book?.status_posse, book?.situacao)).includes('emprest');

/** A candidate cover URL must never be treated as the displayed cover. */
export function getConfirmedCover(book, meta = {}) {
  const m = obj(book?.media);
  const state = searchable(m.coverStatus);
  if (!['foto do exemplar','foto frontal original','edicao exata confirmada','recriacao aprovada'].includes(state)) return '';
  if (String(m.frontPhotoRef) === '900' && !m.coverData) return '';
  const data = str(m.coverData || (m.frontPhotoRef !== null && m.frontPhotoRef !== undefined && has(meta.photos, String(m.frontPhotoRef)) ? meta.photos[String(m.frontPhotoRef)] : ''));
  return /^(?:data:image\/(?:png|jpe?g|webp|gif|avif);base64,|blob:)/i.test(data) ? data : '';
}

export function filterBooks(books, filters = {}) {
  const f = obj(filters);
  const query = searchable(first(f.query, f.search)).trim().split(/\s+/).filter(Boolean);
  const wildcard = value => !value || ['all','todos','todas','qualquer'].includes(searchable(value));
  const matches = (actual, requested) => wildcard(requested) || searchable(actual) === searchable(requested);
  let result = (Array.isArray(books) ? books : []).filter(book => {
    const w = obj(book.work), e = obj(book.edition), m = obj(book.media), wf = obj(book.workflow);
    const haystack = searchable([book.id, getBookTitle(book), getBookAuthor(book), getBookPublisher(book), getBookLocal(book), getBookGroup(book), e.isbn13, e.isbn10, e.isbnReference, e.year, e.cdd, e.cdu, w.originalYear, textList(w.translator), w.originalTitle, w.titleTranslation, w.subtitle, w.collection, w.universe, w.volume, textList(w.subjects), textList(w.genres), wf.notes].join(' '));
    if (!query.every(word => haystack.includes(word))) return false;
    if (!matches(getBookLocal(book), first(f.local, f.location))) return false;
    if (!matches(getBookGroup(book), f.group)) return false;
    if (!wildcard(f.author) && !arr(w.authors).some(a => searchable(a) === searchable(f.author))) return false;
    if (!wildcard(f.collection) && ![w.collection,w.universe,w.group].some(a => searchable(a) === searchable(f.collection))) return false;
    if (!matches(getBookApproval(book), f.approval)) return false;
    if (!matches(wf.editionStatus || book.situacao, first(f.editionStatus, f.status))) return false;
    if (!matches(m.coverStatus, f.coverStatus)) return false;
    if (!wildcard(f.loanStatus) && !matches(isLoaned(book) ? 'Emprestado' : 'No acervo', f.loanStatus)) return false;
    if (f.pendingOnly && isApproved(book)) return false;
    return true;
  });
  const sort = searchable(first(f.sort, f.sortBy, 'codigo'));
  const sorters = {
    titulo: (a,b) => compareText(getBookTitle(a),getBookTitle(b)), title: (a,b) => compareText(getBookTitle(a),getBookTitle(b)),
    autor: (a,b) => compareText(getBookAuthor(a),getBookAuthor(b)), author: (a,b) => compareText(getBookAuthor(a),getBookAuthor(b)),
    editora: (a,b) => compareText(getBookPublisher(a),getBookPublisher(b)), publisher: (a,b) => compareText(getBookPublisher(a),getBookPublisher(b)),
    ano: (a,b) => compareText(a.edition?.year,b.edition?.year), year: (a,b) => compareText(a.edition?.year,b.edition?.year),
    grupo: (a,b) => compareText(getBookGroup(a),getBookGroup(b)), group: (a,b) => compareText(getBookGroup(a),getBookGroup(b)),
    local: (a,b) => compareText(getBookLocal(a),getBookLocal(b)), location: (a,b) => compareText(getBookLocal(a),getBookLocal(b)),
    status: (a,b) => compareText(getBookApproval(a),getBookApproval(b)),
    updated: (a,b) => compareText(first(a.workflow?.updatedAt,a.workflow?.reviewedAt), first(b.workflow?.updatedAt,b.workflow?.reviewedAt)),
  };
  const desc = sort.endsWith('-desc') || sort.endsWith('_desc');
  const sorter = sorters[sort.replace(/[-_]desc$|[-_]asc$/, '')] || ((a,b) => compareText(a.id,b.id));
  return result.slice().sort((a,b) => (desc ? -1 : 1) * (sorter(a,b) || compareText(a.id,b.id)));
}

export function getStats(books = [], meta = {}) {
  const list = Array.isArray(books) ? books : [];
  const countBy = getter => { const result = {}; for (const b of list) { const key = getter(b); if (!['__proto__','constructor','prototype'].includes(key)) result[key] = (result[key] || 0) + 1; } return result; };
  const unlocated = list.filter(b => !/^(P\d{2}|C\d{2})$/.test(getBookLocal(b))).length;
  const total = list.length;
  const confirmed = list.filter(isApproved).length;
  const covers = list.filter(b => { const m = obj(b.media); return m.frontPhotoRef !== null && m.frontPhotoRef !== undefined && m.frontPhotoRef !== '' || !!getConfirmedCover(b); }).length;
  return { total, confirmed, covers, pending: total - confirmed, loans: list.filter(isLoaned).length, unlocated,
    locations: countBy(getBookLocal), groups: countBy(getBookGroup),
    withISBN: list.filter(b => !!(b.edition?.isbn13 || b.edition?.isbn10 || b.edition?.issn)).length,
    withCandidates: list.filter(b => !!(b.candidate?.isbn || b.candidate?.image || b.candidate?.publisher || b.candidate?.pages || b.candidate?.year)).length,
    displayableCovers: list.filter(b => !!getConfirmedCover(b, meta)).length,
    previousCount: meta.contagem_anterior ?? null,
    quantitySum: list.reduce((sum,b) => sum + (positiveNumber(b.ownership?.quantity) || 1), 0),
  };
}

/** MissingVolumes are gaps among numbered catalogue records, not proof of absence from the physical library. */
export function getCollections(books = []) {
  const map = new Map();
  for (const b of books) {
    const w = obj(b.work);
    const name = str(w.collection || w.universe || w.group);
    if (!name || name === 'Sem grupo') continue;
    if (!map.has(name)) map.set(name, []);
    map.get(name).push(b);
  }
  return [...map.entries()].map(([name, rows]) => {
    const explicit = rows.filter(b => str(b.work?.collection || b.work?.universe));
    const volumes = [...new Set(explicit.map(b => positiveNumber(b.work?.volume)).filter(n => Number.isInteger(n) && n <= 100))].sort((a,b)=>a-b);
    const missingVolumes = volumes.length && volumes.at(-1) > 1 ? Array.from({length:volumes.at(-1)},(_,i)=>i+1).filter(n=>!volumes.includes(n)) : [];
    return { name, books: rows.slice().sort((a,b) => compareText(a.work?.volume,b.work?.volume) || compareText(getBookTitle(a),getBookTitle(b))), volumes, missingVolumes, total: rows.length };
  }).sort((a,b)=>compareText(a.name,b.name));
}

function mergeNonEmpty(oldValue, newValue) {
  if (isEmpty(newValue)) return clone(oldValue);
  if (Array.isArray(newValue) || typeof newValue !== 'object') return clone(newValue);
  const merged = { ...obj(oldValue) };
  for (const key of Object.keys(newValue)) {
    if (['__proto__','prototype','constructor'].includes(key)) continue;
    merged[key] = mergeNonEmpty(merged[key], newValue[key]);
  }
  return merged;
}

const EDIT_ROOTS = ['work','edition','ownership','media','candidate','workflow','provenance'];
const EDIT_IGNORED = new Set(['workflow.updatedAt','workflow.reviewedAt','workflow.userEdits','workflow.missingFields','edition.isbnValid']);
function changedPaths(before, after, root) {
  if (EDIT_IGNORED.has(root)) return [];
  if (Array.isArray(before) || Array.isArray(after) || before === null || after === null || typeof before !== 'object' || typeof after !== 'object') {
    return JSON.stringify(before) === JSON.stringify(after) ? [] : [root];
  }
  const keys = new Set([...Object.keys(before),...Object.keys(after)]);
  return [...keys].filter(k=>!['__proto__','constructor','prototype'].includes(k)).flatMap(k=>changedPaths(before[k],after[k],`${root}.${k}`));
}
function preservePath(target, source, path) {
  const keys = str(path).split('.');
  if (keys.length < 2 || keys.length > 15 || !EDIT_ROOTS.includes(keys[0]) || keys.some(k=>!k || ['__proto__','constructor','prototype'].includes(k)) || EDIT_IGNORED.has(path)) return;
  const lastKey = keys.pop();
  let dst = target, src = source;
  for (const k of keys) {
    if (!has(src,k) || !src[k] || typeof src[k] !== 'object') return;
    if (!dst[k] || typeof dst[k] !== 'object') dst[k] = {};
    dst = dst[k]; src = src[k];
  }
  if (has(src,lastKey)) dst[lastKey] = clone(src[lastKey]);
}

function idbOpen(dbName = DB_NAME) {
  return new Promise((resolve,reject) => {
    if (!globalThis.indexedDB) { reject(new Error('IndexedDB indisponível.')); return; }
    const request = indexedDB.open(dbName, 1);
    request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains(DB_STORE)) request.result.createObjectStore(DB_STORE); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Falha no IndexedDB.'));
    request.onblocked = () => reject(new Error('Banco local bloqueado por outra aba.'));
  });
}
async function idbRead(dbName = DB_NAME) {
  const db = await idbOpen(dbName);
  try { return await new Promise((resolve,reject) => { const tx = db.transaction(DB_STORE, 'readonly'); const req = tx.objectStore(DB_STORE).get(DB_KEY); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); }); }
  finally { db.close(); }
}
async function idbWrite(data, dbName = DB_NAME) {
  const db = await idbOpen(dbName);
  try { await new Promise((resolve,reject) => { const tx = db.transaction(DB_STORE, 'readwrite'); tx.objectStore(DB_STORE).put(data, DB_KEY); tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error || new Error('Transação local cancelada.')); }); }
  finally { db.close(); }
}

export class BookStore {
  constructor(options = {}) {
    this.books = [];
    this.meta = { schemaVersion: SCHEMA_VERSION };
    this.storageStatus = 'Memória';
    this.persistence = options.persistence !== false;
    // Every authenticated account has a distinct local cache. Legacy unscoped data
    // is deliberately not auto-migrated into any user's account.
    this.namespace = str(options.namespace);
    const suffix = this.namespace ? '/' + encodeURIComponent(this.namespace) : '';
    this._dbName = DB_NAME + suffix;
    this._localKey = LOCAL_KEY + suffix;
    this._queue = Promise.resolve();
  }
  async load() {
    if (!this.persistence) return { books: this.books, meta: this.meta };
    let dbData, localData, dbAvailable = false, localAvailable = false, localReadError = null;
    try { dbData = await idbRead(this._dbName); dbAvailable = true; } catch (_) { /* use device-local backup */ }
    try { const raw = globalThis.localStorage?.getItem(this._localKey); localAvailable = !!globalThis.localStorage; localData = raw ? JSON.parse(raw) : undefined; }
    catch (err) { localReadError = err; }
    const timestamp = data => Date.parse(first(data?.savedAt, data?.meta?.savedAt, data?.meta?.importedAt, '')) || 0;
    const preferLocal = !!localData && (!dbData || timestamp(localData) > timestamp(dbData));
    const candidates = preferLocal ? [[localData,'LocalStorage'],[dbData,'IndexedDB local']] : [[dbData,'IndexedDB local'],[localData,'LocalStorage']];
    let dataError = localReadError;
    let loaded = false;
    this.storageStatus = dbAvailable ? 'IndexedDB local' : localAvailable ? 'LocalStorage' : 'Memória (não persistente)';
    for (const [data, source] of candidates) {
      if (!data) continue;
      try { const catalog = normalizeCatalog(data); this.books = catalog.books; this.meta = catalog.meta; this.storageStatus = source; loaded = true; break; }
      catch (error) { dataError = error; }
    }
    if (!loaded && dataError) throw new Error('O backup local não pôde ser lido. Nenhum dado salvo foi substituído. Importe um backup JSON válido.');
    // A localStorage write made during temporary IDB failure must not disappear when IDB recovers.
    if (loaded && this.storageStatus === 'LocalStorage' && dbAvailable) {
      try { await idbWrite(localData, this._dbName); this.storageStatus = 'IndexedDB local'; } catch (_) { /* retain local backup untouched */ }
    }
    return { books: this.books, meta: this.meta };
  }
  async save() {
    const savedAt = new Date().toISOString();
    this.meta = { ...this.meta, savedAt };
    const snapshot = clone({ schemaVersion: SCHEMA_VERSION, savedAt, books: this.books, meta: this.meta });
    if (!this.persistence) { this.storageStatus = 'Memória (não persistente)'; return { books: this.books, meta: this.meta }; }
    const task = async () => {
      try { await idbWrite(snapshot, this._dbName); this.storageStatus = 'IndexedDB local'; }
      catch (err) {
        try {
          if (!globalThis.localStorage) throw new Error('Armazenamento local indisponível.');
          globalThis.localStorage.setItem(this._localKey, JSON.stringify(snapshot));
          this.storageStatus = 'LocalStorage';
        } catch (_) { this.storageStatus = 'Memória (não persistente)'; throw new Error('O catálogo foi atualizado em memória, mas não pôde ser salvo neste navegador. Exporte um backup JSON.'); }
      }
      return { books: this.books, meta: this.meta };
    };
    // Serialize writes; a rejected write does not poison the queue.
    this._queue = this._queue.catch(() => {}).then(task);
    return this._queue;
  }
  async import(input, { merge = false } = {}) {
    const incoming = normalizeCatalog(input);
    if (merge) {
      const map = new Map(this.books.map(b => [b.id,b]));
      for (const book of incoming.books) {
        // Preserve already approved typed data and photos; merge newly researched candidates/notes.
        const existing = map.get(book.id);
        if (!existing) map.set(book.id,book);
        else {
          const reviewed = isApproved(existing);
          const oldUserEdits = cleanStrings(existing.workflow?.userEdits);
          const legacyEdited = !!existing.workflow?.updatedAt && !has(existing.workflow,'userEdits');
          // Unreviewed research may be enriched by a later import; approved/legacy-edited data remains authoritative.
          const combined = reviewed || legacyEdited ? mergeNonEmpty(book,existing) : mergeNonEmpty(existing,book);
          if (reviewed || legacyEdited) combined.workflow.approval = existing.workflow.approval;
          // Candidate observations remain separate. Add newly sourced candidates/provenance without promoting them.
          combined.candidate = mergeNonEmpty(existing.candidate,book.candidate);
          combined.provenance = mergeNonEmpty(existing.provenance,book.provenance);
          combined.media.candidateImage = combined.candidate.image || combined.media.candidateImage;
          combined.media.candidatePage = combined.candidate.page || combined.media.candidatePage;
          combined.workflow.userEdits = oldUserEdits;
          for (const path of oldUserEdits) preservePath(combined,existing,path);
          // The raw source is the first imported source; retain new candidate data via canonical fields.
          combined.raw = existing.raw || book.raw;
          combined.media.photoRefs = [...new Set([...arr(existing.media?.photoRefs),...arr(book.media?.photoRefs)])];
          combined.media.inventoryPhotos=[...new Map([...arr(book.media?.inventoryPhotos),...arr(existing.media?.inventoryPhotos)].filter(p=>p?.id&&p?.data).map(p=>[p.id,p])).values()];
          combined.media.sourceFiles = cleanStrings([...arr(existing.media?.sourceFiles),...arr(book.media?.sourceFiles)]);
          combined.provenance.sources = cleanStrings([...arr(existing.provenance?.sources),...arr(book.provenance?.sources)]);
          if (!oldUserEdits.includes('media.frontPhotoRef') && existing.media?.frontPhotoRef == null && book.media?.frontPhotoRef != null && searchable(book.media?.coverType).includes('foto do exemplar')) {
            combined.media.frontPhotoRef = book.media.frontPhotoRef;
            combined.media.coverType = book.media.coverType;
            combined.media.coverStatus = book.media.coverStatus;
          }
          // A merge is not an explicit trash/restore operation. Preserve the local decision.
          if (isTrashed(existing)) combined.workflow.trashedAt = existing.workflow.trashedAt;
          else delete combined.workflow.trashedAt;
          map.set(book.id,normalizeBook(combined));
        }
      }
      this.books = [...map.values()];
      this.meta = mergeNonEmpty(this.meta, incoming.meta);
    } else { this.books = incoming.books; this.meta = incoming.meta; }
    this.meta = { ...this.meta, schemaVersion: SCHEMA_VERSION, importedAt: new Date().toISOString() };
    return this.save();
  }
  async upsert(record) {
    const b = normalizeBook(record);
    const index = this.books.findIndex(row => row.id === b.id);
    const prior = index >= 0 ? this.books[index] : null;
    if (prior) {
      if (isTrashed(prior)) b.workflow.trashedAt = prior.workflow.trashedAt;
      else delete b.workflow.trashedAt;
    }
    const editPaths = prior ? EDIT_ROOTS.flatMap(root=>changedPaths(prior[root],b[root],root)) : [];
    b.workflow.userEdits = cleanStrings([...arr(prior?.workflow?.userEdits),...arr(b.workflow.userEdits),...editPaths]);
    b.workflow.updatedAt = new Date().toISOString();
    if (index === -1) this.books.push(b); else this.books[index] = b;
    await this.save(); return b;
  }
  get activeBooks() { return this.books.filter(book => !isTrashed(book)); }
  get trashedBooks() { return this.books.filter(isTrashed); }
  async setTrashed(id, trashed) {
    const book = this.get(id);
    if (!book || isTrashed(book) === Boolean(trashed)) return false;
    book.workflow = { ...book.workflow };
    if (trashed) book.workflow.trashedAt = new Date().toISOString();
    else delete book.workflow.trashedAt;
    this.meta = { ...this.meta, localSync: { ...this.meta.localSync, revision: this.meta.localSync?.revision ?? null, dirty:true } };
    await this.save();
    return true;
  }
  async remove(id) {
    const index = this.books.findIndex(row => row.id === id);
    if (index < 0) return false;
    this.books.splice(index,1); await this.save(); return true;
  }
  async approve(id, status = 'Aprovado') {
    const current = this.books.find(b => b.id === id);
    if (!current) throw new Error('Ficha não encontrada.');
    return this.upsert({ ...current, aprovacao: status, workflow: { ...current.workflow, approval: str(status) || 'Pendente', reviewedAt:new Date().toISOString() } });
  }
  get(id) { return this.books.find(b => b.id === id) || null; }
  clearMemory() { this.books = []; this.meta = { schemaVersion: SCHEMA_VERSION }; }
  exportJSON() { return JSON.stringify({ schemaVersion: SCHEMA_VERSION, exportedAt: new Date().toISOString(), meta: this.meta, books: this.books }, null, 2); }
  exportCSV() { return exportCSV(this.activeBooks); }
}

/** CSV uses semicolon and UTF-8 BOM (Excel pt-BR). Avoid formula injection. */
function csvValue(value) {
  let s = Array.isArray(value) ? value.map(str).join('; ') : str(value);
  if (/^[\t\r\n ]*[=+\-@]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
const CSV_COLUMNS = [
  ['Código', b=>b.id],['Localização',getBookLocal],['Posição',b=>b.ownership.position],['Quantidade de exemplares',b=>b.ownership.quantity],
  ['Título',getBookTitle],['Subtítulo',b=>b.work.subtitle],['Título original',b=>b.work.originalTitle],['Título traduzido (informativo)',b=>b.work.titleTranslation],['Nota da tradução do título',b=>b.work.titleTranslationNote],['Ano original',b=>b.work.originalYear],['Autores/créditos',b=>b.work.authors],['Tradutor(es)',b=>b.work.translator],
  ['Editora',getBookPublisher],['Selo',b=>b.edition.imprint],['Cidade',b=>b.edition.city],['País',b=>b.edition.country],
  ['Edição',b=>b.edition.edition],['Impressão',b=>b.edition.printing],['Ano',b=>b.edition.year],['ISBN referência',b=>b.edition.isbnReference],
  ['ISBN-10',b=>b.edition.isbn10],['ISBN-13',b=>b.edition.isbn13],['ISSN',b=>b.edition.issn],['Páginas',b=>b.edition.pages],
  ['Idioma',b=>b.work.language],['Subassuntos',b=>b.work.subsubjects],['Leitura',b=>b.work.bieReading?.status],['Vínculo de leitura',b=>b.work.bieReading?.groupId],['Assuntos',b=>b.work.subjects],['Gêneros/categorias',b=>b.work.genres],['CDD',b=>b.edition.cdd],['CDU',b=>b.edition.cdu],['Situação CDD',b=>b.edition.cddStatus],['Situação CDU',b=>b.edition.cduStatus],['Digitalização bibliográfica',b=>b.workflow.catalogScanStatus],
  ['Grupo',getBookGroup],['Coleção',b=>b.work.collection],['Universo/saga',b=>b.work.universe],['Volume',b=>b.work.volume],['Sinopse',b=>b.work.synopsis],
  ['Altura (cm)',b=>b.edition.dimensions.heightCm],['Largura (cm)',b=>b.edition.dimensions.widthCm],['Espessura (cm)',b=>b.edition.dimensions.thicknessCm],['Encadernação',b=>b.edition.binding],
  ['Conservação',b=>b.ownership.condition],['Posse',b=>b.ownership.status],['Destinatário do empréstimo',b=>b.ownership.loan.borrower],['Data do empréstimo',b=>b.ownership.loan.loanDate],['Data prevista de devolução',b=>b.ownership.loan.dueDate],['Notas do empréstimo',b=>b.ownership.loan.notes],
  ['Situação da edição',b=>b.workflow.editionStatus],['Aprovação',getBookApproval],['Pesquisa',b=>b.workflow.researchStatus],['Homologação de capa',b=>b.workflow.coverApproval],['Conferência física',b=>b.ownership.inventoryStatus],['Grupo de possíveis duplicidades',b=>b.ownership.duplicateGroup],['Conciliação',b=>b.ownership.duplicateStatus],['Evidência de inventário',b=>b.ownership.inventoryEvidence],['Papel na coleção',b=>b.work.collectionRole],['Última devolução',b=>b.ownership.loan.returnedDate],['Campos pendentes',b=>b.workflow.missingFields],['Observações',b=>b.workflow.notes],
  ['ISBN candidato (não homologado)',b=>b.candidate.isbn],['Editora candidata',b=>b.candidate.publisher],['Ano candidato',b=>b.candidate.year],['Páginas candidatas',b=>b.candidate.pages],
  ['Capa digital URL',b=>b.media.digitalCover?.url],['Capa digital fonte',b=>b.media.digitalCover?.source],['Capa digital seleção',b=>b.media.digitalCover?.mode],['Capa digital evidências',b=>b.media.digitalCover?.evidence],['Capa origem',b=>b.media.coverType],['Capa situação',getBookCoverStatus],['Capa aprovação',b=>b.media.coverReview],['Fonte da capa',b=>b.media.coverSource],['Foto frontal ID',b=>b.media.frontPhotoRef],['Foto contracapa ID',b=>b.media.backPhotoRef],['Foto lombada ID',b=>b.media.spinePhotoRef],['Fotos de referência IDs',b=>b.media.photoRefs],['Arquivos de origem',b=>b.media.sourceFiles],
  ['Imagem candidata (não homologada)',b=>b.media.candidateImage],['Página da imagem candidata',b=>b.media.candidatePage],['Fontes de conferência',b=>b.provenance.sources],
  ['Fonte principal histórica',b=>b.fonte_para_conferencia],['Outra fonte histórica',b=>b.outra_fonte],['ISBN anotado originalmente',b=>b.isbn_anotado_original],['ISBN indicado inválido',b=>b.isbn_invalido],['ISBN validado por dígito',b=>b.edition.isbnValid],['Localizado em pesquisa anterior',b=>b.numero_localizado_na_pesquisa],
  ['Proveniência por campo (JSON)',b=>JSON.stringify(b.provenance.fields)],['Dados candidatos adicionais (JSON)',b=>JSON.stringify(b.candidate)],['Divergências conferidas (JSON)',b=>JSON.stringify(b.workflow.resolvedConflictKeys||[])],['Campos editados localmente',b=>b.workflow.userEdits],['Dados originais (JSON)',b=>JSON.stringify(b.raw)],
];
export function exportCSV(books) {
  const lines = [CSV_COLUMNS.map(col=>csvValue(col[0])).join(';')];
  for (const input of books) { const b = normalizeBook(input); lines.push(CSV_COLUMNS.map(col=>csvValue(col[1](b))).join(';')); }
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}
export function downloadText(filename, content, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], {type:mime});
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = href; a.download = filename; a.style.display='none';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(href), 2000);
}


/** Private, explicit corrections. Nothing is seeded in the public site.
 * Only a narrow whitelist of user-confirmed metadata fields may be edited. */
const correctionFields=new Set(['ownership.status','ownership.loan.status','work.titleTranslation','work.titleTranslationNote','work.universe','work.collection','work.collectionRole','work.group']);
const correctionToken=value=>searchable(value).replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const correctionAuthor=value=>correctionToken(value).replace(/\s+/g,'');
const correctionStatuses=new Set(['No acervo','Emprestado','Ausente','Sem localização confirmada']);
function correctionSet(target,changes){
  if(!changes||typeof changes!=='object'||Array.isArray(changes)||!Object.keys(changes).length)throw new Error('Correção sem campos.');
  for(const [path,value] of Object.entries(changes)){
    if(!correctionFields.has(path)||typeof value!=='string'||value.length>500)throw new Error('Campo de correção inválido: '+path);
    if(path.startsWith('ownership.')&&!correctionStatuses.has(value))throw new Error('Situação de exemplar inválida.');
    const keys=path.split('.');let node=target;
    for(const k of keys.slice(0,-1)){if(!node[k]||typeof node[k]!=='object')node[k]={};node=node[k];}
    node[keys.at(-1)]=value;
  }
}
export function planConfirmedCorrections(books=[],patch){
  if(patch?.format!=='book-lab-corrections-v1'||!Array.isArray(patch.operations)||!patch.operations.length||patch.operations.length>20)throw new Error('Pacote de correções inválido.');
  const result=books.slice(),summary=[];
  for(const op of patch.operations){
    if(!op||!['set','ensure'].includes(op.op))throw new Error('Operação de correção inválida.');
    let index=-1,created=false,prior,draft;
    if(op.op==='set'){
      index=result.findIndex(b=>b.id===op.id);
      if(index<0)throw new Error('Ficha não encontrada: '+str(op.id));
      prior=result[index];
      if(isTrashed(prior))throw new Error('Ficha na lixeira: '+prior.id+'. Restaure antes de corrigir.');
      if(!str(op.expectTitle)||correctionToken(getBookTitle(prior))!==correctionToken(op.expectTitle))throw new Error('Título da ficha '+prior.id+' não corresponde ao esperado.');
      draft=clone(prior);
    }else{
      const name=str(op.title),authorName=str(op.author),wanted=correctionToken(name),who=correctionAuthor(authorName);
      if(!wanted||!who||name.length>200||authorName.length>200||!/^BL-[A-Za-z0-9-]{3,80}$/.test(str(op.createId)))throw new Error('Dados de inclusão insuficientes.');
      const excluded=Array.isArray(op.excludeTitleIncludes)?op.excludeTitleIncludes.filter(v=>typeof v==='string').map(correctionToken).filter(Boolean):[];
      const titleMatches=b=>{const t=correctionToken(getBookTitle(b));return !excluded.some(v=>t.includes(v))&&(t===wanted||!!op.matchPrefix&&t.startsWith(wanted+' '));};
      const authorMatches=b=>arr(b.work?.authors).some(a=>correctionAuthor(a)===who);
      const matches=result.filter(b=>titleMatches(b)&&authorMatches(b));
      if(matches.length>1)throw new Error('Mais de uma ficha pode corresponder a '+name+'. Confira manualmente antes de corrigir.');
      if(matches.length===1){
        prior=matches[0];index=result.indexOf(prior);
        if(isTrashed(prior))throw new Error('A obra '+name+' está na lixeira. Restaure antes de corrigir.');
        if(op.changes?.['ownership.status']&&Number(prior.ownership?.quantity)>1)throw new Error('A ficha de '+name+' possui vários exemplares; confirme a situação de cada um manualmente.');
        draft=clone(prior);
      }else{
        if(result.some(b=>titleMatches(b)&&!arr(b.work?.authors).filter(Boolean).length))throw new Error('Existe uma ficha semelhante sem autor confirmado: '+name+'. Confira antes de criar outra.');
        if(result.some(b=>b.id===op.createId))throw new Error('Código de inclusão já utilizado.');
        draft={id:op.createId,work:{title:name,authors:[authorName]},edition:{},ownership:{quantity:1},workflow:{approval:'Pendente',editionStatus:'Edição a conferir',notes:str(op.createNote).slice(0,500)},media:{},provenance:{},candidate:{}};
        created=true;
      }
    }
    correctionSet(draft,op.changes);
    const updated=normalizeBook(draft),requestedPaths=Object.keys(op.changes),alreadyConfirmed=new Set(arr(prior?.workflow?.userEdits));
    const paths=requestedPaths.filter(path=>!prior||!alreadyConfirmed.has(path)||JSON.stringify(path.split('.').reduce((node,k)=>node?.[k],prior))!==JSON.stringify(path.split('.').reduce((node,k)=>node?.[k],updated)));
    if(created||paths.length){
      updated.workflow.userEdits=cleanStrings([...arr(prior?.workflow?.userEdits),...requestedPaths,...(created?['work.title','work.authors','ownership.quantity','workflow.notes']:[])]);
      updated.workflow.updatedAt=new Date().toISOString();
      if(created)result.push(updated);else result[index]=updated;
    }
    summary.push({id:updated.id,title:getBookTitle(updated),author:getBookAuthor(updated),created,changed:paths.length,paths,changes:paths.map(path=>({path,from:prior?path.split('.').reduce((node,k)=>node?.[k],prior):'',to:path.split('.').reduce((node,k)=>node?.[k],updated)}))});
  }
  return {books:result,summary,changed:summary.filter(x=>x.created||x.changed).length};
}
