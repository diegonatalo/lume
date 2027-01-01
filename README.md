<!-- Arquivo gerado pelo readme-kit. Não edite aqui: altere docs/readme/ e rode "readme-kit build". -->
<div align="center">

<img src="docs/assets/banner.svg" alt="Lume: Presets de foto aplicados a uma pasta inteira, no seu computador. Stack: Tauri 2, Rust, React 19, TypeScript 6" width="100%" />

<a href="https://github.com/diegonatalo/lume/releases"><img src="docs/assets/btn-demo.svg" alt="Baixar o app ↗" height="46" /></a>

[![CI](https://github.com/diegonatalo/lume/actions/workflows/ci.yml/badge.svg)](https://github.com/diegonatalo/lume/actions/workflows/ci.yml)
![React](https://img.shields.io/badge/React_19-20232a?style=flat-square&logo=react&logoColor=61dafb)
![TypeScript](https://img.shields.io/badge/TypeScript_6-3178c6?style=flat-square&logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS_4-06b6d4?style=flat-square&logo=tailwindcss&logoColor=white)
![Vite](https://img.shields.io/badge/Vite_8-646cff?style=flat-square&logo=vite&logoColor=white)
![Windows](https://img.shields.io/badge/app-Windows_10_e_11-f2c46d?style=flat-square)
![Offline](https://img.shields.io/badge/fotos-n%C3%A3o_saem_do_computador-2c2c35?style=flat-square)
![Licença](https://img.shields.io/badge/licen%C3%A7a-MIT-16a34a?style=flat-square)

<a href="#como-funciona">Como funciona</a> · <a href="#rodando-localmente">Rodando localmente</a> · <a href="#próximos-passos">Próximos passos</a>

</div>

## Sobre

Escolha uma pasta, veja as fotos numa galeria, escolha um preset e clique em aplicar: o Lume cria uma subpasta com o nome do preset e grava ali todas as fotos editadas. Tudo roda no seu computador, sem conta e sem enviar nada para a internet.

Nasceu para substituir um fluxo manual: as fotos do feed eram editadas por um script em Python. O Lume transforma esse script num produto, com prévia, fila em paralelo e detecção do que já foi editado.

**Stack:** Tauri 2 · Rust · React 19 · TypeScript 6 · Tailwind CSS 4 · Vite 8 · libvips · Vitest · Playwright

## Destaques

- **Fiel ao script aprovado.** O preset dark-aesthetic reproduz o script em Python que o originou: o teste compara com referências geradas por ele e exige diferença média abaixo de 1/255 por canal.
- **Preset como LUT 3D.** Os parâmetros viram uma LUT 33³ com interpolação tetraédrica; a vinheta, que depende da posição do pixel, vem depois. A prévia do editor usa a mesma LUT como textura 3D em WebGL2 e fica a menos de um nível da foto gravada.
- **Nada é refeito à toa.** Um manifesto com o SHA-256 de cada original e a versão do preset faz a segunda aplicação pular o que já está pronto e refazer só o que mudou.
- **Seguro por padrão.** Interface no WebView2 com CSP estrita, sem acesso a arquivos: só chama comandos declarados, que o Rust valida; as imagens chegam por um protocolo próprio, endereçadas pelo hash, nunca pelo caminho.
- **Testado de verdade.** Testes em Rust e Vitest na lógica e Playwright abrindo o app compilado numa pasta de fixtures, com o axe (WCAG 2.1 A e AA) em cada tela; o CI ainda instala e desinstala o app.

## Funcionalidades

- **Pasta aberta e observada.** Pelo diálogo, pelas recentes ou por “Abrir no Lume” no Explorer. Fotos que entram ou saem da pasta aparecem na hora.
- **Galeria.** Virtualizada, para centenas de fotos, com antes e depois. As prévias ficam em cache até 500 MB e podem ser limpas na tela inicial.
- **Duplicatas e parecidas.** Cópias idênticas são editadas uma vez só; fotos quase iguais (dHash) ganham o selo “Parecida”, sem sair da seleção.
- **Editor com prévia ao vivo.** Quinze controles de cor, luz, sombras, desbotado e vinheta, com a prévia em WebGL2 (ou na CPU) a cada mudança.
- **Presets próprios e .cube.** Quatro presets prontos; salve variações (alterar um sobe a versão dele) ou importe uma LUT 3D .cube do Resolve ou da Adobe.
- **Aplicar em paralelo.** Só nas fotos marcadas, com uma thread por núcleo (menos um), progresso, cancelamento e um resumo no fim.
- **Originais intocadas.** A saída vai para <pasta>/<preset>/ em JPEG 97 com croma 4:4:4, sem data, câmera, localização nem autoria, só com a marca do Lume.
- **Sem sobrescrever em silêncio.** Se o preset ou a original mudou, o app pergunta antes de trocar a edição ou grava à parte; fotos já editadas pelo Lume ficam de fora.
- **Gravação atômica.** Cada foto é gravada num .tmp e renomeada no fim; fechar o app no meio não deixa arquivo pela metade.

## Como funciona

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

## Rodando localmente

Só no Windows. Requer [Node.js](https://nodejs.org) 24, [pnpm](https://pnpm.io), [Rust](https://rustup.rs) e as ferramentas de C++ do [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/).

```bash
git clone https://github.com/diegonatalo/lume.git
cd lume
pnpm install
pnpm dev        # abre o app com recarga automática
```

| Comando | O que faz |
|---|---|
| `pnpm dev` | Abre o app em modo de desenvolvimento |
| `pnpm dev:web` | Só o servidor da interface (o `pnpm dev` já o inicia) |
| `pnpm build` | Confere os tipos e compila o app em `src-tauri/target/release/` |
| `pnpm build:web` | Compila só a interface em `out/` |
| `pnpm build:win` | Compila o app e gera o instalador em `src-tauri/target/release/bundle/nsis/` |
| `pnpm start` | Abre o app compilado |
| `pnpm lint` | Roda o ESLint (falha com qualquer aviso) |
| `pnpm lint:rust` | Confere a formatação e roda o Clippy (falha com qualquer aviso) |
| `pnpm format` | Formata o código com o Prettier e o rustfmt |
| `pnpm typecheck` | Confere os tipos da interface e dos testes |
| `pnpm typecheck:node` | Confere os tipos das configurações, dos scripts e do E2E |
| `pnpm typecheck:web` | Confere os tipos da interface |
| `pnpm test` | Roda os testes da interface (Vitest) |
| `pnpm test:watch` | Roda os testes da interface a cada mudança |
| `pnpm test:rust` | Roda os testes do Rust |
| `pnpm test:e2e` | Compila e roda os testes de ponta a ponta (Playwright) |
| `pnpm notices` | Refaz o arquivo de licenças das bibliotecas (o `pnpm build:win` já faz isso) |
| `pnpm icons` | Gera os ícones a partir de `src-tauri/icons/icon.svg` |

### Instalar

O instalador (`Lume_<versão>_x64-setup.exe`) instala só para o seu usuário, sem pedir permissão de administrador, e põe **Abrir no Lume** no menu de contexto das pastas do Explorer (no Windows 11, em "Mostrar mais opções"). Também dá para abrir uma pasta pela linha de comando: `lume <pasta>`. O app ainda não é assinado, então o Windows SmartScreen pode avisar na primeira execução.

Quem tem a versão 0.1.0, feita em Electron, só precisa rodar o instalador novo: ele remove a antiga e mantém as pastas recentes e os presets.

### Testes

```bash
pnpm test        # interface
pnpm test:rust   # app
```

A interface usa [Vitest](https://vitest.dev); o app, os testes do próprio Rust. Eles cobrem:

- **Fidelidade:** o `dark-aesthetic` contra referências geradas uma vez pelo script aprovado (`dark.py`) a partir de fotos sintéticas (gradiente de cores, ruído, PNG com transparência, tons de cinza, WebP e um JPEG com orientação EXIF). A diferença média por canal precisa ficar abaixo de 1/255.
- **LUT e vinheta:** ordem dos nós, interpolação tetraédrica (exata em transformações lineares, nos seis tetraedros), precisão da LUT 33³ contra a fórmula e a vinheta nos cantos e em imagens largas.
- **Planejamento:** pular o que já está pronto, perguntar antes de trocar a edição de uma original alterada, colisões de nome (`foto.png` e `foto.jpg`), duplicatas copiadas, mudança de versão do preset e nomes que o Lume não criou.
- **Presets e editor:** cada preset do app abre no editor e salva de volta igual; presets do usuário com versões; leitura e escrita de `.cube`.
- **Fotos parecidas:** dHash, distância de Hamming e grupos encadeados.
- **Mesma cor dos dois lados:** a prévia (TypeScript) e as fotos gravadas (Rust) são comparadas com os mesmos resultados de referência.
- **App:** varredura da pasta (com progresso, cancelamento e fotos só na nuvem), manifesto, gravação atômica, cancelamento, sobras de `.tmp`, fotos corrompidas, pastas recentes, acesso só a pastas escolhidas, observação da pasta, argumentos de linha de comando, endereços das imagens, limite e limpeza das prévias, a confirmação ao fechar a janela e a validação dos comandos.
- **Instalador:** as chaves do menu de contexto em `src-tauri/installer.nsh` e o ícone `.ico`.

Para reexecutar ao salvar: `pnpm test:watch`.

Os testes de ponta a ponta (Playwright, em `e2e/`) controlam a janela do app compilado, com um perfil descartável numa pasta de fixtures (com uma duplicata, uma colisão de nome e uma foto já editada): aplicam o preset, aplicam de novo e conferem que nada foi refeito, abrem o antes e depois, pedem outro nome quando a pasta já existe, lembram a pasta recente, editam e salvam presets (com a prévia em WebGL2 comparada à foto gravada), importam um `.cube`, acompanham fotos que entram e saem da pasta, fecham a janela, abrem a pasta recebida na linha de comando (inclusive o comando exato do menu de contexto) e passam o [axe](https://github.com/dequelabs/axe-core) (WCAG 2.1, níveis A e AA) em cada tela.

```bash
pnpm test:e2e
```

Com `LUME_EXE` apontando para outro executável, a mesma suíte roda contra ele. O CI faz isso com o app instalado: `scripts/check-installer.ps1` instala, confere atalhos, menu e registro, roda a suíte e desinstala.

## Estrutura

<details>
<summary>Ver a árvore de pastas</summary>

```text
src/
  shared/       código puro da interface
    presets/    presets em JSON (o Rust lê os mesmos) e operações de cor
    lut.ts      LUT 3D e interpolação tetraédrica, para a prévia ao vivo
    similar.ts  grupos de fotos parecidas
    ipc.ts      contrato entre a interface e o Rust
  renderer/     interface em React e Tailwind (editor e prévia em WebGL2)
src-tauri/
  src/
    commands.rs comandos que a interface pode chamar
    app.rs      pastas abertas, trabalhos e eventos
    folders.rs  acesso só às pastas escolhidas
    jobs.rs     aplicação em paralelo, manifesto e gravação atômica
    plan.rs     o que cada aplicação faz (pular, refazer, copiar, renomear)
    color.rs    LUT e vinheta das fotos gravadas
    vips.rs     leitura e gravação de imagens (libvips)
  capabilities/ o que a janela tem permissão de chamar
  fixtures/     fotos sintéticas e as referências do dark.py
  licenses/     licenças das bibliotecas que vão no instalador
  installer.nsh menu de contexto e troca da versão em Electron
e2e/            testes de ponta a ponta (Playwright no WebView2)
scripts/        fotos sintéticas, ícones, licenças e verificação do instalador
docs/readme/    textos deste README (gerado pelo readme-kit)
```

</details>

## Próximos passos

- [ ] Assinar o instalador do Windows, para o SmartScreen não avisar.
- [ ] Publicar os instaladores nas Releases automaticamente a cada versão (hoje é à mão).
- [ ] "Abrir no Lume" no menu de contexto novo do Windows 11, sem passar por "Mostrar mais opções".
- [ ] Prévia do editor em tela cheia, com zoom em 100%.

## Créditos e licença

- Imagens pela [libvips](https://www.libvips.org), sob a LGPL 3.0 ou posterior. Ela e as outras bibliotecas do app têm licença própria, reunida em [THIRD-PARTY.txt](src-tauri/licenses/THIRD-PARTY.txt), que vai junto no instalador.
- Distribuído sob a licença **MIT**. Veja o arquivo [LICENSE](LICENSE).

<br />

<div align="center">
<sub>Feito com 💛 para editar o feed sem abrir um editor de fotos.<br />
© 2026 Diego Natalo · <a href="https://diegonatalo.dev">Portfólio</a> · <a href="https://www.linkedin.com/in/diegonatalo/">LinkedIn</a> · <a href="https://github.com/diegonatalo">GitHub</a></sub>
</div>
