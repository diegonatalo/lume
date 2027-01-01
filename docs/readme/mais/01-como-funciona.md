### Como funciona

| Etapa | O que acontece |
|---|---|
| **Abrir a pasta** | O app lista as fotos do nível de cima, calcula o SHA-256 de cada uma, procura a marca do Lume nos metadados e calcula um dHash de 64 bits. Duplicatas exatas são agrupadas pelo SHA-256; fotos parecidas, pela distância de Hamming entre os dHash (até 10 bits). Fotos que estão só na nuvem (OneDrive e parecidos) ficam fora da lista, com aviso, para nada ser baixado; quando a pessoa as baixa, elas entram. A pasta continua observada enquanto está aberta. |
| **Preset** | Um JSON versionado com as operações de cor, a vinheta e, se veio de um `.cube`, a LUT importada. Tudo vira uma LUT 3D de 33³; com um `.cube` de outro tamanho, a LUT usa um múltiplo da grade dele, com pelo menos 33 pontos por lado, para não perder precisão; a vinheta é aplicada depois, pela posição do pixel. |
| **Prévia** | O editor compila a LUT na própria interface a cada mudança (com um `.cube` grande, uma versão mais leve enquanto o controle se move) e a envia como textura 3D; o shader repete a interpolação, a vinheta e o arredondamento das fotos gravadas. |
| **Planejar** | O manifesto `.lume.json` da pasta de saída diz, por foto, o hash da original, o preset, a versão e o hash dos parâmetros. Com ele o app decide o que pular, o que refazer e que nome dar a cada saída. Uma edição feita de outra original só é substituída se a pessoa escolher; a outra opção grava `foto-2.jpg` e deixa a antiga como está. |
| **Editar** | Uma thread por núcleo (menos um), ou menos se as fotos forem grandes demais para a memória livre, lê a foto com a libvips (orientação EXIF, conversão para sRGB), aplica a LUT e a vinheta e grava JPEG 97 com croma 4:4:4 num `.tmp`. |
| **Gravar** | O app renomeia o `.tmp` e atualiza o manifesto a cada foto. Duplicatas incluídas são copiadas da primeira. Fechar a janela no meio de uma aplicação, ou com um preset não salvo, pede confirmação. |
| **Segurança** | A interface não toca em arquivos: só chama os comandos declarados, com entrada validada no Rust; caminhos só valem em pastas que a pessoa escolheu; imagens chegam por `http://lume.localhost/<tipo>/<hash>`. |
| **Instalar** | O instalador NSIS é por usuário, remove a versão antiga em Electron e grava em `HKCU\Software\Classes` o verbo **Abrir no Lume** para pastas. Uma segunda execução entrega a pasta à janela já aberta (uma instância por perfil). |
