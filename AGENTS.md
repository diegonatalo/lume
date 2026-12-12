# Lume: regras do projeto

App desktop (Electron) que aplica presets de foto a uma pasta inteira, localmente. As originais nunca são alteradas: a saída vai para uma subpasta com o nome do preset.

## Idioma

- Código, nomes, comentários e commits em inglês. Textos da interface e documentação em português.

## Stack

- electron-vite com React, TypeScript e Tailwind 4 no renderer; `sharp` (libvips) para ler e gravar imagens; `zod` para validar o IPC; Vitest e Playwright.
- Gerenciador de pacotes: pnpm, com `nodeLinker: hoisted` (`pnpm-workspace.yaml`), porque o electron-builder precisa de um `node_modules` plano. O binário do Electron é baixado no `postinstall` (`install-electron`).
- Dependência nova: `pnpm add <pacote>`; não escreva versões à mão no `package.json`. Prefira bibliotecas open source sem serviço externo: o app funciona offline e nada sai do computador.
- O standard-kit não se aplica (ele valida projetos Next).

## Pastas

- `src/shared/`: código puro usado pelos dois lados (contrato do IPC, presets, LUT, regras de planejamento). Sem Node nem DOM, exceto tipos.
- `src/main/`: processo principal (janela, segurança, IPC, sistema de arquivos, fila de trabalhos, workers).
- `src/preload/`: só a ponte `window.lume`. Nada de lógica aqui.
- `src/renderer/src/`: interface React. `components/` UI, `hooks/` estado e efeitos, `lib/` lógica pura da interface.
- `e2e/`: Playwright com `_electron`. `scripts/`: geração de fixtures.

## Segurança (não negociável)

- `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, sem `webview`. A configuração mora em `src/main/security.ts` e tem teste.
- O renderer só fala com o processo principal por `window.lume.invoke(canal, entrada)` e `window.lume.on(evento, ...)`. Todo canal novo entra em `src/shared/ipc.ts` com um schema do zod (`safeParse`, nunca `parse`) e na lista do `src/preload/allowlist.ts` (o teste confere as duas). A resposta é sempre `{ ok, data }` ou `{ ok: false, error: { code, message } }`; erro esperado é `AppError` com código.
- O IPC só aceita chamadas da página do próprio app (`isTrustedUrl`). Caminhos vindos do renderer só valem dentro de pastas que a pessoa escolheu no diálogo (ou que estão nas recentes).
- Imagens chegam ao renderer pelo protocolo `lume://`, nunca por `file://`. O CSP do `index.html` não abre exceções além de `lume:` e `data:` em `img-src`.
- Navegação e janelas novas são bloqueadas; links `https://` abrem no navegador do sistema.

## Imagens e presets

- Preset é dado: um JSON versionado em `src/shared/presets/` com os parâmetros, compilado numa LUT 3D (33³, interpolação tetraédrica). Efeitos que dependem da posição do pixel (vinheta) são aplicados depois da LUT.
- Mudou o resultado de um preset (parâmetro ou fórmula): suba a `version` dele. O manifesto usa a versão e o hash dos parâmetros para saber o que refazer.
- O `dark-aesthetic` reproduz o `dark.py` aprovado (skill `feed-dark`). O teste de fidelidade (`src/main/render.fidelity.test.ts`) exige diferença média por canal abaixo de 1/255 contra as referências em `src/main/fixtures/`. Nunca ajuste o teste para passar: corrija o preset.
- O editor representa um preset em controles na ordem padrão das operações (`src/shared/presets/adjustments.ts`); todo preset do app precisa abrir no editor e salvar de volta igual (o teste confere). Preset de `.cube` guarda só o hash da LUT; o arquivo fica em `userData/presets/cubes/`.
- A prévia em WebGL2 (`src/renderer/src/lib/preview-renderer.ts`) repete a conta da CPU: mudou a interpolação, a vinheta ou o arredondamento de um lado, mude do outro. O E2E exige diferença média abaixo de 1 nível entre a prévia e a renderização do processo principal.
- Fotos parecidas (dHash) são só um aviso: nunca tire uma foto da seleção por ser parecida.
- Saída sempre JPEG qualidade 97, croma 4:4:4, orientação EXIF aplicada, convertida para sRGB, sem metadados exceto a marca do Lume (`lume:<preset>@v<versão>`).
- Gravação atômica: cada arquivo vai para `.tmp` e é renomeado no fim; o manifesto `.lume.json` também.
- Nunca grave fora da pasta de saída nem sobrescreva um arquivo que o Lume não criou.

## Código

- Componentes com arrow function e export nomeado: `export const Nome = (props: Props) => { ... }`.
- Tipagem com `type`; `interface` só para aumentar tipos globais (`Window`).
- Arquivos em kebab-case; hooks em `hooks/use-*.ts`.
- Formatação pelo Prettier (`pnpm format`); o lint falha com qualquer aviso.

## Testes

- Toda lógica nova vem com teste no mesmo commit (`*.test.ts` ao lado do arquivo). `pnpm test` roda o Vitest.
- E2E (`pnpm test:e2e`) roda o app compilado em `out/` com um perfil descartável (`LUME_USER_DATA_DIR`) e pastas temporárias. O diálogo de pasta é simulado no processo principal. Seletores por papel e nome.
- Acessibilidade: o E2E roda o axe (WCAG 2.1 A e AA) em cada tela pelo `e2e/axe.ts`. A violação se corrige no app.
- Fotos de teste são sintéticas (`scripts/make-fixtures.mts`). Nunca commite fotos pessoais: o repositório é público.

## Interface

- Tudo operável pelo teclado, foco sempre visível, botão só com ícone com `aria-label`.
- Mensagens sem troca de tela (progresso, resumo, erro) vão numa região `role="status"` (ou `role="alert"`) que já existe no DOM.
- Botão que pode estar com o foco quando a ação termina não ganha `disabled`: use `aria-disabled` e ignore o clique.
- Diálogos prendem o foco, fecham com Esc e devolvem o foco ao botão que os abriu.
- Estado nunca só pela cor (selos com texto); contraste de 4,5:1 no texto e 3:1 no resto.
- Animações respeitam `prefers-reduced-motion`.

## Instalador

- O electron-builder gera o instalador NSIS por usuário (`electron-builder.yml`). O menu de contexto mora em `build/installer.nsh`: o que o `customInstall` grava, o `customUnInstall` apaga (o teste confere).
- O app aceita uma pasta (ou foto) como argumento e roda uma instância por perfil; uma segunda execução entrega a pasta à janela aberta.
- Ícones: edite `build/icon.svg` e rode `pnpm icons`.
- Mudou algo no empacotamento: rode `pnpm build:unpack` e o E2E com `LUME_PACKAGED_EXE=dist/win-unpacked/lume.exe`.

## README

- Gerado pelo readme-kit: nunca edite `README.md` nem `docs/assets/` à mão. Altere `docs/readme/` e rode `python <readme-kit>/build.py build .` e depois `check .`.

## Publicação

- Peça confirmação antes de dar push, abrir PR ou publicar qualquer coisa.
