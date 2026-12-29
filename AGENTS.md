# Lume: regras do projeto

App desktop para Windows (Tauri 2) que aplica presets de foto a uma pasta inteira, localmente. As originais nunca são alteradas: a saída vai para uma subpasta com o nome do preset.

## Idioma

- Código, nomes, comentários e commits em inglês. Textos da interface e documentação em português.

## Stack

- Tauri 2 com Rust no app; React, TypeScript e Tailwind 4 na interface, com Vite. O Rust cuida de arquivos, pastas, presets e imagens; o TypeScript, da interface e da prévia ao vivo.
- Imagens pela libvips, chamada direto do Rust (`src-tauri/src/vips.rs`). A DLL vem do pacote npm `@img/sharp-libvips-win32-x64` (LGPL) e vai ao lado do executável.
- Licenças: `scripts/notices.mts` junta em `src-tauri/licenses/THIRD-PARTY.txt` a versão e a licença de tudo o que vai no app; o `pnpm build:win` o refaz. Biblioteca nova na página entra em `PAGE`; na libvips, em `LIBVIPS`, com o texto em `src-tauri/licenses/libvips/`.
- `sharp` é só ferramenta de teste e de ícones: nunca entra no app.
- Testes: `cargo test`, Vitest e Playwright (pela porta de depuração do WebView2).
- Gerenciador de pacotes: pnpm. Dependência nova: `pnpm add <pacote>` ou `cargo add <crate>`; não escreva versões à mão. Prefira bibliotecas open source sem serviço externo: o app funciona offline e nada sai do computador.
- O standard-kit não se aplica (ele valida projetos Next).

## Pastas

- `src/shared/`: código puro da interface (contrato com o app, presets, LUT, galeria). Sem DOM, exceto tipos.
- `src/renderer/src/`: interface React. `components/` UI, `hooks/` estado e efeitos, `lib/` ponte com o app e lógica da interface.
- `src-tauri/src/`: o app. `commands.rs` recebe as chamadas, `app.rs` guarda o estado, o resto é um assunto por arquivo.
- `src-tauri/fixtures/`: fotos sintéticas e referências. `e2e/`: Playwright. `scripts/`: fixtures, ícones e verificação do instalador.

## Segurança (não negociável)

- `withGlobalTauri: false`, CSP estrita no `src-tauri/tauri.conf.json` e nenhum plugin exposto à página. O CSP só abre exceção para `http://lume.localhost` e `data:` em `img-src`.
- A interface só fala com o app por `call(comando, entrada)` (`lib/api.ts`) e `on(evento, ...)` (`lib/events.ts`). Todo comando novo entra em `src-tauri/src/commands.rs`, no `build.rs`, em `capabilities/main.json` e em `src/shared/ipc.ts`. A entrada é um tipo do `serde` validado no Rust; erro esperado é `AppError` com código e mensagem em português.
- Caminhos vindos da interface só valem dentro de pastas que a pessoa escolheu no diálogo (ou que estão nas recentes).
- Imagens chegam à interface por `http://lume.localhost`, pelo hash do conteúdo, nunca pelo caminho.
- Navegação e janelas novas são bloqueadas; links `https://` abrem no navegador do sistema.

## Imagens e presets

- Preset é dado: um JSON versionado em `src/shared/presets/` com os parâmetros, compilado numa LUT 3D (33³, interpolação tetraédrica). Efeitos que dependem da posição do pixel (vinheta) são aplicados depois da LUT.
- Mudou o resultado de um preset (parâmetro ou fórmula): suba a `version` dele. O manifesto usa a versão e o hash dos parâmetros para saber o que refazer.
- O `dark-aesthetic` reproduz o `dark.py` aprovado (skill `feed-dark`). O teste de fidelidade (`src-tauri/src/images.rs`) exige diferença média por canal abaixo de 1/255 contra as referências em `src-tauri/fixtures/`. Nunca ajuste o teste para passar: corrija o preset.
- O editor representa um preset em controles na ordem padrão das operações (`src/shared/presets/adjustments.ts`); todo preset do app precisa abrir no editor e salvar de volta igual (o teste confere). Preset de `.cube` guarda só o hash da LUT; o arquivo fica em `userData/presets/cubes/`.
- A prévia em WebGL2 (`src/renderer/src/lib/preview-renderer.ts`) e a versão em CPU (`src/shared/process.ts`) repetem a conta do Rust (`src-tauri/src/color.rs`): mudou uma operação, a interpolação, a vinheta ou o arredondamento de um lado, mude do outro. Os dois lados são testados com `src-tauri/fixtures/compat.json`, e o E2E exige diferença média abaixo de 1 nível entre a prévia e a foto gravada.
- `compat.json` foi gravado pela versão em Electron e garante que os manifestos e presets dela continuem valendo: não o regenere para um teste passar.
- Fotos parecidas (dHash) são só um aviso: nunca tire uma foto da seleção por ser parecida.
- Saída sempre JPEG qualidade 97, croma 4:4:4, orientação EXIF aplicada, convertida para sRGB, sem metadados exceto a marca do Lume (`lume:<preset>@v<versão>`).
- Gravação atômica: cada arquivo vai para `.tmp` e é renomeado no fim; o manifesto `.lume.json` também.
- Nunca grave fora da pasta de saída nem sobrescreva um arquivo que o Lume não criou.
- Edição feita de outra original (mesmo nome, hash diferente) só é substituída com a escolha da pessoa (`originals`); a outra opção grava `<nome>-2.jpg`.
- As prévias em `<dados>/cache` têm limite de tamanho (`previews.rs`); a limpeza só apaga arquivos com o nome delas.

## Código

- Componentes com arrow function e export nomeado: `export const Nome = (props: Props) => { ... }`.
- Tipagem com `type`; `interface` só para aumentar tipos globais (`Window`).
- Arquivos em kebab-case; hooks em `hooks/use-*.ts`.
- Formatação pelo Prettier e pelo rustfmt (`pnpm format`); `pnpm lint` e `pnpm lint:rust` falham com qualquer aviso.
- `unsafe` só em `vips.rs` e `window.rs`, com o motivo no comentário.

## Testes

- Toda lógica nova vem com teste no mesmo commit (`*.test.ts` ao lado do arquivo; no Rust, `mod tests` no próprio arquivo). `pnpm test` roda o Vitest; `pnpm test:rust`, o Rust.
- E2E (`pnpm test:e2e`) roda o app compilado em `src-tauri/target/release/` com um perfil descartável (`LUME_USER_DATA_DIR`) e pastas temporárias. A resposta dos diálogos vem do arquivo em `LUME_PICK_FILE`, que só vale com o perfil descartável. Seletores por papel e nome.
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

- O Tauri gera o instalador NSIS por usuário (`pnpm build:win`). O menu de contexto e a remoção da versão em Electron moram em `src-tauri/installer.nsh`: o que o `POSTINSTALL` grava, o `POSTUNINSTALL` apaga (o teste confere).
- `%APPDATA%\lume` (`settings.json`, `presets/`) é da pessoa: o instalador nunca apaga.
- O app aceita uma pasta (ou foto) como argumento e roda uma instância por perfil; uma segunda execução entrega a pasta à janela aberta.
- Ícones: edite `src-tauri/icons/icon.svg` e rode `pnpm icons`.
- `scripts/check-installer.ps1` instala, confere e desinstala; só roda no CI, porque mexe no Lume instalado.

## README

- Gerado pelo readme-kit: nunca edite `README.md` nem `docs/assets/` à mão. Altere `docs/readme/` e rode `python <readme-kit>/build.py build .` e depois `check .`.

## Publicação

- Peça confirmação antes de dar push, abrir PR ou publicar qualquer coisa.
