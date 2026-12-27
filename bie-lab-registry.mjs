export const LAB_MODULES=Object.freeze([
  {
    "id": "search",
    "title": "Pesquisa bibliográfica",
    "href": "bie-search-lab.html",
    "description": "Identidade, concordâncias, conflitos e evidências parciais."
  },
  {
    "id": "gold",
    "title": "Gold / Dataset",
    "href": "bie-dataset.html",
    "description": "Auditoria, curadoria e conjuntos de avaliação."
  },
  {
    "id": "performance",
    "title": "Performance",
    "href": "bie-performance.html",
    "description": "Métricas de qualidade e comparações entre versões."
  },
  {
    "id": "cover",
    "title": "Cover",
    "href": "cover-lab.html",
    "description": "Revisão e associação de imagens de capa."
  },
  {
    "id": "cover-validation",
    "title": "Validação de capas",
    "href": "cover-validation.html",
    "description": "Avaliação de capas inéditas; lote de 20 fotos adiado."
  },
  {
    "id": "rarity",
    "title": "Rarity",
    "href": "bie-rarity.html",
    "description": "Classificação por edição e singularidade do exemplar."
  },
  {
    "id": "classification",
    "title": "Classification",
    "href": "bie-classification.html",
    "description": "CDD, CDU, assuntos, gêneros, coleções e organização de prateleiras."
  },
  {
    "id": "relations",
    "title": "Relations",
    "href": "bie-relations.html",
    "description": "Vínculos bibliográficos, exemplares e lacunas documentadas de coleções."
  },
  {
    "id": "integrity",
    "title": "Integrity",
    "href": "bie-integrity.html",
    "description": "Auditoria do acervo e fila priorizada de inconsistências."
  }
].map(Object.freeze));
export const LAB_ASSETS=Object.freeze([
  "bie-lab.html",
  "bie-lab.css",
  "bie-lab-ui.js",
  "bie-lab-registry.mjs",
  "bie-search-lab.html",
  "bie-search-lab-ui.js",
  "bie-search-fixtures.mjs",
  "bie-panel.js",
  "bie-search.mjs",
  "bibliography.js",
  "covers.js",
  "data.js",
  "bie-core.mjs",
  "bie-confidence.mjs",
  "bie-isbn.mjs",
  "bie-performance.html",
  "bie-performance-ui.js",
  "bie-performance.mjs",
  "bie-dataset.html",
  "bie-dataset-ui.js",
  "bie-dataset.mjs",
  "cover-lab.html",
  "cover-preview.js",
  "cover-lab.js",
  "cover-workflow.js",
  "cover-image.js",
  "cover-evidence.js",
  "cover-validation.html",
  "cover-validation-ui.js",
  "bie-cover-validation.mjs",
  "bie-rarity.html",
  "bie-rarity-ui.js",
  "bie-rarity.mjs",
  "bie-classification.html",
  "bie-classification-ui.js",
  "bie-classification.mjs",
  "bie-relations.html",
  "bie-relations-ui.js",
  "bie-relations.mjs",
  "bie-relations-fixtures.mjs",
  "bie-integrity.html",
  "bie-integrity-ui.js",
  "bie-integrity.mjs",
  "bie-integrity-fixtures.mjs"
]);
export function resolveLabAsset(pathname){
    if(pathname==='/')return 'bie-lab.html';
    if(typeof pathname!=='string'||!pathname.startsWith('/'))return null;
    const file=pathname.slice(1);
    return LAB_ASSETS.includes(file)?file:null;
}
