### Como funciona

| Camada | O que faz |
|---|---|
| **Interface** | React em uma janela com `sandbox` e `contextIsolation`, sem Node. Fala com o resto só por `window.lume`. |
| **Preload** | Expõe `invoke` e `on`, e recusa qualquer canal fora do contrato. |
| **IPC** | Cada canal tem um schema do zod em `src/shared/ipc.ts`; o processo principal valida a entrada e só aceita chamadas da página do próprio app. |
| **Processo principal** | Sistema de arquivos, fila de trabalhos e gravação. |
