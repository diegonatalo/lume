<!-- Arquivo gerado pelo readme-kit. Não edite aqui: altere docs/readme/ e rode "readme-kit build". -->
<div align="center">

<img src="docs/assets/banner.svg" alt="Lume: Presets de foto aplicados a uma pasta inteira, no seu computador. Stack: Electron, React 19, TypeScript 5, Tailwind CSS 4" width="100%" />

<a href="https://github.com/diegonatalo/lume/releases"><img src="docs/assets/btn-demo.svg" alt="Baixar o app ↗" height="46" /></a>

[![CI](https://github.com/diegonatalo/lume/actions/workflows/ci.yml/badge.svg)](https://github.com/diegonatalo/lume/actions/workflows/ci.yml)
![React](https://img.shields.io/badge/React_19-20232a?style=flat-square&logo=react&logoColor=61dafb)
![TypeScript](https://img.shields.io/badge/TypeScript_5-3178c6?style=flat-square&logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS_4-06b6d4?style=flat-square&logo=tailwindcss&logoColor=white)
![Desktop](https://img.shields.io/badge/app-desktop-f2c46d?style=flat-square)
![Offline](https://img.shields.io/badge/fotos-n%C3%A3o_saem_do_computador-2c2c35?style=flat-square)
![Licença](https://img.shields.io/badge/licen%C3%A7a-MIT-16a34a?style=flat-square)

<a href="#como-funciona">Como funciona</a> · <a href="#rodando-localmente">Rodando localmente</a> · <a href="#próximos-passos">Próximos passos</a>

</div>

## Sobre

Escolha uma pasta, veja as fotos numa galeria, escolha um preset e clique em aplicar: o Lume cria uma subpasta com o nome do preset e grava ali todas as fotos editadas. Tudo roda no seu computador, sem conta e sem enviar nada para a internet.

Nasceu para substituir um fluxo manual: as fotos do feed eram editadas por um script em Python. O Lume transforma esse script num produto, com prévia, fila em paralelo e detecção do que já foi editado.

**Stack:** Electron · React 19 · TypeScript 5 · Tailwind CSS 4 · electron-vite · sharp (libvips) · Zod · Vitest · Playwright

## Destaques

- **Fiel ao script aprovado.** O preset dark-aesthetic reproduz o script em Python que o originou: o teste compara com referências geradas por ele e exige diferença média abaixo de 1/255 por canal.
- **Preset como LUT 3D.** Os parâmetros viram uma LUT 33³ com interpolação tetraédrica; a vinheta, que depende da posição do pixel, vem depois. A prévia do editor usa a mesma LUT como textura 3D em WebGL2 e fica a menos de um nível da foto gravada.
- **Nada é refeito à toa.** Um manifesto com o SHA-256 de cada original e a versão do preset faz a segunda aplicação pular o que já está pronto e refazer só o que mudou.
- **Seguro por padrão.** Renderer em sandbox, sem Node, com IPC tipado e validado com zod; as imagens chegam por um protocolo próprio, endereçadas pelo hash, nunca por file://.
- **Testado de verdade.** Vitest na lógica e Playwright abrindo o app compilado numa pasta de fixtures, com o axe (WCAG 2.1 A e AA) em cada tela, no Windows e no Linux.

## Funcionalidades

- **Pasta aberta e observada.** Pelo diálogo, pelas recentes ou por “Abrir no Lume” no Explorer. Fotos que entram ou saem da pasta aparecem na hora.
- **Galeria.** Virtualizada, com miniaturas em cache pelo hash do conteúdo e antes e depois lado a lado, para pastas com centenas de fotos.
- **Duplicatas e parecidas.** Cópias idênticas são editadas uma vez só; fotos quase iguais (dHash) ganham o selo “Parecida”, sem sair da seleção.
- **Editor com prévia ao vivo.** Quinze controles de cor, luz, sombras, desbotado e vinheta, com a prévia em WebGL2 (ou na CPU) a cada mudança.
- **Presets próprios e .cube.** Quatro presets prontos; salve variações (alterar um sobe a versão dele) ou importe uma LUT 3D .cube do Resolve ou da Adobe.
- **Aplicar em paralelo.** Só nas fotos marcadas, com um worker por núcleo (menos um), progresso, cancelamento e um resumo no fim.
- **Originais intocadas.** A saída vai para <pasta>/<preset>/ em JPEG 97 sem subamostragem de croma, sem metadados (nem GPS), só com a marca do Lume.
- **Sem sobrescrever em silêncio.** Se o preset mudou de versão, o app pergunta se refaz tudo ou usa uma pasta nova; fotos já editadas pelo Lume ficam de fora.
- **Gravação atômica.** Cada foto é gravada num .tmp e renomeada no fim; fechar o app no meio não deixa arquivo pela metade.

## Como funciona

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

## Rodando localmente

Requer [Node.js](https://nodejs.org) 24 e [pnpm](https://pnpm.io).

```bash
git clone https://github.com/diegonatalo/lume.git
cd lume
pnpm install    # também baixa o binário do Electron
pnpm dev        # abre o app com recarga automática
```

| Comando | O que faz |
|---|---|
| `pnpm dev` | Abre o app em modo de desenvolvimento |
| `pnpm build` | Confere os tipos e compila o app em `out/` |
| `pnpm start` | Abre o app compilado |
| `pnpm lint` | Roda o ESLint (falha com qualquer aviso) |
| `pnpm format` | Formata o código com o Prettier |
| `pnpm typecheck` | Confere os tipos do processo principal e da interface |
| `pnpm typecheck:node` | Confere os tipos do processo principal, do preload e dos testes |
| `pnpm typecheck:web` | Confere os tipos da interface |
| `pnpm test` | Roda os testes (Vitest) |
| `pnpm test:watch` | Roda os testes a cada mudança |
| `pnpm test:e2e` | Compila e roda os testes de ponta a ponta (Playwright) |
| `pnpm postinstall` | Baixa o binário do Electron (roda sozinho no `pnpm install`) |
| `pnpm build:unpack` | Gera o app empacotado numa pasta, sem instalador |
| `pnpm build:win` | Gera o instalador do Windows em `dist/` |
| `pnpm build:linux` | Gera o AppImage e o `.deb` em `dist/` |
| `pnpm icons` | Gera os ícones a partir de `build/icon.svg` |

### Instalar

O instalador do Windows (`lume-<versão>-setup.exe`) instala só para o seu usuário, sem pedir permissão de administrador, e põe **Abrir no Lume** no menu de contexto das pastas do Explorer (no Windows 11, em "Mostrar mais opções"). Também dá para abrir uma pasta pela linha de comando: `lume <pasta>`. O app ainda não é assinado, então o Windows SmartScreen pode avisar na primeira execução.

No Linux, o AppImage roda direto e o `.deb` registra o Lume para abrir pastas ("Abrir com").

### Testes

```bash
pnpm test
```

Usa [Vitest](https://vitest.dev). Os testes cobrem:

- **Fidelidade:** o `dark-aesthetic` contra referências geradas uma vez pelo script aprovado (`dark.py`) a partir de fotos sintéticas (gradiente de cores, ruído, PNG com transparência, tons de cinza, WebP e um JPEG com orientação EXIF). A diferença média por canal precisa ficar abaixo de 1/255.
- **LUT e vinheta:** ordem dos nós, interpolação tetraédrica (exata em transformações lineares, nos seis tetraedros), precisão da LUT 33³ contra a fórmula e a vinheta nos cantos e em imagens largas.
- **Planejamento:** pular o que já está pronto, refazer a original alterada, colisões de nome (`foto.png` e `foto.jpg`), duplicatas copiadas, mudança de versão do preset e nomes que o Lume não criou.
- **Presets e editor:** cada preset do app abre no editor e salva de volta igual; presets do usuário com versões; leitura e escrita de `.cube`.
- **Fotos parecidas:** dHash, distância de Hamming e grupos encadeados.
- **Processo principal:** varredura da pasta, manifesto, gravação atômica, cancelamento, sobras de `.tmp`, fotos corrompidas, pastas recentes, acesso só a pastas escolhidas, observação da pasta, argumentos de linha de comando, URLs do protocolo `lume://` e a validação do IPC.
- **Instalador:** as chaves do menu de contexto em `build/installer.nsh` e o ícone `.ico`.

Para reexecutar ao salvar: `pnpm test:watch`.

Os testes de ponta a ponta (Playwright, em `e2e/`) abrem o app compilado com um perfil descartável numa pasta de fixtures (com uma duplicata, uma colisão de nome e uma foto já editada): aplicam o preset, aplicam de novo e conferem que nada foi refeito, abrem o antes e depois, pedem outro nome quando a pasta já existe, lembram a pasta recente, editam e salvam presets (com a prévia em WebGL2 comparada à foto gravada), importam um `.cube`, acompanham fotos que entram e saem da pasta, abrem a pasta recebida na linha de comando (inclusive o comando exato do menu de contexto) e passam o [axe](https://github.com/dequelabs/axe-core) (WCAG 2.1, níveis A e AA) em cada tela.

```bash
pnpm exec playwright install   # só na primeira vez
pnpm test:e2e
```

Com `LUME_PACKAGED_EXE` apontando para o executável empacotado (`dist/win-unpacked/lume.exe`), a mesma suíte roda contra o app empacotado; o CI faz isso no Windows depois de gerar o instalador.

## Estrutura

<details>
<summary>Ver a árvore de pastas</summary>

```text
src/
  shared/       código puro dos dois lados
    presets/    presets em JSON, schema e operações de cor
    lut.ts      LUT 3D e interpolação tetraédrica
    cube.ts     leitura e escrita de LUTs .cube
    similar.ts  dHash e grupos de fotos parecidas
    plan.ts     o que cada aplicação faz (pular, refazer, copiar, renomear)
    ipc.ts      contrato do IPC, validado com zod
  main/         processo principal
    jobs.ts     fila de trabalhos, manifesto e gravação atômica
    worker.ts   edição em worker_threads (sharp)
    protocol.ts miniaturas e prévias por lume://
    preset-store.ts presets do usuário e LUTs importadas
    watcher.ts  observa a pasta aberta
    launch.ts   pasta recebida na linha de comando
    fixtures/   fotos sintéticas e as referências do dark.py
  preload/      ponte mínima window.lume
  renderer/     interface em React e Tailwind (editor e prévia em WebGL2)
e2e/            testes de ponta a ponta (Playwright com Electron)
scripts/        fotos sintéticas, ícones e leitura do menu de contexto
build/          ícone (SVG), instalador NSIS e menu de contexto
docs/readme/    textos deste README (gerado pelo readme-kit)
```

</details>

## Próximos passos

- [ ] Assinar o instalador do Windows, para o SmartScreen não avisar.
- [ ] Publicar os instaladores nas Releases a cada versão (hoje ficam como artefato do CI).
- [ ] "Abrir no Lume" no menu de contexto novo do Windows 11, sem passar por "Mostrar mais opções".
- [ ] Prévia do editor em tela cheia, com zoom em 100%.

## Créditos e licença

- Distribuído sob a licença **MIT**. Veja o arquivo [LICENSE](LICENSE).

<br />

<div align="center">
<sub>Feito com 💛 para editar o feed sem abrir um editor de fotos.<br />
© 2026 Diego Natalo · <a href="https://diegonatalo.dev">Portfólio</a> · <a href="https://www.linkedin.com/in/diegonatalo/">LinkedIn</a> · <a href="https://github.com/diegonatalo">GitHub</a></sub>
</div>
