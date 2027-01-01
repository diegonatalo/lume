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
