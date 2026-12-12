```text
src/
  shared/       código puro dos dois lados
    presets/    presets em JSON, schema e operações de cor
    lut.ts      LUT 3D e interpolação tetraédrica
    cube.ts     leitura e escrita de LUTs .cube
    similar.ts  dHash e grupos de fotos parecidas
    plan.ts     o que cada aplicação faz (pular, refazer, copiar, renomear)
    ipc.ts      contrato do IPC, validado com zod
  main/         processo principal
    jobs.ts     fila de trabalhos, manifesto e gravação atômica
    worker.ts   edição em worker_threads (sharp)
    protocol.ts miniaturas e prévias por lume://
    preset-store.ts presets do usuário e LUTs importadas
    watcher.ts  observa a pasta aberta
    launch.ts   pasta recebida na linha de comando
    fixtures/   fotos sintéticas e as referências do dark.py
  preload/      ponte mínima window.lume
  renderer/     interface em React e Tailwind (editor e prévia em WebGL2)
e2e/            testes de ponta a ponta (Playwright com Electron)
scripts/        fotos sintéticas, ícones e leitura do menu de contexto
build/          ícone (SVG), instalador NSIS e menu de contexto
docs/readme/    textos deste README (gerado pelo readme-kit)
```
