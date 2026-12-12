### Testes

```bash
pnpm test
```

Usa [Vitest](https://vitest.dev). Os testes cobrem:

- **Fidelidade:** o `dark-aesthetic` contra referências geradas uma vez pelo script aprovado (`dark.py`) a partir de fotos sintéticas (gradiente de cores, ruído, PNG com transparência, tons de cinza, WebP e um JPEG com orientação EXIF). A diferença média por canal precisa ficar abaixo de 1/255.
- **LUT e vinheta:** ordem dos nós, interpolação tetraédrica (exata em transformações lineares, nos seis tetraedros), precisão da LUT 33³ contra a fórmula e a vinheta nos cantos e em imagens largas.
- **Planejamento:** pular o que já está pronto, refazer a original alterada, colisões de nome (`foto.png` e `foto.jpg`), duplicatas copiadas, mudança de versão do preset e nomes que o Lume não criou.
- **Processo principal:** varredura da pasta, manifesto, gravação atômica, cancelamento, sobras de `.tmp`, fotos corrompidas, pastas recentes, acesso só a pastas escolhidas, URLs do protocolo `lume://` e a validação do IPC.

Para reexecutar ao salvar: `pnpm test:watch`.

Os testes de ponta a ponta (Playwright, em `e2e/`) abrem o app compilado com um perfil descartável numa pasta de fixtures (com uma duplicata, uma colisão de nome e uma foto já editada): aplicam o preset, aplicam de novo e conferem que nada foi refeito, abrem o antes e depois, pedem outro nome quando a pasta já existe, lembram a pasta recente e passam o [axe](https://github.com/dequelabs/axe-core) (WCAG 2.1, níveis A e AA) em cada tela.

```bash
pnpm exec playwright install   # só na primeira vez
pnpm test:e2e
```
