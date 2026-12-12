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
