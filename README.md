# Book Lab

Biblioteca pessoal: catálogo, prateleiras, revisão de exemplares e organização de coleções.

## Candidato a release privada

- Login Google obrigatório, inclusive para abrir o catálogo salvo no navegador.
- Apenas UIDs Google verificados e autorizados por um administrador entram no aplicativo.
- Importação de JSON ou HTML anteriormente exportado; preserve seus arquivos originais.
- Catálogo e fotografias nunca estão incluídos nos arquivos públicos do aplicativo.
- Cache de dispositivo isolado por conta; exportação de JSON/CSV para backup.
- Sincronização expressa pelo usuário: enviar ou restaurar uma revisão da nuvem.
- Excluir exemplar move a ficha à lixeira; restauração preserva o cadastro e as fotos. O catálogo e o CSV mostram somente fichas ativas; o JSON e a nuvem incluem a lixeira.

**Ambiente de ensaio publicado.** Projeto Firebase dedicado configurado, com acesso autorizado e envio/recuperação de uma ficha de teste confirmados. A importação completa, a restauração das fotografias e a homologação dos fluxos funcionais permanecem pendentes.

## Configuração Firebase (uma vez)

1. Escolher ou criar um projeto Firebase **dedicado** ao Book Lab e selecionar a edição
   e a região de uma instância Cloud Firestore Native (database padrão). Confirmar que o
   SDK Web e as Security Rules são suportados; não reutilizar banco de outro Lab.
2. Em Authentication, habilitar o provedor Google e configurar o contato de suporte.
   Em Settings > Authorized domains, adicionar o domínio real da página (e
   `localhost` caso necessário para ensaios). Não adicionar protocolo, porta nem caminho.
3. Em Project settings > Your apps, cadastrar o aplicativo Web e obter o objeto
   `firebaseConfig`. Copiar `firebase-config.example.js` para `firebase-config.js` e
   preencher os campos públicos do SDK. Nunca incluir tokens, senha, arquivo JSON de conta
   de serviço ou chave privada.
4. Revisar as regras em `firebase.rules` e os índices em `firestore.indexes.json`.
   A configuração `firebase.json` aponta para esses arquivos. Ensaiar as regras com
   o emulador antes de implantar exclusivamente no projeto Firebase confirmado:

   ```powershell
   clear
   npx -y firebase-tools@latest firestore:databases:list --project PROJECT_ID
   npx -y firebase-tools@latest deploy --only firestore:rules,firestore:indexes --project PROJECT_ID --dry-run
   ```

   O ensaio exige CLI autenticada, edição apropriada e projeto já existente.
   Apenas após aprovação e sucesso do ensaio, implantar sem `--dry-run`.
5. Realizar um primeiro login com o Google em ambiente de ensaio. O acesso ao acervo
   ficará intencionalmente bloqueado se o UID ainda não foi aprovado. Em Firebase Console
   > Authentication > Users, localizar o UID dessa conta (sem precisar compartilhar a
   senha). Em Firestore Data, um administrador deve criar:

   - Coleção: `booklabAuthorizedUsers`
   - ID do documento: o UID exato da conta Google
   - Campo `active`: booleano `true`

   Não liberar outros UIDs. Recarregar a página e entrar novamente. A lista de
   autorização nunca pode ser alterada pelo cliente: o administrador suspende o UID
   alterando `active` para `false` ou removendo o documento.
6. Importar a versão JSON do acervo e, quando disponíveis, as fotografias originais
   via documento HTML exportado anteriormente. Conferir contagens e pendências no
   sistema e realizar o primeiro envio explicitamente. Em um segundo navegador, entrar
   com a mesma conta, restaurar a nuvem e conferir novamente as fichas/fotos. Testar com
   outra conta não autorizada: o catálogo deve permanecer bloqueado.

## Como funciona a sincronização

- Há sincronização automática de mudanças locais e monitoramento do manifesto remoto autorizado. Alterações salvas são agrupadas por 20 segundos; envios automáticos completos são espaçados por pelo menos 90 segundos (180 segundos para snapshots de 8 MiB ou maiores). Não aplica restauração automática enquanto uma ficha estiver aberta, durante operações ou quando houver alterações locais conflitantes.
- A lixeira conserva fichas no próprio snapshot; a contagem interna do manifesto inclui fichas na lixeira, ao contrário da interface. Importações em modo mesclagem preservam a decisão local de excluir ou restaurar fichas existentes. Não há expurgo automático ou eliminação de versões históricas.
- Cada envio usa compressão gzip (quando disponível e menor), SHA-256 e partes de
  até 512 KiB, até 96 MiB por catálogo não comprimido. Cada parte cabe no limite do
  documento Firestore; campos de bytes ficam isentos de indexação.
- Cada lote salva partes contíguas e incrementa atomicamente o contador da versão
  preparada; as regras verificam a existência das partes de cada incremento. O
  manifesto só muda em transação quando a revisão esperada ainda é a atual; conflito
  entre dispositivos impede sobrescrita silenciosa. A restauração verifica manifesto,
  contagem, partes, tamanho e hash antes de disponibilizar os dados ao aplicativo.
- Ao detectar divergência, exporte um JSON de backup do acervo local, restaure a revisão
  remota e revise a mesclagem. Nunca adote toda diferença automaticamente.
- Versões anteriores são mantidas no banco; uma falha intermediária pode deixar uma
  versão `staging` sem alterar o manifesto atual. Limpeza/recuperação dessas versões
  exige procedimento administrativo seguro e ainda não foi automatizada. Firestore
  cobra ou contabiliza armazenamento e operações: acompanhe o consumo e retenção.

## Privacidade e limitações

As regras são um **protótipo a validar** antes da publicação. Exigem autenticação Google
verificada, UID aprovado e proprietário do caminho; negam listagem pública, negação de
escrita na ACL pelo cliente e validam metadados/tamanhos nos creates e updates.
O modelo valida a transição staging → ready em conjunto com a revisão do manifesto;
as regras não percorrem todas as partes para recalcular SHA-256 (limites de acesso).
O cliente valida isso no pull. Uma conta autorizada e comprometida ainda pode
corromper seus próprios dados ou consumir sua cota. Faça backups externos.

O cache local é protegido pelo fluxo do aplicativo, não criptografado no disco. Não
use computador compartilhado sem proteção. Uma autorização revogada impede futuras
leituras e escritas remotas; não apaga cópias já baixadas, backups ou capturas locais.
Para separar também o armazenamento de outros Labs no navegador, prefira uma origem
dedicada (por exemplo, domínio exclusivo do Book Lab) em vez de sites de múltiplos
projetos que compartilham o mesmo domínio.

## Auditoria funcional v0.4

- Filas de revisão para pesquisa, campos, aprovação, capa, divergências, localização, conferência física e possíveis duplicidades. Nenhuma ficha é homologada automaticamente.
- Dados candidatos podem preencher somente campos editáveis após conferência explícita; divergências podem ser marcadas como conferidas sem apagar as fontes.
- Fotografias originais podem ser vinculadas explicitamente como frente; novas imagens carregadas voltam à curadoria pendente. A homologação da capa é separada da aprovação bibliográfica.
- Filtros de universo, tema, edição e fila de revisão; ordenação por localização e posição; coleções e volumes registrados; devolução de empréstimo e exportação dos campos de inventário.
- Testes sintéticos reproduzíveis (Node 22+): `node --test tests/*.test.mjs`. Não há dados reais nessas fixtures; os testes não acessam Firebase. O teste do codec exige Web Crypto. A validação em navegador real ainda é necessária.

## Capas digitais v0.5

- As fotos físicas são referências privadas, ocultadas do catálogo e da biblioteca 3D, inclusive quando são fotos frontais; ficam disponíveis na ficha. Somente uma capa digital selecionada ou um arquivo limpo explicitamente confirmado pode ser exibido.
- A busca é iniciada pelo usuário. Aproveita as URLs e evidências anteriores, consulta ISBN e título/autoria em lotes na Open Library e complementa ISBNs brasileiros via BrasilAPI (até 20 consultas nacionais por rodada). Não usa o ISBN candidato como ISBN confirmado do exemplar, não envia imagens ou dados da conta/UID e não faz scraping de páginas.
- A comparação visual opcional usa Canvas local, recortes centrais e rotação em quatro orientações; depende de permissão CORS para ler a capa externa. Ausência de correspondência inequívoca apresenta alternativas na ficha, incluindo a fonte e os metadados divergentes. A seleção automática não homologa a edição física.
- A escolha de capa fica salva como referência HTTPS, com fonte, evidência e modo automático/manual, no mesmo snapshot privado. As imagens externas são carregadas sob demanda, sem referenciador; a disponibilidade depende do provedor. O usuário pode retirar a seleção, reabrir busca ou anexar uma capa limpa. URLs retiradas não são selecionadas novamente automaticamente.
- Open Library: https://openlibrary.org/dev/docs/api/search e https://openlibrary.org/dev/docs/api/covers . BrasilAPI: https://brasilapi.com.br/docs#tag/ISBN . Respeitar limites; interromper consultas quando houver bloqueio.
- A chave pública do Firebase não é reutilizada em APIs de livros. Não se usa Google Books diretamente sem credencial própria.

## Validação e publicação

Testes locais de codec/concorrência podem ser executados com Node moderno no
workspace. Testes de regras exigem Firebase Emulator Suite, Java e dependências de
teste do Firebase; não utilizam banco de produção. Não considerar a homologação
Google/Firebase concluída até os testes reais, leitura entre dispositivos e negativa de
conta indevida passarem. Publicar somente arquivos de interface/configuração pública;
nunca publicar o JSON/CSV privado, HTML com fotos ou chaves administrativas.


## v0.6 — descoberta multifuente de capas e reconhecimento local

- Na ficha de um livro novo ou existente, pesquise por título ou ISBN, ou selecione a foto frontal / código de barras. O reconhecimento tenta EAN-13 no navegador quando suportado e OCR local (Tesseract.js 5.1.1, português/inglês) com rotações. A foto é temporária, não é usada como capa e não é enviada aos catálogos. O motor e os dados de idioma são baixados sob demanda; o reconhecimento roda em iframe isolado. Confira o texto/ISBN reconhecido antes de salvar.
- Busca em lote por ISBN de exemplar **e por ISBN candidato**, usando Open Library Books API e Google Books Dynamic Links. O ISBN candidato é sempre uma pista, nunca homologação física. Busca por título e autoria em Open Library Search e Google Books Volumes, e complemento nacional via BrasilAPI (Mercado Editorial, Google Books, Open Library e CBL). Cada fonte tem limite próprio; erros não interrompem as demais. O Google Books REST pode exigir chave restrita à Books API e ao domínio do projeto: configuração opcional fica somente na sessão do navegador.
- A escolha automática exige ISBN compatível e evidência independente ou comparação visual local forte, com conferência de título, volume, editora, idioma, ano e disponibilidade da imagem. Divergências e artes ambíguas ficam como opções. Sem foto frontal utilizável ou ISBN físico, pode não ser possível identificar a edição exata pelo título; selecione a opção correta apenas quando necessário. Restrições CORS podem impedir a comparação visual; não há proxy ou upload externo de fotos.
- O botão **Buscar capas automaticamente** realiza pesquisa por lotes e complemento individual; pode demorar vários minutos. O progresso distingue capas localizadas, alternativas e ausência de resultados. Pausar conserva o trabalho local, e uma nova execução prioriza fichas ainda não consultadas. A versão ignora os marcadores incompletos de busca da v0.5; não remova o acervo nem reimporte arquivos. Envie à nuvem após a pesquisa.
- Referências públicas: [Open Library Books API](https://openlibrary.org/dev/docs/api/books), [Open Library Search](https://openlibrary.org/dev/docs/api/search), [Google Books Volumes](https://developers.google.com/books/docs/v1/reference/volumes/list), [Google Books Dynamic Links](https://developers.google.com/books/docs/dynamic-links), [BrasilAPI](https://brasilapi.com.br/docs#tag/ISBN), [Tesseract.js](https://github.com/naptha/tesseract.js). Os resultados e o reconhecimento dependem da conectividade, das cotas públicas e da qualidade da foto; nenhuma precisão universal é presumida.


## v0.6.1 — correção do salvamento da ficha

- A validação da ficha verifica somente campos persistidos; consultas e URLs auxiliares não bloqueiam o salvamento.
- Medidas decimais têm precisão livre e erros de validação aparecem junto aos controles da ficha.
- Erros de gravação mantêm o rascunho aberto, restauram o catálogo em memória e permitem nova tentativa.
- A edição continua local até o comando **Enviar à nuvem**.


## v0.6.2 — enquadramento das capas digitais

- Detecta margens claras ou transparentes uniformes quando o navegador permite ler os pixels da imagem. Preserva a proporção da arte, sem substituir a imagem de origem.
- Caso a imagem esteja protegida por CORS ou o recorte automático seja inconclusivo, abra a ficha e acesse **Ajustar enquadramento da capa**. Use **Remover laterais**, ajuste as quatro margens ou retorne à imagem original. Salve a ficha e envie à nuvem para conservar a edição manual.
- O enquadramento é vinculado à imagem selecionada, não se aplica automaticamente a uma imagem diferente. As fotos de referência e os dados da edição permanecem intactos.


## v0.6.3 — sincronização automática

- Após salvar uma ficha, selecionar e salvar capa, importar ou alterar a lixeira, a alteração local persistida entra na fila de envio automático. Ao receber um manifesto remoto mais recente, clientes sem alterações locais recebem o catálogo verificado automaticamente.
- A fila aguarda operações e a ficha aberta; offline conserva os dados locais, retenta com intervalo crescente quando conectado, e pausa diante de limites ou erros permanentes. A revisão esperada continua obrigatória; divergência preserva as duas versões. Os botões de envio/restauração manuais continuam disponíveis.
- Nenhuma regra do Firebase precisa mudar. Como o modelo vigente mantém snapshots completos e históricos imutáveis, a sincronização agrupa alterações e limita frequência; monitore a cota Firestore. O navegador precisa permanecer aberto e conectado, e a suspensão de aplicativos móveis pode adiar a operação.


## v0.6.4 — privacidade da pesquisa e melhora do enquadramento

- Campos de pesquisa de capas são controles auxiliares, não credenciais. Desabilita preenchimento de senha, ignora e-mails inclusive em OCR e protege termos enviados a provedores. A auditoria em cada abertura/restauração/importação remove apenas pesquisas auxiliares contaminadas, sem alterar títulos, autores ou capas confirmadas.
- Detecta também margens cinzas com sombras, fundos de miniaturas e ligeiras assimetrias. Se a fonte bloquear acesso aos pixels, uma capa digital quase quadrada pode receber enquadramento estimado de livro em retrato, preservando a fonte. A escolha **Imagem original** desativa esse ajuste por exemplar. Dimensões conhecidas de exemplares quadrados são respeitadas.

## v0.7.0 — arquivo histórico, inventário e memórias

- Abra a planilha original **Controle de Livros .xlsx** de 2010 em **Conciliar planilha de 2010**. O parser local identifica os 13 campos originais, não lê macros nem envia o arquivo a serviços externos. A análise sugere vínculos por ISBN validado, título e autoria; casos ambíguos exigem escolha. Só campos vazios são preenchidos; divergências ficam na ficha, sem substituir capas, quantidades ou empréstimos. O número original e os valores bibliográficos (inclusive ISBNs atípicos) ficam em `provenance.historical2010`. O arquivo histórico completo é salvo em `meta.historical2010`, sem os antigos nomes de destinatários. Registros não vinculados não viram livros no acervo. Baixe o relatório JSON antes de salvar, se desejado.
- A ficha possui os códigos CDD/CDU independentes da situação de conferência. O ano original é separado do ano da edição; assuntos catalográficos, gêneros e coleções são independentes. Clicar em assunto da ficha exibe o catálogo filtrado por esse assunto.
- **Digitalizar próximo** abre uma ficha pendente; fotografe a capa física, ficha catalográfica e contracapa, e use **Ler ficha (OCR)** para texto local. Só campos explícitos são sugeridos, e apenas os selecionados pelo usuário preenchem campos vazios. Revise o texto na foto. Indique CDD/CDU impressos ou ausentes e marque a conferência manualmente. **Salvar e próximo** avança na fila. A capa digital aprovada permanece separada.
- A seção **Memórias do exemplar** registra dedicatórias (várias páginas), autógrafos, quem presenteou e lembranças. Fotografias ficam na ficha privada sob `media.inventoryPhotos`, junto do snapshot existente; não são pesquisadas na internet. As fotos podem ser ampliadas e baixadas como cópias JPEG otimizadas; guarde os originais de alta resolução separadamente. O armazenamento atual tem limite de 96 MiB por snapshot; a interface reserva margem e avisa antes de anexar mais fotos. Não é adequado para centenas de originais em resolução integral. Para um acervo grande, é recomendável migrar anexos para armazenamento privado dedicado após homologação.
- Nenhuma migração é automática: faça backup JSON antes de conciliar, verifique alguns exemplares, depois processe o restante. Firebase e suas regras não foram alterados.


## v0.8.0 — integração BIE e gestão de leitura

- A aba **BIE** usa o acervo já autenticado para auditoria local, leitura por vínculo de obra confirmado, pesquisa, propostas explícitas de preenchimento, importação de classificação e pareceres de raridade, e registro manual de lacunas documentadas. Não envia o acervo inteiro às fontes externas.
- Leitura tem estados Lido, Não lido e Não informado. Fichas sem vínculo são mantidas separadas; não existe fusão por título ou ISBN. O vínculo e a situação são sincronizados com o snapshot privado.
- A Camera Raritatum usa somente edições classificadas como Raro, Muito raro ou Excepcional por parecer humano válido, associado à identidade da ficha. Se os dados de identidade mudarem, o indicador volta a não avaliado até nova conferência.
- Propostas bibliográficas preenchem exclusivamente campos vazios selecionados pelo usuário; valores existentes ficam para revisão manual. Histórico privado permite reversão se os valores não mudaram posteriormente. Os mecanismos continuam consultivos e não aprovam fichas/capas automaticamente.
- O reconhecimento OCR conserva a anotação original de ISBN; quando I, O ou L são ambíguos, propõe somente a forma numérica cujo dígito verificador é válido, e exige seleção humana antes de salvar.
- Os laboratórios públicos contêm apenas código e exemplos artificiais. Nunca publique arquivos pessoais. Gold independente, calibração com fontes reais, 20 fotos inéditas, confirmação física e verificação de login/sincronização reais dependem de evidência e permanecem pendentes quando não realizadas. Sem alteração das regras Firebase ou contratação de serviços.
