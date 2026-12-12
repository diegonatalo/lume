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
