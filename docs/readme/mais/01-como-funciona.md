### Como funciona

| Etapa | O que acontece |
|---|---|
| **Abrir a pasta** | O processo principal lista as fotos do nível de cima, calcula o SHA-256 de cada uma e procura a marca do Lume nos metadados. Duplicatas exatas são agrupadas pelo hash. |
| **Preset** | Um JSON versionado com as operações de cor e a vinheta. As operações viram uma LUT 3D de 33³; a vinheta é aplicada depois, pela posição do pixel. |
| **Planejar** | O manifesto `.lume.json` da pasta de saída diz, por foto, o hash da original, o preset, a versão e o hash dos parâmetros. Com ele o app decide o que pular, o que refazer e que nome dar a cada saída. |
| **Editar** | Um worker por núcleo (menos um) decodifica com o sharp (orientação EXIF, conversão para sRGB), aplica a LUT e a vinheta e grava JPEG 97 com croma 4:4:4 num `.tmp`. |
| **Gravar** | O processo principal renomeia o `.tmp` e atualiza o manifesto a cada foto. Duplicatas incluídas são copiadas da primeira. |
| **Segurança** | Renderer em sandbox e sem Node; o IPC só aceita os canais do contrato, com entrada validada; caminhos só valem em pastas que a pessoa escolheu; imagens chegam por `lume://<tipo>/<hash>`. |
