# BIE Cover — laboratório restaurado (ensaio)

O laboratório recebe fotos já escolhidas pelo usuário, processa os pixels localmente, sugere os quatro cantos e permite revisão manual. A arte de reconstrução deve ser fornecida e revisada pelo usuário; o laboratório não promete reconstrução automática de elementos cobertos ou textos ilegíveis. As métricas visuais não aprovam arte nem confirmam edição. O módulo de produção covers.js e o acervo permanecem intactos.

O adaptador experimental exige o mesmo bookId no candidato digital e na evidência de equivalência. Uma capa já aprovada pelo workflow é preservada, inclusive se existir uma nova candidata. O Core não autoriza escrita automática.

## Ensaio de 20 fotos inéditas

1. Abra o laboratório cover-lab.html por servidor local autorizado (`node cover-local.mjs` na raiz). O código está versionado no GitHub; as imagens permanecem privadas.
2. Selecione 20 fotos inéditas do acervo, variando orientação, reflexos, sombras e obstruções. Não use imagens de calibração anterior.
3. Confira independentemente os quatro cantos. Marque manualmente quando necessário. Exporte as referências privadas e o diagnóstico JSON. O relatório v2 elimina duplicações exatas dentro do lote usando o identificador interno, sem exportar hashes de fotos ou nomes de arquivo.
4. Abra cover-validation.html pelo link do laboratório. Classifique manualmente as condições de cada foto (mais de uma interferência é permitida).
5. Revise cobertura geométrica, abstenções e desvios. A tolerância padrão de 5% do lado menor é provisória e configurável, não um critério de aprovação. O tamanho mínimo de 20 fotos anotadas sinaliza apenas prontidão de revisão.
6. Guarde os relatórios de validação em local privado. Não publique fotos, cantos, arte de capa ou dados privados no repositório público.

O laboratório não consegue verificar sozinho se o lote é inédito em relação a outros ensaios, ou se a arte representa a edição física. Isso exige revisão humana. Nenhuma capa é alterada no Book Lab em produção.
