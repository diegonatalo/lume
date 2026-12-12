### Testes

```bash
pnpm test
```

Usa [Vitest](https://vitest.dev). Os testes cobrem a validação do IPC (entrada inválida, erros conhecidos e escondidos), a configuração de segurança da janela e a lista de canais que o preload aceita.

Para reexecutar ao salvar: `pnpm test:watch`.

Os testes de ponta a ponta (Playwright, em `e2e/`) abrem o app compilado com um perfil descartável e conferem que a página não tem acesso ao Node, que canais fora do contrato são recusados e que a tela passa no [axe](https://github.com/dequelabs/axe-core) (WCAG 2.1, níveis A e AA).

```bash
pnpm exec playwright install   # só na primeira vez
pnpm test:e2e
```
