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
| `pnpm build:win` | Gera o instalador do Windows |
| `pnpm build:linux` | Gera o AppImage e o `.deb` |
