```text
src/
  shared/       código puro da interface
    presets/    presets em JSON (o Rust lê os mesmos) e operações de cor
    lut.ts      LUT 3D e interpolação tetraédrica, para a prévia ao vivo
    similar.ts  grupos de fotos parecidas
    ipc.ts      contrato entre a interface e o Rust
  renderer/     interface em React e Tailwind (editor e prévia em WebGL2)
src-tauri/
  src/
    commands.rs comandos que a interface pode chamar
    app.rs      pastas abertas, trabalhos e eventos
    folders.rs  acesso só às pastas escolhidas
    jobs.rs     aplicação em paralelo, manifesto e gravação atômica
    plan.rs     o que cada aplicação faz (pular, refazer, copiar, renomear)
    color.rs    LUT e vinheta das fotos gravadas
    vips.rs     leitura e gravação de imagens (libvips)
  capabilities/ o que a janela tem permissão de chamar
  fixtures/     fotos sintéticas e as referências do dark.py
  licenses/     licenças das bibliotecas que vão no instalador
  installer.nsh menu de contexto e troca da versão em Electron
e2e/            testes de ponta a ponta (Playwright no WebView2)
scripts/        fotos sintéticas, ícones, licenças e verificação do instalador
docs/readme/    textos deste README (gerado pelo readme-kit)
```
