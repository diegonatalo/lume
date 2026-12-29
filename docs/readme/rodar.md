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
