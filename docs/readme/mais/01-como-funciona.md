### Como funciona

| Etapa | O que acontece |
|---|---|
| **Abrir a pasta** | O processo principal lista as fotos do nível de cima, calcula o SHA-256 de cada uma, procura a marca do Lume nos metadados e calcula um dHash de 64 bits. Duplicatas exatas são agrupadas pelo SHA-256; fotos parecidas, pela distância de Hamming entre os dHash (até 10 bits). A pasta continua observada enquanto está aberta. |
| **Preset** | Um JSON versionado com as operações de cor, a vinheta e, se veio de um `.cube`, a LUT importada. Tudo vira uma LUT 3D de 33³ (ou maior, se o `.cube` for maior); a vinheta é aplicada depois, pela posição do pixel. |
| **Prévia** | O editor compila a LUT na interface a cada mudança e a envia como textura 3D; o shader repete a interpolação, a vinheta e o arredondamento da CPU. |
| **Planejar** | O manifesto `.lume.json` da pasta de saída diz, por foto, o hash da original, o preset, a versão e o hash dos parâmetros. Com ele o app decide o que pular, o que refazer e que nome dar a cada saída. |
| **Editar** | Um worker por núcleo (menos um) decodifica com o sharp (orientação EXIF, conversão para sRGB), aplica a LUT e a vinheta e grava JPEG 97 com croma 4:4:4 num `.tmp`. |
| **Gravar** | O processo principal renomeia o `.tmp` e atualiza o manifesto a cada foto. Duplicatas incluídas são copiadas da primeira. |
| **Segurança** | Renderer em sandbox e sem Node; o IPC só aceita os canais do contrato, com entrada validada; caminhos só valem em pastas que a pessoa escolheu; imagens chegam por `lume://<tipo>/<hash>`. |
| **Instalar** | O instalador NSIS é por usuário e grava em `HKCU\Software\Classes` o verbo **Abrir no Lume** para pastas. Uma segunda execução entrega a pasta à janela já aberta (uma instância por perfil). |
