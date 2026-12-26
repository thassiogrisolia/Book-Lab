# BIE Performance Center (ensaio 1.0)

O centro usa os relatórios privados do Runner. Não faz consultas externas, não altera o catálogo e não envia arquivos. A Suite inclui agregados por modo. Abra bie-performance.html por um servidor HTTP autorizado ou use:

```
node bie-performance-cli.mjs report.json
node bie-performance-cli.mjs earlier.report.json later.report.json
```

- Precisão = acertos / (acertos + erros).
- Cobertura = (acertos + erros) / campos verificáveis no Gold.
- Zero denominador = indicador indisponível, não 100%.
- Latência: média, mediana e percentil 95 das amostras registradas; amostras com falha também são contabilizadas e há indicador separado de consultas sem falha.
- Disponibilidade: proporção de sondagens úteis do Diagnostic, não proporção de provedores bibliográficos independentes.
- Comparação: somente relatórios com a mesma impressão digital da entrada, modo e Gold. Relatórios antigos sem essa identidade não são diretamente comparáveis. Latência é observacional; rede e cotas podem variar.

Mantenha Gold, Dataset, checkpoints e relatórios brutos fora de repositórios públicos. Nenhum relatório real acompanha esta implementação. Não use o indicador de precisão como prova de qualidade sem uma amostra Gold verificada e cobertura suficiente.
