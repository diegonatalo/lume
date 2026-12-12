```text
src/
  main/         processo principal: janela, segurança, IPC
  preload/      ponte mínima window.lume (só canais do contrato)
  renderer/     interface em React e Tailwind
  shared/       código puro dos dois lados: contrato do IPC
e2e/            testes de ponta a ponta (Playwright com Electron)
docs/readme/    textos deste README (gerado pelo readme-kit)
```
