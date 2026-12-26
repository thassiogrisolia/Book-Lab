# BIE Gold / Dataset 1.0 (ensaio)

Os mecanismos não criam verdades bibliográficas a partir de resultados de busca. O Gold precisa ser verificado por uma pessoa com evidência identificável. Os arquivos reais devem permanecer privados; não faça commit dos dados no GitHub público.

Dataset: array de registros com id (único), title, author e isbn. O campo opcional group reúne obras relacionadas para impedir vazamento entre calibração e avaliação. Propriedades extras são ignoradas na exportação das entradas do Runner. Um ISBN de pesquisa inválido pode ser um caso OCR e é sinalizado, não corrigido automaticamente.

Gold: objeto com references, um array de registros id + fields. Cada campo possui status, value e evidence. Para status verified, value deve ser válido e evidence deve ser referência textual não vazia (legada) ou objeto com source e reference. O status verified representa uma declaração humana, não confirmação automática pelo BIE. O rascunho tem apenas valores nulos e status pending.

Exemplo sintético (não representa uma obra real): {"references":[{"id":"example","fields":{"title":{"status":"pending","value":null,"evidence":null}}}]}

```
node bie-dataset-cli.mjs draft inputs.json gold-draft.json
node bie-dataset-cli.mjs audit inputs.json gold.json
node bie-dataset-cli.mjs split inputs.json gold.json private-new-dir bie-1
```

Use o painel bie-dataset.html em um servidor HTTP autorizado. Ele permite abrir e exportar JSON no navegador, sem upload. A separação mantém grupos conectados por título normalizado, ISBN, identidade verificada no Gold ou group no mesmo lado. É determinística para a mesma semente e IDs. A proporção de 20% é por grupos, não por casos; o tamanho real pode diferir. Se houver apenas um grupo, não há conjunto de avaliação independente. Variantes de títulos, traduções e séries podem exigir group explícito revisado pelo usuário. Não consulte os resultados reservados durante a calibração.

A primeira versão valida formato e existência de evidência, não a autenticidade documental. O Runner e Performance Center recebem os arquivos privados exportados. Nenhum Gold real ou dado do usuário é incluído no repositório.
