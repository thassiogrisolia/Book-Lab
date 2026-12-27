# BIE Lab — central experimental

Acesse `bie-lab.html` por um servidor HTTP estático. Para uso opcional sem hospedagem, execute `node bie-lab-local.mjs` e abra o endereço local exibido. O servidor usa uma lista explícita de arquivos e escuta somente na interface loopback.

A central reúne Pesquisa, Gold/Dataset, Performance, Cover, Validação de capas, Rarity, Classification, Relations e Integrity. A pesquisa inicia em modo simulado, sem chamadas externas. O modo real envia apenas os campos bibliográficos preenchidos manualmente às fontes empregadas pelo BIE, após o clique em buscar. Nunca grava no acervo.

A central não carrega a interface autenticada do Book Lab. Preserve arquivos pessoais fora do repositório. A validação visual, curadoria de dados reais e o lote de 20 capas continuam pendentes. Nenhum deploy de produção está implícito.
